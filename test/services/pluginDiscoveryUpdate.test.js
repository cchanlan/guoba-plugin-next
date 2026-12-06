import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
const srcUrl=new URL('../../server/service/both/PluginUpdateService.js',import.meta.url)
const framework='data:text/javascript,'+encodeURIComponent('export class Service{constructor(app){}};export class GuobaError extends Error{}')
const platform='data:text/javascript,'+encodeURIComponent("export const _paths={root:''}")
let source=fs.readFileSync(srcUrl,'utf8').replace("'#guoba.framework'",JSON.stringify(framework)).replace("'#guoba.platform'",JSON.stringify(platform))
source=source.replace(/from '(\.\.\/[^']+)'/g,(_,p)=>`from ${JSON.stringify(new URL(p,srcUrl).href)}`)
const {PluginUpdateService}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))
globalThis.logger={warn(){},error(){},mark(){}}
const git=(cwd,...args)=>execFileSync('git',args,{cwd,encoding:'utf8',windowsHide:true}).trim()
function setup(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'guoba-update-preview-service-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));fs.mkdirSync(path.join(root,'plugins'));return {root,service:new PluginUpdateService({},root)}}
function plugin(ctx,name,conflict=false){
 const remote=path.join(ctx.root,name+'.git'),work=path.join(ctx.root,name+'-up'),local=path.join(ctx.root,'plugins',name)
 git(ctx.root,'init','-q','--bare','-b','main',remote);fs.mkdirSync(work);git(work,'init','-q','-b','main');git(work,'config','user.name','fixture');git(work,'config','user.email','fixture@example.com');fs.writeFileSync(path.join(work,'main.txt'),'base\n');git(work,'add','.');git(work,'commit','-qm','base');git(work,'remote','add','origin',remote);git(work,'push','-q','-u','origin','main');git(ctx.root,'clone','-q',remote,local);git(local,'config','user.name','fixture');git(local,'config','user.email','fixture@example.com')
 fs.writeFileSync(path.join(work,'main.txt'),'remote\n');git(work,'commit','-qam','remote');git(work,'push','-q')
 if(conflict)fs.writeFileSync(path.join(local,'main.txt'),'local\n')
 return {local,work,remote}
}
async function wait(service){for(let i=0;i<200;i++){const state=service.taskStatus();if(state.task?.done)return state.task;await new Promise(r=>setTimeout(r,20))}throw Error('task timeout')}

test('内置目录的独立仓库：列出、检查更新、预览并完成更新', async t => {
 const ctx=setup(t), repo=plugin(ctx,'genshin')
 const before=(await ctx.service.list()).find(item=>item.name==='genshin')
 assert.ok(before?.isRepo); assert.equal(before.updatable,true)
 ctx.service.check(['genshin']); const checked=await wait(ctx.service)
 assert.equal(checked.result.items.length,1)
 assert.equal(checked.result.items[0].checked,true)
 assert.equal(checked.result.items[0].behind,1)
 const preview=await ctx.service.previewUpdate({names:['genshin'],npmInstall:false,restart:false},'owner')
 assert.equal(preview.counts.update,1)
 await ctx.service.updateFromPreview(preview.token,'owner'); const updated=await wait(ctx.service)
 assert.equal(updated.result.items[0].status,'updated')
 assert.equal(fs.readFileSync(path.join(repo.local,'main.txt'),'utf8'),'remote\n')
})
test('内置目录：没有仓库时隐藏，.git 指针工作树正常列出', async t => {
 const ctx=setup(t), repo=plugin(ctx,'normal')
 for(const name of ['example','genshin','other','adapter','bin']) {
  const dir=path.join(ctx.root,'plugins',name);fs.mkdirSync(dir)
  fs.writeFileSync(path.join(dir,'index.js'),'export const apps = {}\n')
 }
 const worktree=path.join(ctx.root,'plugins','system')
 git(repo.local,'worktree','add','-q','-b','system-worktree',worktree)
 assert.equal(fs.statSync(path.join(worktree,'.git')).isFile(),true)
 const list=await ctx.service.list()
 assert.deepEqual(list.map(item=>item.name),['normal','system'])
 assert.equal(list.find(item=>item.name==='system').isRepo,true)
})
