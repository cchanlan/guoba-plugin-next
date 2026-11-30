import fs from 'node:fs'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {pipeline} from 'node:stream/promises'
import GuobaError from '../../framework/src/components/GuobaError.js'
import {atomicJson,readJson,validId,optionalStat,identity,sameIdentity,diskSpace} from './managedStorage.js'
import {readBackupManifest} from './backupManifest.js'

export const CHUNK_SIZE=2*1024*1024
const sha=b=>createHash('sha256').update(b).digest('hex')
const digest=s=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s)
/** 每个文件独立会话；确认发布意图写盘后才独占发布，重启/重试不会产生第二份文件。 */
export class ResumableUploads {
  constructor(boundary,options=()=>({})) {
    this.boundary=boundary;this.dir=path.join(boundary.root,'data/guoba/resumable-uploads');this.options=options;this.busy=new Set()
  }
  base(id){return path.join(this.dir,validId(id))}
  write(s){atomicJson(this.boundary,path.join(this.base(s.id),'session.json'),s)}
  read(id,owner){
    const s=readJson(this.boundary,path.join(this.base(id),'session.json'))
    if(s.id!==id || s.owner!==owner)throw new GuobaError('断点不存在或不属于当前登录会话')
    return s
  }
  public(s){return {id:s.id,kind:s.kind,path:s.path,name:s.name,size:s.size,sha256:s.sha256,chunkSize:CHUNK_SIZE,chunks:s.chunks,state:s.state,updatedAt:s.updatedAt,saved:s.saved || null}}
  all(){
    this.boundary.mkdirParents(this.dir)
    const out=[]
    for(const e of this.boundary.list(this.dir)) {
      if(!e.isDirectory() || !/^[a-f0-9-]{36}$/.test(e.name))continue
      try{out.push(readJson(this.boundary,path.join(this.base(e.name),'session.json')))}catch{throw new GuobaError('断点记录损坏，请检查后再上传')}
    }
    return out
  }
  list(owner){return this.all().filter(s=>s.owner===owner).map(s=>this.public(s)).sort((a,b)=>b.updatedAt-a.updatedAt)}
  create({kind,path:rel='',name,size,sha256},owner,authorize){
    if(!owner)throw new GuobaError('登录已失效')
    if(!['file','backup'].includes(kind) || !Number.isSafeInteger(size) || size<0 || size>(kind==='backup'?2*1024**3:500*1024**2) || !digest(sha256))throw new GuobaError('上传参数不合法或超过单文件大小限制')
    if(typeof name!=='string' || name.length>180)throw new GuobaError('文件名过长或不合法')
    if(kind==='backup' && !/\.zip$/i.test(name))throw new GuobaError('只支持 .zip 备份包')
    // 备份名保留跨平台安全字符，与旧上传规则一致。
    if(kind==='backup')name=(name.replace(/\.zip$/i,'').replace(/[^\w.-]+/g,'_').replace(/^[.]+/,'').slice(0,80)||'backup')+'.zip'
    const target=authorize({kind,path:rel,name})
    const all=this.all(),old=all.find(s=>s.owner===owner && s.kind===kind && s.path===rel && s.name===name && s.size===size && s.sha256===sha256 && (s.state!=='done' || (s.intent && sameIdentity(optionalStat(this.boundary,this.boundary.resolve(s.intent.rel)),s.intent.identity))))
    if(old)return this.public(old)
    if(all.length>=500)throw new GuobaError('上传历史记录过多，请在上传断点中清理已完成记录')
    const active=all.filter(s=>s.state!=='done')
    if(active.length>=100 || active.filter(s=>s.owner===owner).length>=30)throw new GuobaError('未完成断点过多，请先清理上传断点')
    const max=(Math.min(65536,Math.max(512,Number(this.options()?.maxMiB)||8192)))*1024**2
    if(active.reduce((n,s)=>n+s.size*3,0)+size*3>max)throw new GuobaError('断点暂存容量不足，请先清理未完成的上传')
    diskSpace(path.dirname(target),size*3)
    const s={id:randomUUID(),owner,kind,path:rel,name,size,sha256,chunkSize:CHUNK_SIZE,chunks:{},state:'uploading',createdAt:Date.now(),updatedAt:Date.now()}
    this.boundary.mkdirParents(this.base(s.id));this.write(s);return this.public(s)
  }
  status(id,owner){return this.public(this.read(validId(id),owner))}
  chunk(id,owner,index,buffer,hash,authorize){
    if(this.busy.has(id))throw new GuobaError('文件正在合并，请稍后再试')
    const s=this.read(validId(id),owner);authorize(s)
    if(s.state==='merging'&&!s.intent){s.state='uploading';this.write(s)}
    if(s.state!=='uploading')throw new GuobaError('上传已进入提交阶段，不能再写分片')
    if(!Number.isSafeInteger(index)||index<0||index>=Math.ceil(s.size/CHUNK_SIZE)||!Buffer.isBuffer(buffer)||buffer.length!==Math.min(CHUNK_SIZE,s.size-index*CHUNK_SIZE)||!digest(hash)||sha(buffer)!==hash)throw new GuobaError('分片长度或校验值不一致，请重传此分片')
    if(s.chunks[index] && s.chunks[index]!==hash)throw new GuobaError('此断点已包含不同内容，未覆盖；请清理后重新上传')
    diskSpace(this.dir,buffer.length)
    const abs=path.join(this.base(id),`${index}.part`)
    this.boundary.withParent(abs,p=>{
      const st=fs.lstatSync(p,{throwIfNoEntry:false})
      if(st){if(!st.isFile()||st.nlink!==1||sha(fs.readFileSync(p))!==hash)throw new GuobaError('已保存分片异常，请清理此断点后重传');return}
      const tmp=p+`.chunk-${randomUUID()}.tmp`
      const fd=fs.openSync(tmp,'wx',0o600)
      try {
        try{fs.writeFileSync(fd,buffer);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
        fs.linkSync(tmp,p)
      } finally {fs.rmSync(tmp,{force:true})}
    })
    s.chunks[index]=hash;s.updatedAt=Date.now();this.write(s);return this.public(s)
  }
  async complete(id,owner,authorize,checkCanceled=()=>{}){
    validId(id)
    if(this.busy.has(id))throw new GuobaError('文件正在合并，请勿重复提交')
    this.busy.add(id)
    let parent
    try {
      const s=this.read(id,owner),desired=authorize(s)
      if(s.state==='done'){this.cleanup(s);return this.public(s)}
      parent=this.boundary.openDir(path.dirname(desired))
      if(s.intent){
        const target=this.boundary.resolve(s.intent.rel)
        if(path.dirname(target)!==path.dirname(desired))throw new GuobaError('目标位置已变化，请清理断点后重新上传')
        const current=optionalStat(this.boundary,target)
        if(current){
          if(!sameIdentity(current,s.intent.identity))throw new GuobaError('拟上传的位置已被其他文件占用，未覆盖')
          s.state='done';s.saved=path.basename(target);s.updatedAt=Date.now();this.write(s)
          this.cleanup(s);return this.public(s)
        }
        const stage=path.join(path.dirname(desired),s.intent.stage)
        if(!sameIdentity(optionalStat(this.boundary,stage),s.intent.identity))throw new GuobaError('待提交文件丢失或已变化，请清理此断点后重传')
        fs.linkSync(path.join(parent.path,s.intent.stage),path.join(parent.path,path.basename(target)))
        s.state='done';s.saved=path.basename(target);s.updatedAt=Date.now();this.write(s);this.cleanup(s);return this.public(s)
      }
      checkCanceled()
      const count=Math.ceil(s.size/CHUNK_SIZE)
      if(Object.keys(s.chunks).length!==count)throw new GuobaError('还有分片未上传，不能完成')
      diskSpace(path.dirname(desired),s.size*2)
      s.state='merging';this.write(s)
      const assembled=path.join(this.base(id),'assembled.tmp')
      if(optionalStat(this.boundary,assembled))this.boundary.remove(assembled)
      const holder=this.boundary.openDir(this.base(id)), out=path.join(holder.path,'assembled.tmp')
      let fd
      const total=createHash('sha256');let written=0
      try{
        fd=fs.openSync(out,'wx',0o600)
        for(let i=0;i<count;i++) {
          checkCanceled()
          const {handle,stat}=await this.boundary.openFile(path.join(this.base(id),`${i}.part`))
          let buf
          try{if(stat.size>CHUNK_SIZE)throw new GuobaError('分片尺寸异常');buf=Buffer.alloc(stat.size);let at=0;while(at<buf.length){const {bytesRead}=await handle.read(buf,at,buf.length-at,at);if(!bytesRead)break;at+=bytesRead}if(at!==buf.length)throw new GuobaError('分片读取不完整')}finally{await handle.close()}
          if(stat.size!==Math.min(CHUNK_SIZE,s.size-i*CHUNK_SIZE)||sha(buf)!==s.chunks[i])throw new GuobaError('保存的分片校验失败，未发布文件')
          let at=0;while(at<buf.length){const n=fs.writeSync(fd,buf,at,buf.length-at);if(!n)throw new Error('short write');at+=n}
          total.update(buf);written+=buf.length
          await new Promise(resolve=>setImmediate(resolve))
        }
        fs.fsyncSync(fd)
      }finally{if(fd!==undefined)fs.closeSync(fd);holder.close()}
      if(written!==s.size||total.digest('hex')!==s.sha256)throw new GuobaError('完整文件校验失败，未发布文件')
      if(s.kind==='backup'){try{readBackupManifest(assembled)}catch(e){throw new GuobaError(`不是有效的锅巴备份包：${e.message}`)}}
      checkCanceled()
      const stage=`.guoba-upload-${id}.tmp`,stagePinned=path.join(parent.path,stage)
      // 同目录临时副本和目标共享文件身份；复制期间仍不可见。
      if(optionalStat(this.boundary,path.join(path.dirname(desired),stage)))throw new GuobaError('暂存文件已存在，请清理此断点后重传')
      const input=await this.boundary.openFile(assembled)
      try{await pipeline(input.handle.createReadStream({autoClose:false}),fs.createWriteStream(stagePinned,{flags:'wx',mode:0o600}))}finally{await input.handle.close()}
      const stageFd=fs.openSync(stagePinned,fs.constants.O_RDWR | (fs.constants.O_NOFOLLOW||0))
      try{fs.fsyncSync(stageFd)}finally{fs.closeSync(stageFd)}
      try{checkCanceled()}catch(e){this.boundary.remove(path.join(path.dirname(desired),stage));throw e}
      let name=path.basename(desired)
      if(optionalStat(this.boundary,desired)){const ext=path.extname(name);name=`${path.basename(name,ext)}-${id.slice(0,8)}${ext}`}
      const target=path.join(path.dirname(desired),name)
      s.intent={rel:path.relative(this.boundary.root,target).split(path.sep).join('/'),stage,identity:identity(fs.lstatSync(stagePinned))};s.state='publishing';this.write(s)
      fs.linkSync(stagePinned,path.join(parent.path,name)) // EEXIST 不换名，重试仍使用同一个意图
      s.state='done';s.saved=name;s.updatedAt=Date.now();this.write(s)
      this.cleanup(s);return this.public(s)
    }catch(e){
      // 未记录发布意图时，允许重传/重新合并；已记录时保持意图以便幂等恢复。
      try{const s=this.read(id,owner);if(!s.intent && s.state==='merging'){s.state='uploading';this.write(s)}}catch{}
      throw e
    }finally{parent?.close();this.busy.delete(id)}
  }
  cleanup(s){
    // done 记录保留，重复完成仍返回原结果；只清理已知暂存文件。
    try{
      if(s.intent){const abs=this.boundary.resolve(path.join(path.dirname(s.intent.rel),s.intent.stage));if(sameIdentity(optionalStat(this.boundary,abs),s.intent.identity))this.boundary.remove(abs)}
      for(const e of this.boundary.list(this.base(s.id)))if(/^\d+\.part(?:\.chunk-[a-f0-9-]{36}\.tmp)?$/.test(e.name)||e.name==='assembled.tmp')this.boundary.remove(path.join(this.base(s.id),e.name))
    }catch(e){globalThis.logger?.warn?.(`[Guoba] 断点清理稍后重试：${e.message}`)}
  }
  discard(id,owner,authorize){
    if(this.busy.has(id))throw new GuobaError('正在合并，暂时不能清理')
    const s=this.read(validId(id),owner);authorize(s)
    // 中断在发布阶段也能清理：只移除本会话的暂存，不碰目标（可能已成功发布）。
    const desired=authorize(s),stage=path.join(path.dirname(desired),`.guoba-upload-${id}.tmp`)
    const st=optionalStat(this.boundary,stage)
    if(st){
      if(s.intent && !sameIdentity(st,s.intent.identity))throw new GuobaError('暂存文件已变化，未自动删除，请检查日志')
      this.boundary.remove(stage)
    }
    this.boundary.remove(this.base(id));return true
  }
}
