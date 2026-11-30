import path from 'node:path'
import {Service,GuobaError} from '#guoba.framework'
import {_paths} from '#guoba.platform'
import {TransferTracker,transferOwner} from '../../utils/transferTracker.js'
const KEY=Symbol.for('guoba.transfer.tracker')
export default class TransferService extends Service {
  tracker=process[KEY]??=(new TransferTracker(path.join(_paths.root,'data/guoba/transfers.json')))
  owner(req){return transferOwner(req.guobaToken)}
  create(req,data){try{return this.tracker.create(this.owner(req),data)}catch(e){throw new GuobaError(e.message)}}
  clear(req){return this.tracker.clear(this.owner(req))}
  cancel(req,id){return this.tracker.cancel(this.owner(req),id)}
  list(req){return this.tracker.list(this.owner(req))}
  attach(req,res,kind,target,total){
    req.setTimeout?.(0);res.setTimeout?.(0)
    try{return this.tracker.attach(this.owner(req),req.query?.transferId,kind,String(target??''),res,total)}catch(e){throw new GuobaError(e.message)}
  }
}
