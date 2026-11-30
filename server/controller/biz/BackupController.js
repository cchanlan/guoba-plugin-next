import {transferOwner} from '../../utils/transferTracker.js'
import {allowLongTransfer} from '../../utils/transferTimeout.js'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import multer from 'multer'
import {autowired, GuobaError, Result} from '#guoba.framework'
import {ApiController} from '#guoba.platform'

/**
 * 备份与还原。
 *
 * 搬家用：勾选要带走的配置 / 数据 / 插件 → 打成一个 zip → 下载；到新机器上传同一个包，
 * 勾选要还原的内容，插件按清单自动 clone 回来。
 *
 * 打包和还原都是长任务，接口只负责起任务，进度靠前端轮询 `/task`（游标增量拿日志，
 * 同终端页）。下载要能直接写进 `<a href>`，所以 token 走 query（TokenInterceptor 支持）。
 */
export class BackupController extends ApiController {

  backupService = autowired('backupService')
  transferService = autowired('transferService')

  constructor(guobaApp) {
    super('/backup', guobaApp)
  }

  registerRouters() {
    this.get('/scan', this.scan)
    this.get('/list', this.list)
    this.post('/create', this.create)
    this.get('/task', this.task)
    this.post('/cancel', this.cancel)
    this.get('/download', this.download)
    this.post('/upload', this.upload)
    this.get('/inspect', this.inspect)
    this.post('/preview', this.preview)
    this.get('/preview-page', this.previewPage)
    this.post('/restore', this.restore)
    this.post('/remove', this.remove)
    this.get('/settings', this.getSettings)
    this.post('/settings', this.saveSettings)
  }

  /** 扫描可备份的条目。force=true 跳过 60 秒缓存 */
  async scan(req) {
    const force = req.query?.force === 'true'
    return Result.ok(await this.backupService.scan(force))
  }

  /** 服务器上已有的备份包 */
  async list() {
    return Result.ok(this.backupService.list())
  }

  /** 新建备份，立刻返回任务初态 */
  async create(req) {
    const {keys, note} = req.body ?? {}
    return Result.ok(await this.backupService.create({keys, note}), '已开始备份')
  }

  /** 任务状态 + 增量日志 */
  async task(req) {
    return Result.ok(this.backupService.taskStatus(req.query?.cursor))
  }

  async cancel() {
    const ok = this.backupService.cancel()
    return Result.ok(ok, ok ? '已请求取消' : '当前没有进行中的任务')
  }

  /** 下载备份包 */
  async download(req, res) {
    const abs = this.backupService.absOf(req.query?.file)
    const transfer=this.transferService.attach(req,res,'backup',req.query?.file,fs.statSync(abs).size)
    res.download(abs,path.basename(abs),err=>{if(err){transfer.fail();if(!res.headersSent)res.status(500).end('下载失败，请重试');else res.destroy()}})
    return Result.VOID
  }

  /** 上传外部备份包，multipart，文件在 req.files（multer 已处理） */
  async upload(req,res) {
    allowLongTransfer(req,res)
    req.setTimeout?.(0);res.setTimeout?.(0)
    if(!req.is('multipart/form-data')) return Result.error('请先选择备份包')
    if(Number(req.headers['content-length'])>4*1024**3) return Result.error('单次上传总量过大，请分批上传',413)
    let stat;try{stat=await fs.promises.statfs?.(os.tmpdir())}catch{}
    if(stat&&stat.bavail*stat.bsize<2*1024**3) return Result.error('服务器临时磁盘空间不足',507)
    const tmp=await fs.promises.mkdtemp(path.join(os.tmpdir(),'guoba-backup-upload-'))
    try {
      const parse=multer({dest:tmp,limits:{fileSize:2*1024**3,files:20,fields:20,parts:40}}).array('files',20)
      await new Promise((resolve,reject)=>parse(req,res,e=>e?reject(e):resolve()))
      const saved=await this.backupService.saveUpload(req.files)
      return Result.ok(saved,`已上传 ${saved.length} 个备份包`)
    } finally {await fs.promises.rm(tmp,{recursive:true,force:true}).catch(()=>{})}
  }

  /** 还原前预览包内容：条目清单 + 插件清单（标出本地已装 / 缺失） */
  async inspect(req) {
    return Result.ok(await this.backupService.inspect(req.query?.file))
  }

  async preview(req){return Result.ok(await this.backupService.previewRestore(req.body||{},transferOwner(req.guobaToken)))}
  async previewPage(req){return Result.ok(await this.backupService.previewRestorePage(req.query?.token,transferOwner(req.guobaToken),req.query?.offset))}

  /** 还原，立刻返回任务初态 */
  async restore(req) {
    if(!req.body?.previewToken)throw new GuobaError('请刷新页面，先预览冲突再确认还原')
    const task = await this.backupService.restoreFromPreview(req.body?.previewToken,transferOwner(req.guobaToken))
    return Result.ok(task, '已开始还原')
  }

  /** 删除备份包 */
  async remove(req) {
    this.backupService.remove(req.body?.file)
    return Result.ok(true, '已删除')
  }

  async getSettings() {
    return Result.ok(this.backupService.getSettings())
  }

  async saveSettings(req) {
    return Result.ok(await this.backupService.saveSettings(req.body ?? {}), '已保存')
  }

}
