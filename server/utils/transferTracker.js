import fs from 'node:fs'
import path from 'node:path'
import {randomUUID,createHash} from 'node:crypto'
export const transferOwner=token=>token?createHash('sha256').update(String(token)).digest('hex'):''
export class TransferTracker {
  constructor(file,{now=Date.now}={}) {
    this.file=file;this.now=now;this.items=[];this.timer=null;this.aborters=new Map()
    try{this.items=JSON.parse(fs.readFileSync(file,'utf8')).slice(-100);for(const t of this.items)if(['pending','running'].includes(t.status)){t.status='interrupted';t.error='服务已重启，传输已中断，请重新下载'}}catch{}
  }
  save(force=false){
    if(!force){if(!this.timer){this.timer=setTimeout(()=>{this.timer=null;this.save(true)},500);this.timer.unref?.()}return}
    if(this.timer){clearTimeout(this.timer);this.timer=null}
    const tmp=this.file+'.tmp';try{fs.mkdirSync(path.dirname(this.file),{recursive:true});fs.writeFileSync(tmp,JSON.stringify(this.items),{mode:0o600});fs.renameSync(tmp,this.file)}catch(err){if(typeof logger!=='undefined')logger.warn(`[Guoba] 传输记录保存失败：${err.code||err.message}`);try{fs.rmSync(tmp,{force:true})}catch{}}
  }
  create(owner,{kind,target,label}) {
    this.expire()
    if(!owner)throw new Error('登录已失效')
    if(!['file','dir','backup'].includes(kind)||typeof target!=='string'||target.length>4096||typeof label!=='string'||label.length>300)throw new Error('传输参数不合法')
    if(this.items.filter(t=>t.owner===owner&&['pending','running'].includes(t.status)).length>=8)throw new Error('同时传输过多，请等已有任务结束或取消后重试')
    const t={id:randomUUID(),owner,kind,target,label,status:'pending',loaded:0,total:null,speed:0,startAt:this.now(),updatedAt:this.now(),endAt:0,error:''}
    if(this.items.filter(t=>['pending','running'].includes(t.status)).length>=32)throw new Error('当前下载任务过多，请稍后重试')
    this.items.push(t);this.items=[...this.items.filter(t=>['pending','running'].includes(t.status)),...this.items.filter(t=>!['pending','running'].includes(t.status)).slice(-100)].sort((a,b)=>a.startAt-b.startAt);this.save(true);return this.public(t)
  }
  clear(owner){this.items=this.items.filter(t=>t.owner!==owner||['pending','running'].includes(t.status));this.save(true);return true}
  cancel(owner,id){const t=this.items.find(t=>t.id===id&&t.owner===owner);if(!t||!['pending','running'].includes(t.status))return false;t.status='canceled';t.error='用户已取消';t.endAt=this.now();this.aborters.get(id)?.();this.aborters.delete(id);this.save(true);return true}
  public(t){const {owner,target,...out}=t;return out}
  expire(){for(const t of this.items)if(t.status==='pending'&&this.now()-t.startAt>60000){t.status='error';t.error='浏览器未开始下载，请重新点击';this.save()}}
  list(owner){this.expire();const mine=this.items.filter(t=>t.owner===owner);return [...mine.filter(t=>['pending','running'].includes(t.status)).reverse(),...mine.filter(t=>!['pending','running'].includes(t.status)).slice(-20).reverse()].map(t=>this.public(t))}
  attach(owner,id,kind,target,res,total=null){
    if(!id)return {fail:()=>{}}
    const t=this.items.find(t=>t.id===id&&t.owner===owner)
    if(!t||['running','canceled'].includes(t.status)||t.kind!==kind||t.target!==target)throw new Error('下载任务已失效，请重新点击下载')
    t.status='running';t.loaded=0;t.total=Number.isSafeInteger(total)&&total>=0?total:null;t.startAt=this.now();t.updatedAt=t.startAt;t.endAt=0;t.error=''
    let previous=0,stamp=t.startAt
    const count=chunk=>{
      if(t.status!=='running'||chunk==null||typeof chunk==='function')return
      t.loaded+=Buffer.isBuffer(chunk)||ArrayBuffer.isView(chunk)?chunk.byteLength:Buffer.byteLength(String(chunk))
      const now=this.now();if(now-stamp>=250){t.speed=Math.round((t.loaded-previous)*1000/Math.max(1,now-stamp));previous=t.loaded;stamp=now}
      t.updatedAt=now;this.save()
    }
    this.aborters.set(id,()=>res.destroy())
    const write=res.write,end=res.end
    res.write=function(chunk,...args){count(chunk);return write.call(this,chunk,...args)}
    res.end=function(chunk,...args){count(chunk);return end.call(this,chunk,...args)}
    const finish=()=>{if(t.status!=='running')return;t.status='done';this.aborters.delete(id);t.endAt=this.now();t.updatedAt=t.endAt;t.speed=Math.round(t.loaded*1000/Math.max(1,t.endAt-t.startAt));this.save(true)}
    const fail=(message='连接已中断，请重新下载')=>{if(t.status==='done'||t.status==='canceled')return;this.aborters.delete(id);t.status='error';t.error=message;t.endAt=this.now();this.save(true)}
    res.once('finish',finish);res.once('close',()=>{if(!res.writableFinished)fail()});res.once('error',()=>fail())
    this.save();return {fail}
  }
}
