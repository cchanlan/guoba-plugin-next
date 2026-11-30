import path from 'node:path'
import fs from 'node:fs'
import {createHash,randomUUID} from 'node:crypto'
import GuobaError from '../../framework/src/components/GuobaError.js'
import {readEntries} from './zip.js'
import {atomicJson,readJson,validId,isManaged} from './managedStorage.js'

/** 包和所有目标/祖先的元数据均参与摘要；分页也验证，不截断实际检查。 */
export async function inspectRestoreTargets(boundary,abs,manifest,prefixes,opts,{offset=0,limit=100}={}) {
  const archive=boundary.stat(abs),{entries}=readEntries(abs)
  const hash=createHash('sha256'), rows=[], counts={add:0,overwrite:0,directory:0,blocked:0,pending:0}
  const snap=st=>st?[st.dev,st.ino,st.mode,st.nlink,st.size,st.mtimeMs,st.ctimeMs]:null
  hash.update(JSON.stringify([opts,snap(archive),entries.map(e=>[e.name,e.size,e.csize,e.crc])]))
  const names=new Set(manifest.plugins.map(p=>p.name)), requested=new Set(opts.plugins)
  let index=0,required=0
  for(const e of entries) {
    if(!prefixes.some(p=>e.name===p || e.name.startsWith(p+'/')))continue
    const rel=e.name.slice(6),parts=rel.replace(/\/$/,'').split('/'),partsSnapshot=[]
    let at=boundary.root,existing=null,blocked='',isDir=e.name.endsWith('/')
    try{
      if(isManaged(rel.replace(/\/$/,'')))throw new Error('内部管理目录不可还原')
      for(let n=0;n<parts.length;n++){
        at=path.join(at,parts[n])
        const st=boundary.withParent(at,p=>fs.lstatSync(p,{throwIfNoEntry:false}))
        partsSnapshot.push(snap(st))
        if(!st)break
        if(st.isSymbolicLink() || (!st.isDirectory() && (!st.isFile() || st.nlink!==1)))throw new Error('路径包含链接或特殊文件')
        if(n<parts.length-1 && !st.isDirectory())throw new Error('父路径不是目录')
        if(n===parts.length-1)existing=st
      }
      if(existing && isDir!==existing.isDirectory())throw new Error('文件与目录类型冲突')
    }catch(e){blocked=e.message}
    const plugin=rel.match(/^plugins\/([^/]+)\//)?.[1]
    let pending=false
    if(plugin && names.has(plugin)){
      try{
        const st=boundary.withParent(path.join(boundary.root,'plugins',plugin),p=>fs.lstatSync(p,{throwIfNoEntry:false}))
        if(st && (!st.isDirectory() || st.isSymbolicLink()))blocked='插件路径不是普通目录'
        pending=!st&&!requested.has(plugin)
      }catch{pending=!requested.has(plugin)}
    }
    let targetPath=rel
    if(pending && !blocked){
      targetPath='data/guoba/backups/.pending-restore/'+rel.slice(8)
      let pendingAt=boundary.root
      try{
        const pieces=targetPath.replace(/\/$/,'').split('/')
        for(let n=0;n<pieces.length;n++){
          pendingAt=path.join(pendingAt,pieces[n])
          const st=boundary.withParent(pendingAt,p=>fs.lstatSync(p,{throwIfNoEntry:false}))
          partsSnapshot.push(['pending',snap(st)])
          if(!st)break
          if(st.isSymbolicLink() || (n<pieces.length-1 ? !st.isDirectory() : (isDir!==st.isDirectory() || (!isDir&&(!st.isFile()||st.nlink!==1)))))throw new Error('暂存路径有类型冲突或链接')
          if(n===pieces.length-1)existing=st
        }
      }catch(e){blocked=e.message}
    }
    const action=blocked?'blocked':pending?'pending':isDir?'directory':existing?'overwrite':'add'
    counts[action]++;required+=e.size+(existing?.isFile()?existing.size:0)
    hash.update(JSON.stringify([rel,e.size,action,blocked,partsSnapshot]))
    if(index>=offset&&rows.length<limit)rows.push({path:rel,targetPath,size:e.size,action,reason:blocked||(pending?`将写入 ${targetPath}${existing?.isFile()?'（覆盖已有暂存文件）':''}`:'')})
    index++
    if(index%100===0)await new Promise(resolve=>setImmediate(resolve))
  }
  // 插件 clone 目标也参与校验，即便本次未选择任何包内文件。
  for(const name of opts.plugins){
    let state
    try{state=snap(boundary.withParent(path.join(boundary.root,'plugins',name),p=>fs.lstatSync(p,{throwIfNoEntry:false})))}catch{state=null}
    hash.update(JSON.stringify(['plugin',name,state]))
    if(!names.has(name))throw new GuobaError('所选插件不在此备份包内')
  }
  let free=null
  const disk=fs.statfsSync?.(boundary.root)
  if(disk)free=disk.bavail*disk.bsize
  const enough=free==null||required+512*1024**2<=free
  return {signature:hash.digest('hex'),rows,total:index,counts,required,free,canRestore:!counts.blocked&&enough,spaceEnough:enough,offset,limit}
}
export class RestorePreviewStore {
  constructor(boundary,dir){this.boundary=boundary;this.dir=path.join(dir,'.restore-previews');this.busy=new Set()}
  file(id){return path.join(this.dir,validId(id)+'.json')}
  create(owner,options,result){
    if(!owner)throw new GuobaError('登录已失效')
    this.boundary.mkdirParents(this.dir)
    let count=0
    for(const e of this.boundary.list(this.dir)){
      if(!/^[a-f0-9-]{36}\.json$/.test(e.name))continue
      const p=path.join(this.dir,e.name),m=readJson(this.boundary,p)
      if(m.expiresAt<Date.now()&&!this.busy.has(m.id))this.boundary.remove(p)
      else count++
    }
    if(count>=100)throw new GuobaError('还原预览过多，请稍后重新预览')
    const id=randomUUID(),m={id,owner,options,signature:result.signature,expiresAt:Date.now()+10*60*1000,state:'ready'}
    atomicJson(this.boundary,this.file(id),m)
    return {token:id,expiresAt:m.expiresAt,...result}
  }
  read(id,owner){
    const m=readJson(this.boundary,this.file(id))
    if(m.owner!==owner||m.expiresAt<Date.now()||m.state!=='ready')throw new GuobaError('还原预览已过期或已使用，请重新预览')
    return m
  }
  async confirm(id,owner,build,run){
    validId(id)
    if(this.busy.has(id))throw new GuobaError('还原正在提交，请勿重复点击')
    this.busy.add(id)
    try{
      const m=this.read(id,owner),current=await build(m.options)
      if(current.signature!==m.signature)throw new GuobaError('备份包或本地文件已变化，请重新预览后还原')
      if(!current.canRestore)throw new GuobaError('存在路径冲突或磁盘空间不足，不能开始还原')
      m.state='starting';atomicJson(this.boundary,this.file(id),m)
      try{return await run(m.options)}catch(e){m.state='ready';atomicJson(this.boundary,this.file(id),m);throw e}
    }finally{this.busy.delete(id)}
  }
}
