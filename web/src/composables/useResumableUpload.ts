import {useTransfers} from './useTransfers'
import {createUpload,sendChunk,completeUpload} from '@/api/safeTools'
import {Sha256,sha256} from '@/utils/sha256'
const CHUNK=2*1024*1024
export function useResumableUpload(){
  const transfers=useTransfers()
  return async function uploadFiles(files:File[],kind:'file'|'backup',target:string,onCount?:(n:number)=>void,folder=false){
    // 先整批做基本校验；每个完成的文件独立保留，后项失败不伪装成整批回滚。
    if(files.some(f=>f.size>(kind==='backup'?2*1024**3:500*1024**2)))throw new Error(kind==='backup'?'单个备份包不能超过 2 GiB':'单个文件不能超过 500 MiB')
    if(kind==='backup'&&files.some(f=>!/\.zip$/i.test(f.name)))throw new Error('只支持 .zip 备份包')
    if(kind==='backup'&&(files.length>20 || files.reduce((n,f)=>n+f.size,0)>4*1024**3))throw new Error('一次最多20个备份包、合计4 GiB，请分批上传')
    if(!folder&&kind==='file'&&files.length>200)throw new Error('单批最多200个文件，请分批上传')
    const total=files.reduce((n,f)=>n+f.size,0),id=transfers.startUpload(files.length===1?files[0].name:`${files.length} 个文件（断点续传）`,total)
    const signal=transfers.options(id).signal
    let base=0,done=0
    const saved:string[]=[]
    const check=()=>{if(signal?.aborted)throw new Error('已暂停，已上传分片会保留；重选同一文件继续')}
    try{
      for(const file of files){
        check();transfers.label(id,`校验 ${file.name}，完成后开始/继续上传`)
        const hash=new Sha256()
        for(let at=0;at<file.size;at+=CHUNK){check();hash.update(new Uint8Array(await file.slice(at,at+CHUNK).arrayBuffer()));await new Promise(resolve=>setTimeout(resolve,0))}
        const rel=folder?(file.webkitRelativePath||file.name).split('/').slice(0,-1).join('/'):''
        const dir=[target,rel].filter(Boolean).join('/')
        check()
        const s=await createUpload({kind,path:dir,name:file.name,size:file.size,sha256:hash.digest()})
        let current=0
        const existing=Object.keys(s.chunks).reduce((n,key)=>n+Math.min(s.chunkSize,file.size-Number(key)*s.chunkSize),0)
        transfers.resume(id,base+existing);transfers.label(id,file.name+(existing?'（继续上传）':'（上传中）'))
        if(s.state!=='done'){
          for(let index=0;index<Math.ceil(file.size/s.chunkSize);index++){
            check();const start=index*s.chunkSize,blob=file.slice(start,start+s.chunkSize),bytes=new Uint8Array(await blob.arrayBuffer()),digest=sha256(bytes)
            if(s.chunks[index]){if(s.chunks[index]!==digest)throw new Error('已保存分片与当前文件不一致，请清理断点后重传');continue}
            const fd=new FormData();fd.set('id',s.id);fd.set('index',String(index));fd.set('sha256',digest);fd.set('chunk',blob,'chunk.bin')
            await sendChunk(fd,{signal,onProgress:(n,totalBody)=>transfers.progress(id,base+existing+current+(totalBody?Math.min(n/totalBody,1)*blob.size:Math.min(n,blob.size)),total)})
            current+=blob.size;transfers.progress(id,base+existing+current,total)
          }
        }
        check();transfers.label(id,`${file.name}（合并校验中，请稍候）`)
        const result=await completeUpload(s.id,signal)
        saved.push(result.saved||file.name);base+=file.size;done++;onCount?.(done);transfers.progress(id,base,total)
      }
      transfers.finish(id);return saved
    }catch(e){
      transfers.finish(id,e)
      const reason=signal?.aborted?'已暂停':((e as Error).message||'上传中断')
      throw new Error(`${reason}。已完成 ${done}/${files.length} 个文件会保留；未完成的重选原文件可续传（在「上传断点」清理）。`)
    }
  }
}
