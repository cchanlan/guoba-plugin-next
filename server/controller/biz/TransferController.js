import {autowired,Result} from '#guoba.framework'
import {ApiController} from '#guoba.platform'
export default class TransferController extends ApiController {
  transferService=autowired('transferService')
  constructor(app){super('/transfer',app)}
  registerRouters(){this.post('/create',this.create);this.get('/list',this.list);this.post('/cancel',this.cancel);this.post('/clear',this.clear)}
  async create(req){return Result.ok(this.transferService.create(req,req.body??{}))}
  async clear(req){return Result.ok(this.transferService.clear(req))}
  async cancel(req){return Result.ok(this.transferService.cancel(req,req.body?.id))}
  async list(req){return Result.ok(this.transferService.list(req))}
}
