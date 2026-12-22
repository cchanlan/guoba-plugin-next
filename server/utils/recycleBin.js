import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import GuobaError from '../../framework/src/components/GuobaError.js'
import {atomicJson, readJson, optionalStat, validId, identity, sameIdentity} from './managedStorage.js'
import {dirStats} from './fsWalk.js'

/** 只做同文件系统的原子移动；失败绝不降级成永久删除。 */
export class RecycleBin {
  constructor(boundary, options = () => ({})) {
    this.boundary=boundary; this.dir=path.join(boundary.root,'data/guoba/recycle-bin'); this.options=options; this.busy=false
  }
  settings() {
    const s=this.options() || {}
    return {
      enabled:s.enabled !== false,
      maxBytes:Math.max(1,Math.min(102400,Number(s.maxMiB)||2048))*1024*1024,
      autoPurgeEnabled:s.autoPurgeEnabled === true,
      retentionDays:Math.max(1,Math.min(3650,Math.trunc(Number(s.retentionDays))||30)),
    }
  }
  base(id) { return path.join(this.dir,validId(id)) }
  write(m) { atomicJson(this.boundary,path.join(this.base(m.id),'item.json'),m) }
  read(id) {
    const m=readJson(this.boundary,path.join(this.base(id),'item.json'))
    if(m.id!==id || typeof m.path!=='string' || !m.path || !Number.isSafeInteger(m.bytes) || m.bytes<0 || !m.identity) throw new GuobaError('回收记录损坏，已停止操作')
    this.boundary.resolve(m.path)
    return m
  }
  recover(m) {
    const payload=optionalStat(this.boundary,path.join(this.base(m.id),'payload'))
    if(m.state==='moving') {
      if(sameIdentity(payload,m.identity)) {m.state='ready';this.write(m)}
      else if(!payload) {m.state='interrupted';this.write(m)}
      else throw new GuobaError('回收文件已变化，请检查日志')
    }
    if(m.state==='restoring') {
      const target=optionalStat(this.boundary,this.boundary.resolve(m.path))
      if(sameIdentity(payload,m.identity) && sameIdentity(target,m.identity)) {this.boundary.remove(path.join(this.base(m.id),'payload'));m.state='restored';this.write(m)}
      else if(sameIdentity(payload,m.identity)) {m.state='ready';this.write(m)}
      else if(!payload && sameIdentity(optionalStat(this.boundary,this.boundary.resolve(m.path)),m.identity)) {
        m.state='restored';this.write(m)
      } else throw new GuobaError('恢复状态不确定，未自动删除任何文件')
    }
    return m
  }
  list(authorize=()=>{}) {
    this.boundary.mkdirParents(this.dir)
    const items=[]; let used=0; let damaged=0
    for(const e of this.boundary.list(this.dir)) {
      if(!e.isDirectory() || !/^[a-f0-9-]{36}$/.test(e.name))continue
      try {
        const m=this.recover(this.read(e.name))
        if(['ready','purging'].includes(m.state))used+=m.bytes
        try{authorize(this.boundary.resolve(m.path))}catch{continue}
        if(['ready','purging','interrupted'].includes(m.state)) items.push(m)
      } catch(e) { damaged++;globalThis.logger?.warn?.(`[Guoba] 回收记录 ${e.name} 异常：${e.message}`) }
    }
    return {items:items.sort((a,b)=>b.createdAt-a.createdAt),used,damaged,...this.settings()}
  }
  async move(abs) {
    if(this.busy)throw new GuobaError('回收站正在处理其他操作，请稍后重试')
    this.busy=true
    try {
      const settings=this.settings(), st=this.boundary.stat(abs)
      if(st.isFile()&&st.nlink!==1)throw new GuobaError('多重硬链接文件不能移入回收站')
      const before=identity(st)
      let bytes=st.size
      if(st.isDirectory()) {
        const stats=await dirStats(abs,{readDir:p=>this.boundary.readDir(p),stat:p=>this.boundary.stat(p)})
        if(stats.partial)throw new GuobaError('目录过大或无法完整检查，未删除；请拆分后移入回收站')
        bytes=stats.size
      }
      if(this.list().damaged)throw new GuobaError('回收站有异常记录，请检查后再移入文件')
      if(settings.autoPurgeEnabled)this.purgeExpired()
      if(this.list().used+bytes>settings.maxBytes)throw new GuobaError('回收站容量不足，请先清理；原文件未删除')
      if(!sameIdentity(this.boundary.stat(abs),before))throw new GuobaError('文件已变化，请刷新后重试')
      const id=randomUUID(), base=this.base(id)
      this.boundary.mkdirParents(base)
      const m={id,path:path.relative(this.boundary.root,abs).split(path.sep).join('/'),bytes,isDir:st.isDirectory(),createdAt:Date.now(),state:'moving',identity:before}
      this.write(m)
      const src=this.boundary.openDir(path.dirname(abs)), dest=this.boundary.openDir(base)
      try { fs.renameSync(path.join(src.path,path.basename(abs)),path.join(dest.path,'payload')) }
      catch(e){if(e.code==='EXDEV')throw new GuobaError('此目录跨文件系统，不能安全移入回收站，原文件未删除');throw e}
      finally{src.close();dest.close()}
      m.state='ready';this.write(m)
      return {ok:true,recycled:true,id}
    } finally {this.busy=false}
  }
  restore(id, authorize) {
    if(this.busy)throw new GuobaError('回收站忙，请稍后重试')
    const m=this.recover(this.read(validId(id))), abs=this.boundary.resolve(m.path)
    authorize(abs)
    if(m.state!=='ready')throw new GuobaError('此记录当前不能恢复')
    if(optionalStat(this.boundary,abs))throw new GuobaError('原路径已存在同名文件，未覆盖；请先重命名或移走')
    // 父目录消失时不擅自重建，避免把文件恢复到不同的目录树。
    const parent=this.boundary.openDir(path.dirname(abs)), source=this.boundary.openDir(this.base(id))
    try {
      if(!sameIdentity(this.boundary.stat(path.join(this.base(id),'payload')),m.identity))throw new GuobaError('回收文件已变化，未恢复')
      m.state='restoring';this.write(m)
      const target=path.join(parent.path,path.basename(abs)), payload=path.join(source.path,'payload')
      // 文件用独占硬链接，目录用预留空目录，拒绝任何已有目标。
      if(!m.isDir) {fs.linkSync(payload,target);fs.unlinkSync(payload)}
      else {
        fs.mkdirSync(target)
        try {fs.renameSync(payload,target)} catch(e){try{fs.rmdirSync(target)}catch{};throw e}
      }
      m.state='restored';this.write(m)
      this.boundary.remove(this.base(id))
      return {ok:true,path:m.path}
    } finally {parent.close();source.close()}
  }
  purgeMany(items,authorize=()=>{}) {
    const purged=[],failed=[]
    for(const item of items){
      try {
        this.#purgeOne(item.id,authorize)
        purged.push(item.id)
      } catch(e) {
        const message=e?.message || String(e)
        failed.push({id:item.id,path:item.path,message})
        globalThis.logger?.warn?.(`[Guoba] 回收站自动清理 ${item.path || item.id} 失败：${message}`)
      }
    }
    return {ok:failed.length===0,purged:purged.length,failed}
  }
  purgeAll(authorize) {
    const state=this.list(authorize)
    const result=this.purgeMany(state.items,authorize)
    const remaining=this.list(authorize).items.length
    return {...result,damaged:state.damaged,remaining}
  }
  purgeExpired(now=Date.now()) {
    const settings=this.settings()
    if(!settings.autoPurgeEnabled){
      return {ok:true,purged:0,failed:[],damaged:0,retentionDays:settings.retentionDays,cutoff:null}
    }
    const cutoff=now-settings.retentionDays*24*60*60*1000
    const state=this.list()
    const expired=state.items.filter(item=>Number.isFinite(item.createdAt) && item.createdAt<=cutoff)
    const result=this.purgeMany(expired)
    return {...result,damaged:state.damaged,retentionDays:settings.retentionDays,cutoff}
  }
  #purgeOne(id,authorize) {
    const m=this.recover(this.read(validId(id)))
    authorize(this.boundary.resolve(m.path))
    if(!['ready','purging','interrupted'].includes(m.state))throw new GuobaError('此记录当前不能清理')
    m.state='purging';this.write(m)
    this.boundary.remove(this.base(id));return {ok:true}
  }
  purge(id,authorize) {
    if(this.busy)throw new GuobaError('回收站忙，请稍后重试')
    return this.#purgeOne(id,authorize)
  }
}
