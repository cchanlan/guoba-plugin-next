import path from 'node:path'
import fs from 'node:fs'
import {randomUUID} from 'node:crypto'
import GuobaError from '../../framework/src/components/GuobaError.js'
import {atomicJson,readJson,validId} from './managedStorage.js'

/** 仅存元数据/摘要/文件名，不落盘diff正文或登录令牌。 */
export class PluginUpdatePreviewStore {
 constructor(boundary){this.boundary=boundary;this.dir=path.join(boundary.root,'data/guoba/update-previews')}
 file(id){return path.join(this.dir,validId(id)+'.json')}
 create(owner,options,items){
  if(!owner)throw new GuobaError('登录已失效')
  this.boundary.mkdirParents(this.dir)
  let count=0
  for(const e of this.boundary.list(this.dir)){
   if(!/^[a-f0-9-]{36}\.json$/.test(e.name))continue
   const abs=path.join(this.dir,e.name),old=readJson(this.boundary,abs)
   if(old.expiresAt<Date.now())this.boundary.remove(abs);else count++
  }
  if(count>=100)throw new GuobaError('更新预览过多，请稍后重试')
  const record={id:randomUUID(),owner,options,items,createdAt:Date.now(),expiresAt:Date.now()+10*60*1000,state:'ready'}
  if(Buffer.byteLength(JSON.stringify(record))>1500*1024)throw new GuobaError('本次预览内容过多，请分批选择插件')
  atomicJson(this.boundary,this.file(record.id),record)
  return this.public(record)
 }
 read(id,owner){
  const m=readJson(this.boundary,this.file(validId(id)))
  if(m.id!==id||m.owner!==owner||m.expiresAt<Date.now()||m.state!=='ready')throw new GuobaError('插件更新预览已过期或已使用，请重新预览')
  return m
 }
 public(m){return {token:m.id,expiresAt:m.expiresAt,options:m.options,items:m.items,counts:{plugins:m.items.length,update:m.items.filter(i=>i.disposition==='update').length,skip:m.items.filter(i=>i.disposition!=='update').length,conflicts:m.items.reduce((n,i)=>n+i.counts.conflicts,0),collisions:m.items.reduce((n,i)=>n+i.counts.collisions,0)}}}
 consume(m){m.state='starting';atomicJson(this.boundary,this.file(m.id),m)}
 restore(m){m.state='ready';atomicJson(this.boundary,this.file(m.id),m)}
}
