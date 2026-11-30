import {computed,ref,onMounted,onBeforeUnmount} from 'vue'
import {apiCreateTransfer,apiTransferList,apiCancelTransfer,apiClearTransfers,type TransferItem} from '@/api'
import {type UploadOptions} from '@/api/request'

const uploads=ref<TransferItem[]>([]),downloads=ref<TransferItem[]>([])
const controllers=new Map<string,AbortController>()
const excluded=new Map<string,number>()
const samples=new Map<string,{at:number;loaded:number}>()
let STORAGE=''
function ensureSession(){
 let hash=2166136261
 for(const c of localStorage.getItem('guoba:token')||'')hash=Math.imul(hash^c.charCodeAt(0),16777619)>>>0
 const key='guoba:upload-transfers:'+hash.toString(16)
 if(key===STORAGE)return
 for(const c of controllers.values())c.abort()
 controllers.clear();samples.clear();excluded.clear();STORAGE=key;uploads.value=[];downloads.value=[]
 try{
  const ended:TransferItem[]=JSON.parse(localStorage.getItem(STORAGE)||'[]').filter((t:TransferItem)=>!['pending','running'].includes(t.status))
  const active:TransferItem[]=JSON.parse(sessionStorage.getItem(STORAGE+':active')||'[]')
  for(const t of active){t.status='interrupted';t.error='本标签页已刷新，上次上传已中断，请重试'}
  uploads.value=[...ended,...active].slice(-20)
 }catch{}
}
let refs=0,timer:ReturnType<typeof setTimeout>|undefined,storageAt=0
function persist(force=false){
 if(!force&&Date.now()-storageAt<500)return;storageAt=Date.now()
 try{
  const active=uploads.value.filter(t=>['pending','running'].includes(t.status))
  sessionStorage.setItem(STORAGE+':active',JSON.stringify(active))
  const existing:TransferItem[]=JSON.parse(localStorage.getItem(STORAGE)||'[]').filter((t:TransferItem)=>!['pending','running'].includes(t.status))
  const records=new Map(existing.map(t=>[t.id,t]));for(const t of uploads.value)if(!['pending','running'].includes(t.status))records.set(t.id,t)
  localStorage.setItem(STORAGE,JSON.stringify([...records.values()].sort((a,b)=>a.startAt-b.startAt).slice(-20)))
 }catch{}
}
async function refresh(){ensureSession();const key=STORAGE;try{const list=await apiTransferList();if(key===STORAGE)downloads.value=list}catch{}finally{if(refs)timer=setTimeout(refresh,1200)}}
function startUpload(label:string,total:number){
 ensureSession()
 const now=Date.now(),id=globalThis.crypto?.randomUUID?.()??`upload-${now}-${Math.random().toString(36).slice(2)}`
 const t:TransferItem={id,label,kind:'upload',status:'running',loaded:0,total,speed:0,startAt:now,updatedAt:now,endAt:0,error:''}
 uploads.value.push(t);uploads.value=uploads.value.slice(-20);controllers.set(id,new AbortController());samples.set(id,{at:now,loaded:0});persist(true)
 return id
}
function progress(id:string,loaded:number,total?:number){
 const t=uploads.value.find(i=>i.id===id);if(!t||t.status!=='running')return
 const now=Date.now(),previous=samples.get(id)??{at:t.startAt,loaded:0}
 t.loaded=Math.max(t.loaded,loaded);if(total!=null&&Number.isFinite(total))t.total=total;t.updatedAt=now
 if(now-previous.at>=250){t.speed=Math.round((t.loaded-previous.loaded)*1000/(now-previous.at));samples.set(id,{at:now,loaded:t.loaded})}
 persist()
}
function resume(id:string,loaded:number){
 const t=uploads.value.find(i=>i.id===id);if(!t)return
 excluded.set(id,(excluded.get(id)||0)+Math.max(0,loaded-t.loaded));t.loaded=Math.max(t.loaded,loaded);t.speed=0;samples.set(id,{at:Date.now(),loaded:t.loaded});persist(true)
}
function label(id:string,text:string){const t=uploads.value.find(i=>i.id===id);if(t){t.label=text;persist()}}
function options(id:string,base=0,totalRaw?:number,batchRaw?:number):UploadOptions {
 return {signal:controllers.get(id)?.signal,onProgress:(loaded,total)=>{
  if(totalRaw!=null&&batchRaw!=null)progress(id,base+(total?Math.min(1,loaded/total)*batchRaw:Math.min(loaded,batchRaw)),totalRaw)
  else progress(id,loaded,total)
 }}
}
function finish(id:string,error?:unknown){const t=uploads.value.find(i=>i.id===id);if(!t)return;t.endAt=Date.now();t.updatedAt=t.endAt
 t.status=controllers.get(id)?.signal.aborted?'canceled':error?'error':'done';t.error=t.status==='canceled'?'已暂停上传，重选原文件继续；分片保留，可在上传断点清理':error?String((error as any)?.message??'上传失败'):''
 if(!error&&t.total!=null)t.loaded=t.total;t.speed=Math.round(Math.max(0,t.loaded-(excluded.get(id)||0))*1000/Math.max(1,t.endAt-t.startAt));controllers.delete(id);samples.delete(id);excluded.delete(id);persist(true)
}
async function download(kind:'file'|'dir'|'backup',target:string,label:string,url:string){
 const t=await apiCreateTransfer({kind,target,label});downloads.value.unshift(t)
 const a=document.createElement('a');a.href=url+(url.includes('?')?'&':'?')+'transferId='+encodeURIComponent(t.id);a.rel='noopener';document.body.append(a);a.click();a.remove()
}
async function cancel(t:TransferItem){if(t.kind==='upload'){controllers.get(t.id)?.abort()}else{await apiCancelTransfer(t.id);downloads.value=await apiTransferList()}}
async function clear(){uploads.value=uploads.value.filter(t=>['pending','running'].includes(t.status));try{localStorage.setItem(STORAGE,'[]')}catch{}persist(true);await apiClearTransfers();downloads.value=await apiTransferList()}
export function useTransfers(){
 ensureSession()
 onMounted(()=>{if(refs++===0)void refresh()})
 onBeforeUnmount(()=>{refs=Math.max(0,refs-1);if(!refs&&timer)clearTimeout(timer)})
 return {items:computed(()=>[...uploads.value,...downloads.value].sort((a,b)=>Number(!['pending','running'].includes(a.status))-Number(!['pending','running'].includes(b.status))||b.startAt-a.startAt).slice(0,12)),startUpload,options,progress,resume,label,finish,download,cancel,clear}
}
