import {get,post,request,upload,type UploadOptions} from './request'
export interface UploadSession {id:string;kind:'file'|'backup';path:string;name:string;size:number;sha256:string;chunkSize:number;chunks:Record<string,string>;state:string;updatedAt:number;saved:string|null}
export const uploadSessions=()=>get<UploadSession[]>('/file/uploads/list')
export const createUpload=(body:{kind:'file'|'backup';path:string;name:string;size:number;sha256:string})=>post<UploadSession>('/file/uploads/create',body)
export const sendChunk=(data:FormData,options:UploadOptions)=>upload<UploadSession>('/file/uploads/chunk',data,options)
export const completeUpload=(id:string,signal?:AbortSignal)=>request<UploadSession>({url:'/file/uploads/complete',method:'post',data:{id},timeout:0,signal})
export const discardUpload=(id:string)=>post<boolean>('/file/uploads/discard',{id})
export interface RecycleItem {id:string;path:string;bytes:number;isDir:boolean;createdAt:number;state:string}
export interface RecycleState {items:RecycleItem[];used:number;maxBytes:number;enabled:boolean;autoPurgeEnabled:boolean;retentionDays:number;damaged:number}
export interface RecyclePurgeFailure {id:string;path:string;message:string}
export interface RecyclePurgeAllResult {ok:boolean;purged:number;failed:RecyclePurgeFailure[];remaining:number;damaged:number}
export const recycleList=()=>get<RecycleState>('/file/recycle')
export const recycleRestore=(id:string)=>post('/file/recycle/restore',{id})
export const recyclePurge=(id:string)=>post('/file/recycle/purge',{id})
export const recyclePurgeAll=()=>post<RecyclePurgeAllResult>('/file/recycle/purge-all')
export interface RestoreOptions {file:string;keys:string[];plugins:string[];cloneRemotes:Record<string,string>;autoNpmInstall:boolean;autoRestart:boolean}
export interface RestorePreview {token:string;expiresAt:number;rows:Array<{path:string;size:number;action:string;reason:string}>;total:number;counts:Record<string,number>;required:number;free:number|null;canRestore:boolean;spaceEnough:boolean;offset:number;limit:number}
export const restorePreview=(body:RestoreOptions)=>request<RestorePreview>({url:'/backup/preview',method:'post',data:body,timeout:0})
export const restorePreviewPage=(token:string,offset:number)=>request<RestorePreview>({url:'/backup/preview-page',method:'get',params:{token,offset},timeout:0})
