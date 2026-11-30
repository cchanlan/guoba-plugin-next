import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import {spawn} from 'node:child_process'
import {Service,autowired,GuobaError} from '#guoba.framework'
import {cfg,_paths} from '#guoba.platform'
import {validateInstallLinks,prepareBatchDeps,installRootDeps} from '../../utils/pluginInstallFlow.js'

const KEY=Symbol.for('guoba.plugin-install.state')
const state=process[KEY]??= {task:null,logs:[],children:new Set(),cancel:false}
export default class PluginInstallService extends Service {
  githubProxyService=autowired('githubProxyService')
  root=_paths.root
  file=path.join(_paths.root,'data/guoba/plugin-install-task.json')
  constructor(app){super(app);if(!state.task){try{const s=JSON.parse(fs.readFileSync(this.file,'utf8'));state.task=s.task;state.logs=s.logs||[];if(state.task&&!state.task.done){state.task.done=true;state.task.phase='interrupted';state.task.error='Bot 已重启，上次安装已中断，请检查已落地插件后重试'}}catch{}}}
  save(){fs.mkdirSync(path.dirname(this.file),{recursive:true});const tmp=this.file+'.tmp';fs.writeFileSync(tmp,JSON.stringify({task:state.task,logs:state.logs}),{mode:0o600});fs.renameSync(tmp,this.file)}
  log(text,level='info'){state.logs.push({seq:Date.now(),text:String(text).slice(0,1500),level});if(state.logs.length>1500)state.logs.shift();logger.info(`[Guoba][安装] ${text}`);this.save()}
  status(){return {task:state.task,logs:state.logs}}
  check(){if(state.cancel)throw new GuobaError('已取消安装')}
  start({links,autoNpmInstall=true,autoRestart=false}={}){
    if(state.task&&!state.task.done)throw new GuobaError('已有插件安装任务在执行')
    let items;try{items=validateInstallLinks(links,cfg.get('base.gitInstallWhitelist')||['github.com','gitee.com'])}catch(e){throw new GuobaError(e.message)}
    state.cancel=false;state.logs=[];state.task={id:crypto.randomUUID(),phase:'cloning',done:false,error:'',total:items.length,current:0,startAt:Date.now(),endAt:0,result:{installed:[],skipped:[],failed:[],pluginDeps:[],deps:null,restarted:false}}
    this.save();this.run(items,{autoNpmInstall:!!autoNpmInstall,autoRestart:!!autoRestart}).catch(e=>{state.task.error=e.message;state.task.phase=state.cancel?'canceled':'error';state.task.done=true;state.task.endAt=Date.now();this.log(e.message,'error')})
    return this.status()
  }
  async run(items,{autoNpmInstall,autoRestart}){
    const t=state.task,r=t.result,base=path.join(this.root,'data/guoba/install-staging',t.id)
    fs.mkdirSync(base,{recursive:true})
    try{
      const proxy=await this.githubProxyService.choose(items.map(i=>i.url),{log:s=>this.log(s),onSpawn:p=>state.children.add(p),onFinish:p=>state.children.delete(p)})
      for(const item of items){
        this.check();const dest=path.join(this.root,'plugins',item.name),tmp=path.join(base,item.name)
        if(fs.existsSync(dest)){r.skipped.push({name:item.name,reason:'已安装，未覆盖现有目录'});t.current++;this.log(`${item.name}：已安装，跳过`);continue}
        this.log(`${item.name}：正在下载插件`)
        const res=await this.spawnLogged('git',['clone','--depth','1','--single-branch',this.githubProxyService.apply(item.url,proxy),tmp],{cwd:this.root})
        this.check()
        if(res.code!==0){r.failed.push({name:item.name,reason:'仓库下载失败，请检查网络、反代或仓库权限'});this.log(`${item.name}：下载失败`,'warn')}
        else if(fs.existsSync(dest)){r.failed.push({name:item.name,reason:'安装期间目录已出现，未覆盖'});this.log(`${item.name}：目录已存在，未覆盖`,'warn')}
        else{fs.renameSync(tmp,dest);r.installed.push(item.name);this.log(`${item.name}：插件文件已安装，依赖留到最后`)}
        t.current++;this.save()
      }
      if(autoNpmInstall&&r.installed.length){
        t.phase='installing';this.log('所有插件下载结束，开始统一安装依赖')
        const io={spawnLogged:(...args)=>this.spawnLogged(...args),log:(...args)=>this.log(...args),checkCanceled:()=>this.check()}
        r.pluginDeps=await prepareBatchDeps(this.root,r.installed,io);this.check()
        r.deps=await installRootDeps(this.root,io);this.check()
      }
      t.done=true;t.phase='done';t.endAt=Date.now()
      const depsOk=autoNpmInstall&&r.deps?.ok&&r.pluginDeps.every(i=>i.ok)
      if(autoRestart&&r.installed.length&&depsOk&&!r.failed.length){r.restarted=true;this.log('安装完成，即将统一重启 Bot');const {doRestart}=await import('../../../utils/botActions.js');setTimeout(()=>doRestart(),1200)}
      else {if(autoRestart&&!depsOk)this.log('未安装依赖或依赖未就绪，已跳过自动重启','warn');this.log(`安装结束：成功 ${r.installed.length}，跳过 ${r.skipped.length}，失败 ${r.failed.length}`)}
      this.save()
    }finally{fs.rmSync(base,{recursive:true,force:true})}
  }
  spawnLogged(cmd,args,opts={}){
    this.check()
    return new Promise(resolve=>{
      const child=spawn(cmd,args,{...opts,windowsHide:true,detached:process.platform!=='win32',env:{...process.env,GIT_TERMINAL_PROMPT:'0',GIT_ASKPASS:'echo'}})
      state.children.add(child);let tail='';let settled=false
      const done=code=>{if(settled)return;settled=true;state.children.delete(child);resolve({code,tail})}
      const feed=b=>{tail=(tail+String(b)).slice(-3000);for(const line of String(b).split(/\r?\n/))if(line.trim())this.log(line.trim().replace(/https?:\/\/[^\s@]+@/g,'https://[已隐藏]@'),'cmd')}
      child.stdout?.on('data',feed);child.stderr?.on('data',feed);child.on('error',e=>{logger.error(e);done(-1)});child.on('close',done);child.on('exit',code=>{if(state.cancel)done(code??-1)})
    })
  }
  cancel(){
    if(!state.task||state.task.done)return false;state.cancel=true
    for(const p of state.children){if(!p.pid)continue;if(process.platform==='win32'){spawn('taskkill',['/pid',String(p.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'}).on('error',()=>p.kill())}else{try{process.kill(-p.pid,'SIGTERM')}catch{p.kill('SIGTERM')}const pid=p.pid;setTimeout(()=>{try{process.kill(-pid,'SIGKILL')}catch{}},2000).unref?.()}}
    return true
  }
}
