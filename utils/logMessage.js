import {imageSegment} from './imageSegment.js'
import {formatLogDisplay, sliceLogText, splitLogText} from './logText.js'

/** 各宿主的截图返回值统一成标准图片段；二进制永远不经过默认 toString。 */
export function normalizeLogImage(value) {
  if (!value) return null
  if (Array.isArray(value)) {
    const images = value.map(normalizeLogImage)
    return images.length && images.every(Boolean) ? images : null
  }
  let file = value
  if (typeof value === 'object' && !Buffer.isBuffer(value) && !(value instanceof Uint8Array)) {
    if (value.type && value.type !== 'image') return null
    file = value.file ?? value.data?.file ?? value.data ?? value.buffer
  }
  if (file instanceof Uint8Array && !Buffer.isBuffer(file)) {
    file = Buffer.from(file.buffer, file.byteOffset, file.byteLength)
  }
  if (Buffer.isBuffer(file)) {
    if (!file.length) return null
    file = `base64://${file.toString('base64')}`
  } else if (typeof file === 'string') {
    if (!file.trim()) return null
    if (/^data:image\/[\w.+-]+;base64,/i.test(file)) file = `base64://${file.slice(file.indexOf(',') + 1)}`
    else if (/^[A-Za-z0-9+/]+={0,2}$/.test(file) && file.length > 100 && file.length % 4 === 0) file = `base64://${file}`
    // 字符串只接受明确的资源引用，拒绝被误转成文字的 PNG/JPEG。
    if (!/^(?:base64:\/\/|https?:\/\/|file:\/\/|[A-Za-z]:[\\/]|[./\\])/.test(file)) return null
    if (file.startsWith('base64://') && !/^[A-Za-z0-9+/]+={0,2}$/.test(file.slice(9))) return null
  } else {
    return null
  }
  const extra = typeof value === 'object' && !Buffer.isBuffer(value) && !(value instanceof Uint8Array) ? value : {}
  // 移除旧的二进制副本，不能归一了 file 却又把 data/buffer 原样带进协议层。
  const {data, file: oldFile, buffer: oldBuffer, type: oldType, ...metadata} = extra
  const nested = data && typeof data === 'object' && !Buffer.isBuffer(data) && !(data instanceof Uint8Array) ? data : {}
  const {file: nestedFile, buffer: nestedBuffer, ...nestedMetadata} = nested
  return imageSegment(file, {...nestedMetadata, ...metadata})
}

/** false / 错误码不能算成功；void 也只能算未确认，不能假报成功。 */
export function isSendSuccess(result) {
  if (result === true) return true
  if (typeof result === 'string') return result.length > 0
  if (!result || typeof result !== 'object' || Buffer.isBuffer(result)) return false
  if (Array.isArray(result)) return result.length > 0 && result.every(isSendSuccess)
  if (explicitlyRejected(result)) return false
  if (result.ok === true || result.success === true || /^(?:ok|success)$/i.test(result.status || '')) return true
  if (result.retcode != null || result.code != null) return true
  if ([result.message_id, result.msg_id, result.id, result.seq].some(hasMessageId)) return true
  return result.data ? isSendSuccess(result.data) : false
}

// QQBot 的 message_id 和 error 都是数组。空错误列表不代表失败，空 ID 列表也不代表成功。
function hasMessageId(id) {
  if (Array.isArray(id)) return id.some(hasMessageId)
  if (typeof id === 'string') return id.trim() !== ''
  return Number.isFinite(id) || typeof id === 'bigint'
}

function explicitlyRejected(result) {
  if (result === false || result === null) return true
  if (!result || typeof result !== 'object') return false
  const hasError = Array.isArray(result.error) ? result.error.some(Boolean) : Boolean(result.error)
  return result.ok === false || result.success === false || hasError
    || /^(?:failed|error)$/i.test(result.status || '')
    || (result.retcode != null && Number(result.retcode) !== 0)
    || (result.code != null && ![0, 200].includes(Number(result.code)))
}

export async function sendWithTimeout(send, message, timeout = 20000) {
  let timer
  try {
    return await Promise.race([
      Promise.resolve().then(() => send(message)),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          const error = new Error('发送超时，结果未确认')
          error.code = 'GUOBA_SEND_UNCONFIRMED'
          reject(error)
        }, timeout)
        if (typeof timer?.unref === 'function') timer.unref()
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

// QQBot 回复次数已用完，不能再用同一事件补发文字。群聊返回 error 数组，频道还可能抛出 SDK 异常。
function replyLimitReached(result) {
  const errors = Array.isArray(result?.error) ? result.error : [result?.error]
  return [result, ...errors].some(err => [err?.code, err?.retcode, err?.detail?.code, err?.data?.code]
    .some(code => String(code) === '40034128'))
}

/** 已明确失败才降级；超时/void 不盲目重发，避免实际已送达时重复刷屏。 */
export async function sendLogMessage(send, image, text, {timeout = 20000} = {}) {
  const normalized = normalizeLogImage(image)
  if (normalized) {
    try {
      const result = await sendWithTimeout(send, normalized, timeout)
      if (replyLimitReached(result)) return {ok: false, fallback: false, limited: true}
      if (isSendSuccess(result)) return {ok: true, fallback: false}
      if (!explicitlyRejected(result)) return {ok: false, fallback: false, uncertain: true}
      logger.warn(`[Guoba] 日志图片发送被拒绝（code=${result?.retcode ?? result?.code ?? 'false'}），改发文字`)
    } catch (error) {
      if (replyLimitReached(error)) return {ok: false, fallback: false, limited: true}
      if (error?.code === 'GUOBA_SEND_UNCONFIRMED') return {ok: false, fallback: false, uncertain: true}
      // 不打印携带完整图片字节的错误对象，防止发送日志又产生二进制乱码。
      logger.warn(`[Guoba] 日志图片发送失败，改发文字：${sliceLogText(formatLogDisplay(error?.stack || error?.message || error), 1000)}`)
    }
  }
  const chunks = splitLogText(text)
  if (!chunks.length) return {ok: false, fallback: true}
  for (const chunk of chunks) {
    try {
      const result = await sendWithTimeout(send, chunk, timeout)
      if (!isSendSuccess(result)) {
        logger.warn(`[Guoba] 文字日志未确认发送成功（code=${result?.retcode ?? result?.code ?? 'unknown'}）`)
        return {ok: false, fallback: true, uncertain: !explicitlyRejected(result)}
      }
    } catch (error) {
      logger.warn(`[Guoba] 文字日志发送异常：${sliceLogText(formatLogDisplay(error?.stack || error?.message || error), 1000)}`)
      return {ok: false, fallback: true, uncertain: error?.code === 'GUOBA_SEND_UNCONFIRMED'}
    }
  }
  return {ok: true, fallback: true}
}
