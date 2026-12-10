import {isManaged} from './managedStorage.js'
import {readEntries, readEntryBuffer} from './zip.js'

export const BACKUP_MANIFEST_VERSION = 1
const NAME_RE = /^[\w.-]+$/
function validPath(value, {dot = false} = {}) {
  if (typeof value !== 'string' || !value || value.length > 8192 || /[\x00-\x1f\\]/u.test(value) || value.startsWith('/') || /^[a-zA-Z]:/.test(value)) return false
  if (value === '.') return dot
  // POSIX allows colons in ordinary filename components; drive prefixes above stay blocked.
  return value.replace(/\/$/, '').split('/').every(p => p && p !== '.' && p !== '..')
}
function validateManifest(manifest, archiveEntries) {
  if (!Number.isSafeInteger(manifest.version) || manifest.version < 1) throw new Error('备份清单版本不合法')
  const keys = new Set()
  for (const entry of manifest.entries) {
    const target = entry?.target
    const name = typeof target === 'string' && target.startsWith('plugin:') ? target.slice(7) : ''
    if (!entry || typeof entry.key !== 'string' || !entry.key || keys.has(entry.key)
      || (target !== 'root' && (!name || !NAME_RE.test(name) || name === '.' || name === '..'))
      || !validPath(entry.rel, {dot: target !== 'root'})
      || (entry.paths != null && (!Array.isArray(entry.paths) || !entry.paths.length || !entry.paths.every(p => validPath(p, {dot: target !== 'root'}))))) {
      throw new Error('备份清单存在非法、重复条目或路径')
    }
    keys.add(entry.key)
  }
  const plugins = new Set()
  for (const plugin of manifest.plugins) {
    if (!plugin || typeof plugin.name !== 'string' || !NAME_RE.test(plugin.name) || ['.', '..'].includes(plugin.name) || plugins.has(plugin.name)) throw new Error('备份清单插件名不合法或重复')
    plugins.add(plugin.name)
  }
  const normalized = new Set()
  for (const entry of archiveEntries) {
    if (![0,8].includes(entry.method)) throw new Error('ZIP 存在当前不支持的压缩方式')
    if (!validPath(entry.name)) throw new Error('ZIP 存在非法路径')
    const name = entry.name.replace(/\/$/, '')
    if (normalized.has(name)) throw new Error('ZIP 存在同路径文件与目录冲突')
    normalized.add(name)
    if (name.startsWith('files/') && isManaged(name.slice(6))) throw new Error('备份包不能覆盖回收站或断点上传目录')
    if (name === 'files/data/guoba/backups' || name.startsWith('files/data/guoba/backups/')) throw new Error('备份包不能覆盖备份管理自身目录')
  }
}

/** 列表、预览、上传和还原必须使用同一套校验，不再把所有读取异常都说成「不是锅巴的包」。 */
export function readBackupManifest(abs) {
  const {entries} = readEntries(abs)
  const entry = entries.find((e) => e.name === 'manifest.json')
  if (!entry) throw new Error('包里没有 manifest.json')
  if (entry.size > 8 * 1024 * 1024 || entry.csize > 8 * 1024 * 1024) throw new Error('备份清单过大，无法读取')
  const manifest = JSON.parse(readEntryBuffer(abs, entry, {maxSize: 8 * 1024 * 1024}).toString('utf8'))
  if (manifest?.version > BACKUP_MANIFEST_VERSION) throw new Error(`备份包版本（v${manifest.version}）比当前锅巴新，请先升级锅巴`)
  if (!manifest || !Array.isArray(manifest.entries) || !Array.isArray(manifest.plugins)) {
    throw new Error('备份清单缺少有效的内容或插件列表')
  }
  validateManifest(manifest, entries)
  return manifest
}
