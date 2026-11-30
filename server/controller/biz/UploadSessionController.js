import multer from 'multer'
import {ApiController} from '#guoba.platform'
import {autowired,Result,GuobaError} from '#guoba.framework'
import {transferOwner} from '../../utils/transferTracker.js'
import {allowLongTransfer} from '../../utils/transferTimeout.js'
import {CHUNK_SIZE} from '../../utils/resumableUploads.js'
export class UploadSessionController extends ApiController {
  uploadSessionService=autowired('uploadSessionService')
  constructor(app){super('/file/uploads',app)}
  registerRouters(){
    this.get('/list',this.list);this.get('/status',this.status);this.post('/create',this.create)
    this.post('/chunk',this.chunk);this.post('/complete',this.complete);this.post('/discard',this.discard)
  }
  args(req){return {store:this.uploadSessionService.store,owner:transferOwner(req.guobaToken),authorize:this.uploadSessionService.authorize(req.gateVerified)}}
  async list(req){const {store,owner}=this.args(req);return Result.ok(store.list(owner))}
  async status(req){const {store,owner}=this.args(req);return Result.ok(store.status(req.query?.id,owner))}
  async create(req){const {store,owner,authorize}=this.args(req);return Result.ok(store.create(req.body||{},owner,authorize))}
  async chunk(req,res){
    allowLongTransfer(req,res)
    if(!req.is('multipart/form-data'))throw new GuobaError('分片格式不正确')
    const parse=multer({storage:multer.memoryStorage(),limits:{fileSize:CHUNK_SIZE+1,files:1,fields:3,fieldSize:256,parts:8}}).single('chunk')
    try{await new Promise((resolve,reject)=>parse(req,res,e=>e?reject(e):resolve()))}
    catch(e){if(e instanceof multer.MulterError)throw new GuobaError(e.code==='LIMIT_FILE_SIZE'?'分片过大，请重新选择原文件重试':'分片数据格式不正确，请重新选择原文件重试');throw e}
    const {store,owner,authorize}=this.args(req),{id,index,sha256}=req.body||{}
    return Result.ok(store.chunk(id,owner,Number(index),req.file?.buffer,sha256,authorize))
  }
  async complete(req,res){
    allowLongTransfer(req,res);const {store,owner,authorize}=this.args(req)
    let disconnected=false
    const onClose=()=>{if(!res.writableEnded)disconnected=true}
    res.on('close',onClose)
    try{return Result.ok(await store.complete(req.body?.id,owner,authorize,()=>{if(disconnected)throw new GuobaError('合并已暂停，重选原文件继续')}))}
    finally{res.off('close',onClose)}
  }
  async discard(req){const {store,owner,authorize}=this.args(req);return Result.ok(store.discard(req.body?.id,owner,authorize))}
}
