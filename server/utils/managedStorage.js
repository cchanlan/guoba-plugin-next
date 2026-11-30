import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import GuobaError from '../../framework/src/components/GuobaError.js'

export const MANAGED_DIRS = ['data/guoba/recycle-bin', 'data/guoba/resumable-uploads', 'data/guoba/update-previews']
export function isManaged(rel, ancestors = false) {
  const p = String(rel).split(path.sep).join('/').replace(/\/$/, '')
  if(p.split('/').some(n=>/^\.guoba-upload-[a-f0-9-]{36}\.tmp$/.test(n)))return true
  return MANAGED_DIRS.some(d => p === d || p.startsWith(d + '/') || (ancestors && d.startsWith(p + '/')))
}
export function assertPublic(boundary, abs, ancestors = false) {
  if (isManaged(path.relative(boundary.root, abs), ancestors)) throw new GuobaError('这是文件管理内部目录，请使用回收站或断点上传入口操作')
}
export const identity = st => st && ({dev:st.dev, ino:st.ino, size:st.size, mtimeMs:st.mtimeMs})
export const sameIdentity = (st, id) => !!st && !!id && st.dev === id.dev && st.ino === id.ino && st.size === id.size && st.mtimeMs === id.mtimeMs
export function atomicJson(boundary, abs, value) {
  boundary.withParent(abs, (dest, parent) => {
    const tmp = path.join(parent, `.state-${randomUUID()}.tmp`)
    const fd = fs.openSync(tmp, 'wx', 0o600)
    try { fs.writeFileSync(fd, JSON.stringify(value)); fs.fsyncSync(fd) }
    finally { fs.closeSync(fd) }
    try { fs.renameSync(tmp, dest) } finally { fs.rmSync(tmp, {force:true}) }
  })
}
export function readJson(boundary, abs) {
  return boundary.withParent(abs, p => {
    const st=fs.lstatSync(p)
    if(!st.isFile() || st.nlink !== 1 || st.size > 2*1024*1024) throw new GuobaError('管理记录异常，请检查日志')
    const fd=fs.openSync(p, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0))
    try { return JSON.parse(fs.readFileSync(fd,'utf8')) } finally { fs.closeSync(fd) }
  })
}
export function optionalStat(boundary, abs) {
  const parts=path.relative(boundary.root,abs).split(path.sep)
  let at=boundary.root, st
  for(const part of parts) {
    at=path.join(at,part)
    st=boundary.withParent(at,p=>fs.lstatSync(p,{throwIfNoEntry:false}))
    if(!st)return null
    if(st.isSymbolicLink()) throw new GuobaError('路径包含链接，已停止操作')
  }
  return st
}
export function validId(id) {
  if (typeof id !== 'string' || !/^[a-f0-9]{8}-[a-f0-9-]{27}$/i.test(id)) throw new GuobaError('记录编号不合法')
  return id
}
export function diskSpace(abs, required, reserve = 256*1024*1024) {
  const st=fs.statfsSync?.(abs)
  if(st && required + reserve > st.bavail * st.bsize) throw new GuobaError('磁盘空间不足，请清理后重试')
}
