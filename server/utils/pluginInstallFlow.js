import fs from 'node:fs'
import path from 'node:path'
import {PLUGIN_NAME_RE, installPluginDeps, PNPM, NEED_SHELL} from './pluginDeps.js'

export function validateInstallLinks(links,whitelist=['github.com','gitee.com','gitcode.com','gitlab.com']) {
  if(!Array.isArray(links)||!links.length||links.length>50) throw new Error('请选择 1–50 个插件')
  const seen=new Map(),out=[]
  for(const raw of links){
    if(typeof raw!=='string'||raw.length>2048) throw new Error('仓库地址不合法')
    let u;try{u=new URL(raw.trim())}catch{throw new Error('请填写完整的 HTTP(S) 仓库地址')}
    if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.search||u.hash) throw new Error('仓库地址不能包含凭证、参数或片段')
    const host=u.hostname.toLowerCase()
    if(!whitelist.some(d=>host===String(d).toLowerCase()||host.endsWith('.'+String(d).toLowerCase()))) throw new Error(`不允许从 ${host} 安装插件，请先配置 Git 安装白名单`)
    const parts=u.pathname.replace(/\/+$/,'').split('/').filter(Boolean)
    const name=(parts.at(-1)||'').replace(/\.git$/i,'')
    if(parts.length<2||!PLUGIN_NAME_RE.test(name)||name==='.'||name==='..'||name.startsWith('-')||name.startsWith('.')) throw new Error('仓库名称不合法')
    u.pathname='/'+parts.join('/');const url=u.href
    const key=name.toLowerCase()
    if(seen.has(key)){if(seen.get(key)!==url)throw new Error(`所选仓库 ${name} 的安装目录重名，请分开选择`);continue}
    seen.set(key,url);out.push({name,url})
  }
  return out
}
export function hasWorkspace(root) {
  if(fs.existsSync(path.join(root,'pnpm-workspace.yaml'))) return true
  try{return !!JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).workspaces}catch{return false}
}
export async function prepareBatchDeps(root,names,io) {
  const list=[];const deferred=hasWorkspace(root)
  for(const name of [...new Set(names)]) {
    io.checkCanceled?.()
    list.push(await installPluginDeps(root,name,{...io,deferInstall:deferred}))
  }
  return list
}
export async function installRootDeps(root,io) {
  io.checkCanceled?.()
  const res=await io.spawnLogged(PNPM,['install','--no-frozen-lockfile'],{cwd:root,shell:NEED_SHELL})
  return {ran:true,ok:res.code===0,reason:res.code===0?'':'统一安装依赖失败，请检查任务日志'}
}
