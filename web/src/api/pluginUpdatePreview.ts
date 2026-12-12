import {request} from './request'
export interface PluginUpdateOptions {names:string[];mode:'safe'|'stash'|'force';npmInstall:boolean;restart:boolean}
export interface PluginUpdatePreviewFile {path:string;local:string;remote:string;kind:'change'|'overlap'|'conflict'|'collision';reason:string}
export interface PluginUpdatePreviewItem {name:string;signature:string;before:string;target:string;branch:string;upstream:string;remote:string;ahead:number;behind:number;disposition:'update'|'skip';reason:string;simulationError:string;simulated:boolean;counts:{total:number;local:number;remote:number;conflicts:number;collisions:number;overlap:number};files:PluginUpdatePreviewFile[]}
export interface PluginUpdatePreview {token:string;expiresAt:number;options:PluginUpdateOptions;items:PluginUpdatePreviewItem[];counts:{plugins:number;update:number;skip:number;conflicts:number;collisions:number}}
export interface PluginFileSide {kind:string;text:string;message:string}
export interface PluginFileLine {number:number;text:string;kind:string}
export interface PluginFileRow {left?:PluginFileLine|null;right?:PluginFileLine|null;hunk?:string;note?:string}
export interface PluginFileComparison {local:PluginFileSide;remote:PluginFileSide;rows:PluginFileRow[];identical:boolean;message:string}
export interface PluginUpdateDiff {path:string;comparison:PluginFileComparison;local:{text:string;truncated:boolean};remote:{text:string;truncated:boolean}}
export const apiPluginUpdatePreview=(data:PluginUpdateOptions,signal?:AbortSignal)=>request<PluginUpdatePreview>({url:'/plugin/update/preview',method:'post',data,timeout:0,signal})
export const apiPluginUpdatePreviewDiff=(token:string,name:string,path:string,signal?:AbortSignal)=>request<PluginUpdateDiff>({url:'/plugin/update/preview-diff',method:'post',data:{token,name,path},timeout:0,signal})
