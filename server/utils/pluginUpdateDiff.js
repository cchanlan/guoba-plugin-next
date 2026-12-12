import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {runGit} from './gitRepo.js'
import GuobaError from '../../framework/src/components/GuobaError.js'

const LIMIT = 128 * 1024
const result = (kind, text = '', message = '') => ({kind, text, message})
function decode(bytes) {
  if (bytes.includes(0)) return result('binary', '', '二进制文件，无法按文本对比')
  try { return result('text', new TextDecoder('utf-8', {fatal: true}).decode(bytes)) }
  catch { return result('binary', '', '文件不是 UTF-8 文本，无法按文本对比') }
}
async function localContent(state) {
  if (state.type === 'missing') return result('missing', '', '本地不存在此文件')
  if (state.type !== 'file') return result(state.type, '', state.type.includes('link') ? '此路径是目录链接或符号链接，不读取链接目标' : '此路径不是普通文件，无法按文本对比')
  if (state.size > LIMIT) return result('large', '', '文件过大，请在服务器查看完整内容')
  const fd = await fs.promises.open(state.abs, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0))
  try {
    const st = await fd.stat()
    if (!st.isFile() || st.nlink !== 1 || st.dev !== state.identity[0] || st.ino !== state.identity[1] || st.size !== state.size || st.mtimeMs !== state.identity[4] || st.ctimeMs !== state.identity[5]) throw new GuobaError('文件已变化，请重新预览')
    const bytes = Buffer.alloc(st.size)
    let offset = 0
    while (offset < bytes.length) {
      const {bytesRead} = await fd.read(bytes, offset, bytes.length - offset, offset)
      if (!bytesRead) throw new GuobaError('文件读取中发生变化，请重新预览')
      offset += bytesRead
    }
    const after = await fd.stat()
    if (after.size !== st.size || after.mtimeMs !== st.mtimeMs || after.ctimeMs !== st.ctimeMs) throw new GuobaError('文件读取中发生变化，请重新预览')
    return decode(bytes)
  } finally { await fd.close() }
}
async function remoteContent(dir, target, file) {
  const options = {cwd: dir, maxOutput: LIMIT, timeout: 20000}
  const tree = await runGit(['--literal-pathspecs', 'ls-tree', '-z', target, '--', file], options)
  if (!tree.ok) throw new GuobaError('无法读取上游文件，请重新预览')
  const entry = tree.stdout.split('\0').map(line => /^(\d+) (\w+) ([a-f0-9]+)\t([\s\S]*)$/.exec(line)).find(m => m?.[4] === file)
  if (!entry) return result('missing', '', '上游版本不存在此文件')
  if (entry[1] === '120000') return result('symlink', '', '上游版本是符号链接，不读取链接目标')
  if (entry[2] !== 'blob') return result(entry[2], '', '上游版本是目录或子模块，无法按文本对比')
  const size = await runGit(['cat-file', '-s', entry[3]], options)
  if (!size.ok) throw new GuobaError('无法读取上游文件大小，请重新预览')
  if (Number(size.stdout.trim()) > LIMIT) return result('large', '', '文件过大，请在服务器查看完整内容')
  const blob = await runGit(['cat-file', 'blob', entry[3]], options)
  if (!blob.ok) throw new GuobaError('无法读取上游文件内容，请重新预览')
  if (blob.stdout.includes('\ufffd')) return result('binary', '', '文件编码无法按 UTF-8 展示，请在服务器查看')
  return decode(Buffer.from(blob.stdout))
}
function parseRows(patch) {
  const rows = []
  let left = 0, right = 0, started = false, removed = [], added = []
  const flush = () => {
    for (let i = 0; i < Math.max(removed.length, added.length); i++) rows.push({left: removed[i] || null, right: added[i] || null})
    removed = []; added = []
  }
  for (const line of patch.split('\n')) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line)
    if (hunk) { flush(); left = Number(hunk[1]); right = Number(hunk[2]); started = true; rows.push({hunk: line}); continue }
    if (!started) continue
    if (line.startsWith('-')) removed.push({number: left++, text: line.slice(1), kind: 'removed'})
    else if (line.startsWith('+')) added.push({number: right++, text: line.slice(1), kind: 'added'})
    else if (line.startsWith(' ')) { flush(); rows.push({left: {number: left++, text: line.slice(1), kind: 'context'}, right: {number: right++, text: line.slice(1), kind: 'context'}}) }
    else if (line.startsWith('\\')) { flush(); rows.push({note: '上一行在文件末尾没有换行符'}) }
  }
  flush()
  return rows
}
/** 两侧读取真实文件内容；临时文件仅用于生成上下文对齐，不改原仓库。 */
export async function compareUpdateFiles(dir, target, file, localState) {
  const [local, remote] = await Promise.all([localContent(localState), remoteContent(dir, target, file)])
  const out = {local, remote, rows: [], identical: false, message: ''}
  if (![local, remote].every(side => side.kind === 'text' || side.kind === 'missing')) return out
  out.identical = local.kind === remote.kind && local.text === remote.text
  if (out.identical) { out.message = local.kind === 'missing' ? '两侧都不存在此文件' : local.text ? '本地文件与上游版本内容相同' : '两侧都是空文件'; return out }
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'guoba-file-compare-'))
  try {
    fs.writeFileSync(path.join(temp, 'local'), local.text, {mode: 0o600})
    fs.writeFileSync(path.join(temp, 'remote'), remote.text, {mode: 0o600})
    const diff = await runGit(['-c', 'diff.external=', 'diff', '--no-index', '--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', '--unified=4', '--', 'local', 'remote'], {cwd: temp, maxOutput: 512 * 1024, timeout: 20000, env: {LC_ALL: 'C'}})
    if (diff.truncated) { out.message = '差异内容过大，请在服务器查看完整内容'; return out }
    if (diff.code !== 0 && diff.code !== 1) throw new GuobaError('无法生成文件对比，请重新预览')
    out.rows = parseRows(diff.stdout)
    return out
  } finally { fs.rmSync(temp, {recursive: true}) }
}
