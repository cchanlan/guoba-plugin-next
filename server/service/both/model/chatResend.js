import {imageSegment} from '../../../../utils/imageSegment.js'
import crypto from 'node:crypto'
import {messageKey} from './milky.js'

/** 留住已经展示过的消息；历史记录和没有平台消息 ID 的消息也能复读。 */
export class ResendCache {
  #messages = new Map()
  sources = new WeakMap()

  constructor(limit = 1000) { this.limit = limit }

  remember(msg) {
    msg.resendId ||= crypto.randomUUID()
    this.#messages.delete(msg.resendId)
    this.#messages.set(msg.resendId, msg)
    while (this.#messages.size > this.limit) this.#messages.delete(this.#messages.keys().next().value)
    return msg
  }

  get(context) {
    const sameSession = msg => messageKey({...msg, messageId: ''}) === messageKey({...context, messageId: ''})
    if (context.resendId) {
      const msg = this.#messages.get(String(context.resendId))
      return msg && sameSession(msg) ? msg : null
    }
    if (!context.messageId) return null
    return [...this.#messages.values()].reverse().find(msg =>
      sameSession(msg) && String(msg.messageId) === String(context.messageId)) ?? null
  }
}

/** 适配器可能就地修改段对象，发送前复制；富文本和未知段不经过截断的展示 JSON。 */
function copySource(value, seen = new WeakSet()) {
  if (!value || typeof value !== 'object' || Buffer.isBuffer(value)) return value
  if (seen.has(value)) throw new Error('这条消息内容包含循环引用，无法复读')
  seen.add(value)
  try {
    if (Array.isArray(value)) return value.map(item => copySource(item, seen))
    const out = Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copySource(item, seen)]))
    if (['image', 'record', 'video', 'file'].includes(out.type)) {
      const data = out.data && typeof out.data === 'object' ? out.data : out
      if (/^https?:\/\//.test(data.url ?? '')) data.file = data.url
    }
    return out
  } finally { seen.delete(value) }
}

/** 重建所有消息段；任一段资源缺失就明确失败，避免只发出原消息的一部分。 */
export function toResendSegments(segments, {assets, sources = new WeakMap()} = {}) {
  return (segments ?? []).map(seg => {
    switch (seg.type) {
      case 'text': return {type: 'text', text: seg.text ?? ''}
      case 'at': return {type: 'at', qq: String(seg.qq), ...(seg.name ? {name: seg.name} : {})}
      case 'face': return {type: 'face', id: String(seg.id)}
      case 'reply': return {type: 'reply', id: String(seg.id)}
      case 'image': case 'record': case 'video': case 'file': {
        const file = (seg.assetId ? assets?.get(seg.assetId)?.buffer : null) || seg.url
        if (!file) throw new Error('这条消息的媒体资源已过期，请重新加载消息后再试')
        const sticker = seg.type === 'image' && seg.subType === 1 ? {sub_type: 1, asface: true} : {}
        const extra = {...(seg.name ? {name: seg.name} : {}), ...sticker}
        return seg.type === 'image' ? imageSegment(file, extra) : {type: seg.type, file, ...extra}
      }
      case 'node': {
        const source = sources.get(seg)
        if (source) return copySource(source)
        if (seg.truncated) throw new Error('这条合并转发内容不完整，请重新加载消息后再试')
        return {type: 'node', data: (seg.nodes ?? []).map(node => ({
          nickname: node.nickname, user_id: node.userId, time: node.time,
          message: toResendSegments(node.segments, {assets, sources}),
        }))}
      }
      case 'forward': return {type: 'forward', id: seg.id}
      default: {
        const source = sources.get(seg)
        if (source) return copySource(source)
        if (seg.type === 'markdown' && seg.content) return {type: 'markdown', data: seg.content}
        throw new Error('这条消息的原始内容已过期，请重新加载消息后再试')
      }
    }
  })
}
