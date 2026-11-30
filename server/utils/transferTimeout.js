/** Node 自带 requestTimeout 是服务器级接收正文限时，req.setTimeout(0) 只关闭空闲超时。
 * 只在已鉴权的长传输期间临时松开正文总时长，保留 headersTimeout；最后一条结束恢复原值。
 * 不修改磁盘配置、不改宿主内核。匿名请求不能调用此入口。
 */
const servers=new WeakMap()
export function allowLongTransfer(req,res){
  req.setTimeout?.(0);res.setTimeout?.(0)
  const server=req.socket?.server
  if(!req.guobaToken||!server||typeof server.requestTimeout!=='number')return
  let state=servers.get(server)
  if(!state){state={count:0,original:server.requestTimeout};servers.set(server,state);server.requestTimeout=0}
  state.count++
  let done=false
  const release=()=>{
    if(done)return;done=true
    if(--state.count===0){if(server.requestTimeout===0)server.requestTimeout=state.original;servers.delete(server)}
  }
  // 请求体结束即不需要总接收时长豁免，下载响应仍由socket空闲超时0保护。
  if(req.complete)release()
  else{req.once('end',release);req.once('aborted',release);res.once('close',release)}
}
