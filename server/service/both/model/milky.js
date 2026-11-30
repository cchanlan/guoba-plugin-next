/** Milky 只在锅巴内适配，不改宿主协议插件，也不向 Milky 发送 OneBot 扩展动作。 */
export function isMilky(bot) {
  return /milky/i.test(String(bot?.adapter?.id ?? bot?.adapter?.name ?? bot?.version?.name ?? ''))
}
export function milkyData(res) {
  if (!res || (res.retcode != null && Number(res.retcode) !== 0) || res.status === 'failed' || res.status === 'error') {
    throw new Error('Milky 接口调用失败，请检查协议端连接、权限或消息是否仍有效')
  }
  return res.data ?? res
}
export function milkySegments(segments = []) {
  return (Array.isArray(segments) ? segments : []).map(s => {
    const d=s.data ?? s
    switch(String(s.type).toLowerCase()) {
      case 'text': return {type:'text',text:d.text ?? ''}
      case 'mention': return {type:'at',qq:String(d.user_id)}
      case 'mention_all': return {type:'at',qq:'all'}
      case 'face': case 'face_incoming': return {type:'face',id:d.face_id}
      case 'market_face': return {type:'face',id:d.emoji_id,name:d.summary}
      case 'image': return {type:'image',url:d.temp_url ?? d.url ?? d.file_path,sub_type:d.sub_type}
      case 'audio': case 'record': return {type:'record',url:d.temp_url ?? d.url,duration:d.duration}
      case 'video': return {type:'video',url:d.temp_url ?? d.url}
      case 'file': return {type:'file',url:d.temp_url ?? d.url,name:d.file_name,size:d.file_size,file:d.file_id}
      case 'reply': return {type:'reply',id:String(d.message_seq)}
      case 'forward': return {type:'forward',id:d.forward_id}
      case 'light_app': return {type:'json',data:d.json_payload}
      case 'xml': return {type:'xml',data:d.xml_payload}
      default: return {type:'text',text:`[${s.type || '未知消息'}]`}
    }
  })
}
export function milkyMessage(raw) {
  const user_id=String(raw.sender_id ?? raw.user_id ?? raw.sender?.user_id ?? '')
  return {...raw,user_id,message_id:String(raw.message_seq ?? raw.message_id ?? ''),
    message_seq:raw.message_seq, time:Number(raw.time) || 0,
    sender:{...raw.sender,user_id,nickname:raw.sender_name ?? raw.sender?.nickname ?? raw.friend?.nickname ?? raw.group_member?.nickname ?? '',
      card:raw.group_member?.card ?? raw.group_member?.group_card ?? raw.sender?.card ?? ''},
    message:milkySegments(raw.segments ?? []),
  }
}
export function milkyParams(type,id,seq) {
  const peer=Number(id)
  if (!Number.isSafeInteger(peer) || peer <= 0) throw new Error('Milky 会话号码不合法')
  const params={message_scene:type==='group'?'group':'private',peer_id:peer}
  if (seq !== undefined && seq !== '' && seq !== 0 && seq !== '0') {
    const n=Number(seq)
    if(!Number.isSafeInteger(n)||n<0) throw new Error('Milky 消息序号不合法')
    params.message_seq=n
  }
  return params
}
export async function milkyHistory(bot,{type,id,seq,count}) {
  const params=milkyParams(type,id)
  if(seq && seq!=='0') params.start_message_seq=milkyParams(type,id,seq).message_seq
  params.limit=Math.min(50,Math.max(1,Number(count)||20))
  const data=milkyData(await bot.sendApi('get_history_messages',params))
  if(!Array.isArray(data.messages)) throw new Error('Milky 没有返回可用的历史消息列表')
  return data.messages.map(milkyMessage)
}
export async function milkyRaw(bot,{type,id,messageId}) {
  const p=milkyParams(type,id,messageId)
  if(p.message_seq == null) throw new Error('Milky 消息序号不能为空')
  const d=milkyData(await bot.sendApi('get_message',p))
  return d.message ?? d
}
export async function milkyForward(bot,id) {
  const data=milkyData(await bot.sendApi('get_forwarded_messages',{forward_id:String(id)}))
  if(!Array.isArray(data.messages)) throw new Error('Milky 没有返回可用的合并转发')
  return data.messages.map(milkyMessage)
}
export function messageKey({botId='',type='friend',id='',messageId=''}) {
  return JSON.stringify([String(botId),type==='group'?'group':'friend',String(id),String(messageId)])
}
