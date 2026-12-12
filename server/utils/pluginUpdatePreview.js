import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {createHash} from 'node:crypto'
import {runGit,fetchRepo} from './gitRepo.js'
import {compareUpdateFiles} from './pluginUpdateDiff.js'
import GuobaError from '../../framework/src/components/GuobaError.js'

const MAX_OUTPUT=16*1024*1024, MAX_FILES=10000, MAX_HASH_BYTES=512*1024*1024
const HASH=/^[a-f0-9]{40,64}$/
const noop=()=>{}
const gitOptions=(dir,opts={})=>({cwd:dir,maxOutput:MAX_OUTPUT,env:{GIT_OPTIONAL_LOCKS:'0'},...opts})
async function git(dir,args,opts={}){const r=await runGit(args,gitOptions(dir,opts));if(!r.ok)throw new GuobaError('无法安全读取插件仓库，请检查仓库状态或使用命令行处理');return r.stdout}
const digest=data=>createHash('sha256').update(data).digest('hex')
export function parseNameStatus(raw){
 const fields=raw.split('\0'),out=[]
 for(let i=0;i<fields.length&&fields[i];){const code=fields[i++],file=fields[i++];if(!file)throw new Error('git diff数据不完整');out.push({path:file,code})}
 return out
}
export function parsePorcelain(raw){
 const fields=raw.split('\0'),out=[]
 for(let i=0;i<fields.length&&fields[i];i++){
  const item=fields[i],code=item.slice(0,2),name=item.slice(3)
  if(!name||item[2]!==' ')throw new Error('git status数据不完整')
  out.push({path:name,code})
  if(/[RC]/.test(code)){const original=fields[++i];if(!original)throw new Error('git rename数据不完整');out.push({path:original,code:'rename-source'})}
 }
 return out
}
export function parseMergeTree(raw){
 const fields=raw.split('\0'),tree=fields.shift(),paths=new Map()
 if(!HASH.test(tree||''))throw new Error('merge-tree格式不支持')
 let i=0
 while(i<fields.length && fields[i]){
  const row=fields[i++],m=/^(\d+) ([a-f0-9]{40,64}) ([123])\t([\s\S]+)$/.exec(row)
  if(!m)throw new Error('merge-tree冲突格式不支持')
  const entry=paths.get(m[4])||{path:m[4],kind:'conflict',reason:'无法自动合并',stages:[]}
  entry.stages.push(Number(m[3]));paths.set(m[4],entry)
 }
 i++
 while(i<fields.length && fields[i]){
  const count=Number(fields[i++]);if(!Number.isSafeInteger(count)||count<1||count>10000)throw new Error('merge-tree消息格式不支持')
  const names=fields.slice(i,i+count);i+=count
  const type=fields[i++],message=fields[i++]
  if(!type||message===undefined)throw new Error('merge-tree消息不完整')
  if(type.startsWith('CONFLICT'))for(const name of names){
   const reason=/binary/i.test(type)?'二进制文件双方均有改动':/modify\/delete/i.test(type)?'一方修改、另一方删除':/rename/i.test(type)?'重命名冲突':/directory|file\/directory/i.test(type)?'文件与目录路径冲突':/submodule/i.test(type)?'子模块冲突':'同一内容无法自动合并'
   paths.set(name,{...(paths.get(name)||{}),path:name,kind:'conflict',reason})
  }
 }
 return {tree,conflicts:[...paths.values()]}
}
function safeRel(file){
 if(typeof file!=='string'||!file||file.includes('\0')||path.isAbsolute(file)||file.split('/').some(p=>!p||p==='.'||p==='..'||p.toLowerCase()==='.git')||/^[a-z]:/i.test(file))throw new GuobaError('仓库含不安全路径，已停止预览')
 return file
}
function fileState(dir,rel){
 safeRel(rel);let at=dir
 for(const [i,part] of rel.split('/').entries()){
  at=path.join(at,part);const st=fs.lstatSync(at,{throwIfNoEntry:false})
  if(!st)return {type:'missing'}
  const identity=[st.dev,st.ino,st.mode,st.size,st.mtimeMs,st.ctimeMs]
  if(st.isSymbolicLink())return {type:i===rel.split('/').length-1?'symlink':'ancestor-link',identity,link:fs.readlinkSync(at)}
  if(i<rel.split('/').length-1 && !st.isDirectory())return {type:'ancestor-file',identity}
  if(i===rel.split('/').length-1)return {type:st.isDirectory()?'directory':st.isFile()?'file':'special',identity,abs:at,size:st.size}
 }
}
async function hashFile(state){
 const fd=await fs.promises.open(state.abs,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0))
 try{
  const st=await fd.stat();if(!st.isFile()||st.nlink!==1||st.dev!==state.identity[0]||st.ino!==state.identity[1]||st.size!==state.size)throw new GuobaError('文件已变化或包含多重硬链接，请重新预览')
  const h=createHash('sha256'),b=Buffer.alloc(256*1024);let at=0
  while(at<st.size){const {bytesRead}=await fd.read(b,0,Math.min(b.length,st.size-at),at);if(!bytesRead)throw new GuobaError('文件读取中发生变化');h.update(b.subarray(0,bytesRead));at+=bytesRead}
  const after=await fd.stat();if(after.size!==st.size||after.mtimeMs!==st.mtimeMs||after.ctimeMs!==st.ctimeMs)throw new GuobaError('文件读取中发生变化，请重新预览')
  return h.digest('hex')
 }finally{await fd.close()}
}
/** 只读工作区、真实索引和stash；仅fetch会刷新远端引用，模拟全部在系统临时仓库。 */
export async function snapshotUpdateRepo(dir,{fetch=false,onSpawn,checkCanceled=noop}={}){
 checkCanceled()
 dir=fs.realpathSync(dir)
 const top=(await git(dir,['rev-parse','--show-toplevel'])).trim()
 if(fs.realpathSync(top)!==dir)throw new GuobaError('这不是独立插件仓库，不能把云崽主仓库当插件更新')
 const branch=(await git(dir,['symbolic-ref','--quiet','--short','HEAD'])).trim()
 const before=(await git(dir,['rev-parse','--verify','HEAD'])).trim()
 const upstream=(await git(dir,['rev-parse','--abbrev-ref','--symbolic-full-name','@{u}'])).trim()
 const remote=(await git(dir,['config','--get',`branch.${branch}.remote`])).trim()
 if(fetch){checkCanceled();const fetched=await fetchRepo(dir,remote,{onSpawn});if(!fetched.ok)throw new GuobaError('拉取上游引用失败，未改动插件文件，请检查网络后重新预览')}
 const target=(await git(dir,['rev-parse','--verify',`${upstream}^{commit}`])).trim()
 if(!HASH.test(before)||!HASH.test(target))throw new GuobaError('仓库提交编号不合法')
 const status=await git(dir,['status','--porcelain=v1','-z','--untracked-files=all'])
 const rows=parsePorcelain(status)
 if(rows.length>MAX_FILES)throw new GuobaError('本地改动文件过多，请分批处理后重新预览')
 const local=await git(dir,['diff','--name-status','--no-renames','-z',before,'--'])
 const incoming=await git(dir,['diff','--name-status','--no-renames','-z',before,target,'--'])
 const trackedRaw=await git(dir,['ls-files','-z']),upTree=await git(dir,['ls-tree','-r','-z','--name-only',target])
 const tracked=new Set(trackedRaw.split('\0').filter(Boolean)),upPaths=upTree.split('\0').filter(Boolean)
 if(upPaths.length>50000)throw new GuobaError('仓库文件数量过大，无法安全预览，请手动处理')
 const localRows=parseNameStatus(local),incomingRows=parseNameStatus(incoming)
 for(const r of rows)if(r.code!=='??'&&!localRows.some(x=>x.path===r.path))localRows.push({...r})
 const hash=createHash('sha256');hash.update(JSON.stringify([dir,branch,before,upstream,target,remote,status,local,incoming,trackedRaw]))
 // 已有索引阶段、配置和进行中的Git操作也参与快照，不保存其明文。
 const flags=(await git(dir,['ls-files','-v','-z'])).split('\0').filter(Boolean)
 if(flags.some(l=>l[0]==='S'||/[a-z]/.test(l[0])))throw new GuobaError('仓库使用了跳过检查/稀疏文件标记，请先在命令行处理，避免漏掉本地改动')
 const index=await git(dir,['ls-files','--stage','-z']);hash.update(index)
 const config=await git(dir,['config','--local','--null','--list']);hash.update(config)
 const gitDir=(await git(dir,['rev-parse','--absolute-git-dir'])).trim()
 const operations=['MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD','rebase-apply','rebase-merge'].filter(n=>fs.existsSync(path.join(gitDir,n)))
 hash.update(JSON.stringify(operations))
 const collisions=[],examined=new Set(rows.map(r=>r.path))
 for(const name of upPaths){
  checkCanceled();safeRel(name)
  if(tracked.has(name))continue
  const state=fileState(dir,name)
  if(state.type!=='missing'){
   // parent directories are ordinary; only the actual file or a blocking ancestor is a collision.
   let blocked=true
   for(const local of tracked)if(name.startsWith(local+'/')){blocked=false;break}
   if(state.type==='directory'&&[...tracked].some(local=>local.startsWith(name+'/'))){
    // 上游把已跟踪目录换成文件时，目录内未跟踪/忽略内容同样可能挡住更新或被强制删除。
    const unknown=await git(dir,['ls-files','--others','--exclude-standard','-z','--',name+'/'])
    const ignored=await git(dir,['ls-files','--others','--ignored','--exclude-standard','-z','--',name+'/'])
    blocked=!!(unknown||ignored)
    for(const name of (unknown+ignored).split('\0').filter(Boolean))examined.add(name)
   }
   if(blocked){collisions.push({path:name,kind:'collision',reason:'本地未跟踪或被忽略的文件/目录占用上游路径'});examined.add(name)}
  }
 }
 if(examined.size>MAX_FILES)throw new GuobaError('待检查的本地文件过多，请分批处理后预览')
 let bytes=0
 for(const name of [...examined].sort()){
  checkCanceled();const state=fileState(dir,name);let content=''
  if(state.type==='file'){bytes+=state.size;if(bytes>MAX_HASH_BYTES)throw new GuobaError('待检查的本地文件过大，请手动处理');content=await hashFile(state)}
  hash.update(JSON.stringify([name,{...state,abs:undefined},content]))
 }
 const count=(await git(dir,['rev-list','--left-right','--count',`${before}...${target}`])).trim().split(/\s+/).map(Number)
 const signature=hash.digest('hex')
 return {dir,branch,before,target,upstream,remote,signature,localRows,incomingRows,untracked:rows.filter(r=>r.code==='??').map(r=>r.path),dirty:rows.some(r=>r.code!=='??'),unmerged:rows.some(r=>r.code==='UU'||r.code==='AA'||r.code==='DD'||r.code.includes('U')),operations,collisions,ahead:count[0],behind:count[1]}
}
async function simulate(dir,snapshot,{checkCanceled=noop,onSpawn}={}){
 if(!snapshot.dirty)return {conflicts:[],simulated:true}
 const scratch=await fs.promises.mkdtemp(path.join(os.tmpdir(),'guoba-update-preview-'))
 try{
  await fs.promises.chmod(scratch,0o700)
  const work=path.join(scratch,'repo')
  await git(scratch,['clone','--shared','--no-hardlinks','--no-checkout','--quiet','--',dir,work],{onSpawn})
  const patch=await git(dir,['diff','--binary','--no-ext-diff','--no-textconv',snapshot.before,'--'],{onSpawn})
  checkCanceled();await git(work,['read-tree',snapshot.before],{onSpawn})
  if(patch)await git(work,['apply','--cached','--binary','--whitespace=nowarn','-'],{input:patch,onSpawn})
  const tree=(await git(work,['write-tree'],{onSpawn})).trim()
  const synthetic=(await git(work,['-c','user.name=Guoba Preview','-c','user.email=preview@localhost','commit-tree',tree,'-p',snapshot.before,'-m','temporary preview only'],{onSpawn})).trim()
  checkCanceled()
  const merge=await runGit(['merge-tree','--write-tree','--messages','-z',snapshot.target,synthetic],gitOptions(work,{onSpawn}))
  if(merge.code!==0&&merge.code!==1||merge.truncated||merge.timedOut)throw new Error('merge-tree unsupported')
  const parsed=parseMergeTree(merge.stdout)
  if(merge.code===1&&!parsed.conflicts.length)throw new Error('unknown conflicts')
  return {conflicts:parsed.conflicts.map(({path,kind,reason})=>({path,kind,reason})),simulated:true}
 }finally{await fs.promises.rm(scratch,{recursive:true,force:true})}
}
export async function previewUpdateRepo(dir,{mode='safe',fetch=true,checkCanceled=noop,onSpawn}={}){
 const snapshot=await snapshotUpdateRepo(dir,{fetch,checkCanceled,onSpawn})
 const map=new Map()
 const add=(file,field,value)=>{safeRel(file);const r=map.get(file)||{path:file,local:'',remote:'',kind:'change',reason:''};r[field]=value;map.set(file,r)}
 for(const r of snapshot.incomingRows)add(r.path,'remote',r.code)
 for(const r of snapshot.localRows)add(r.path,'local',r.code)
 const simulated={conflicts:[],simulated:!snapshot.dirty}
 let simulationError=''
 if(snapshot.dirty&&!snapshot.unmerged&&!snapshot.operations.length){
  const drivers=await runGit(['config','--get-regexp','^merge\\..*\\.driver$|^merge\\.default$'],gitOptions(dir))
  if(drivers.ok&&drivers.stdout.trim())simulationError='仓库配置了自定义合并驱动，无法保证临时仓库预演与实际结果一致'
  else try{Object.assign(simulated,await simulate(dir,snapshot,{checkCanceled,onSpawn}))}
  catch{simulationError='当前Git版本或仓库改动不支持安全自动合并预演，未尝试修改工作区'}
 }
 for(const r of [...simulated.conflicts,...snapshot.collisions]){add(r.path,'kind',r.kind);add(r.path,'reason',r.reason)}
 for(const r of map.values())if(r.kind==='change'&&r.local&&r.remote){r.kind='overlap';r.reason=simulated.simulated?'双方改动同一文件，内容预演可自动合并':'双方改动同一文件，未完成自动合并预演'}
 const rows=[...map.values()].sort((a,b)=>({conflict:0,collision:1,overlap:2,change:3}[a.kind]-{conflict:0,collision:1,overlap:2,change:3}[b.kind])||a.path.localeCompare(b.path))
 if(rows.length>MAX_FILES)throw new GuobaError('待预览文件过多，请减少更新范围')
 const conflictCount=rows.filter(r=>r.kind==='conflict').length,collisionCount=rows.filter(r=>r.kind==='collision').length
 let disposition='update',reason=''
 if(snapshot.unmerged||snapshot.operations.length){disposition='skip';reason='仓库已有未解决冲突或正在合并/变基，请先手动处理'}
 else if(!snapshot.behind){disposition='skip';reason='已是最新，不修改工作区'}
 else if(mode==='safe'&&snapshot.dirty){disposition='skip';reason='安全模式保留本地改动，跳过此插件'}
 else if(mode!=='force'&&snapshot.ahead){disposition='skip';reason='本地有未推送提交，不能快进，跳过此插件'}
 else if(mode!=='force'&&collisionCount){disposition='skip';reason='上游路径被本地未跟踪/忽略文件占用，跳过避免覆盖'}
 else if(mode==='stash'&&(conflictCount||simulationError)){disposition='skip';reason=simulationError||'本地改动与上游无法自动合并，跳过避免把冲突标记写进插件'}
 const counts={total:rows.length,local:snapshot.localRows.length,remote:snapshot.incomingRows.length,conflicts:conflictCount,collisions:collisionCount,overlap:rows.filter(r=>r.kind==='overlap').length}
 // 再检查一次，在采集期间发生变化也不给出看似可靠的确认令牌。
 const after=await snapshotUpdateRepo(dir,{checkCanceled,onSpawn})
 if(after.signature!==snapshot.signature)throw new GuobaError('预览期间插件文件或引用发生变化，请重新预览')
 return {signature:snapshot.signature,before:snapshot.before,target:snapshot.target,branch:snapshot.branch,upstream:snapshot.upstream,remote:snapshot.remote,ahead:snapshot.ahead,behind:snapshot.behind,disposition,reason,simulationError,simulated:simulated.simulated,counts,files:rows}
}
export async function previewUpdateDiff(dir,expected,file){
 safeRel(file)
 if(!expected.files.some(r=>r.path===file))throw new GuobaError('此文件不在本次预览里')
 const state=await snapshotUpdateRepo(dir)
 if(state.signature!==expected.signature)throw new GuobaError('插件文件或上游引用已变化，请重新预览')
 const read=async args=>{
  const r=await runGit(args,gitOptions(dir,{maxOutput:128*1024,timeout:20000}))
  if(r.truncated)return {text:'差异内容过大，仅列出路径；请在服务器使用git diff查看。',truncated:true}
  if(!r.ok)throw new GuobaError('无法读取此文件差异，请重新预览')
  return {text:r.stdout||'这一侧没有已跟踪的文本差异（可能是目录、未跟踪文件或重命名）。',truncated:false}
 }
 const local=await read(['diff','--no-ext-diff','--no-textconv','--no-renames',expected.before,'--',file])
 const remote=await read(['diff','--no-ext-diff','--no-textconv','--no-renames',expected.before,expected.target,'--',file])
 const comparison=await compareUpdateFiles(dir,expected.target,file,fileState(dir,file))
 const after=await snapshotUpdateRepo(dir)
 if(after.signature!==expected.signature)throw new GuobaError('读取差异期间文件发生变化，请重新预览')
 return {path:file,local,remote,comparison}
}
