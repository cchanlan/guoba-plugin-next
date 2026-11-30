import path from 'node:path'
import {Service,autowired} from '#guoba.framework'
import {_paths,cfg} from '#guoba.platform'
import {FileBoundary} from '../../utils/fileBoundary.js'
import {ResumableUploads} from '../../utils/resumableUploads.js'
export default class UploadSessionService extends Service {
  fileService=autowired('fileService')
  constructor(app){super(app);this.store=new ResumableUploads(new FileBoundary(_paths.root),()=>cfg.get('fileManager.resumableUploads'))}
  authorize(gate){return s=>{
    if(s.kind==='backup')return this.fileService.uploadTarget('data/guoba/backups',s.name,gate,true)
    return this.fileService.uploadTarget(s.path,s.name,gate,true)
  }}
}
