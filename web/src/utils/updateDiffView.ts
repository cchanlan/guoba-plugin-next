import type {PluginFileRow} from '../api/pluginUpdatePreview'

export interface DiffTextPart {text:string;changed:boolean}
export interface UnifiedDiffRow {
  kind:'context'|'removed'|'added'|'hunk'|'note'
  leftNumber?:number
  rightNumber?:number
  text:string
  parts:DiffTextPart[]
}
const plain=(text:string):DiffTextPart[]=>[{text,changed:false}]

/** 只突出同一行中实际不同的片段，按 Unicode 字符比较，避免切断表情。 */
export function inlineChange(before:string,after:string):[DiffTextPart[],DiffTextPart[]] {
  const left=Array.from(before),right=Array.from(after)
  let start=0,end=0
  while(start<Math.min(left.length,right.length)&&left[start]===right[start])start++
  while(end<Math.min(left.length,right.length)-start&&left[left.length-1-end]===right[right.length-1-end])end++
  const parts=(chars:string[]):DiffTextPart[]=>[
    {text:chars.slice(0,start).join(''),changed:false},
    {text:chars.slice(start,chars.length-end).join(''),changed:true},
    {text:end?chars.slice(chars.length-end).join(''):'',changed:false},
  ].filter(part=>part.text.length>0)
  return [parts(left),parts(right)]
}

/** 一个连续变更块先列全部删除行，再列全部新增行，上下文仅显示一次。 */
export function unifiedDiffRows(rows:PluginFileRow[]):UnifiedDiffRow[] {
  const result:UnifiedDiffRow[]=[]
  let removed:UnifiedDiffRow[]=[],added:UnifiedDiffRow[]=[]
  const flush=()=>{result.push(...removed,...added);removed=[];added=[]}
  for(const row of rows){
    if(row.hunk||row.note){flush();result.push({kind:row.hunk?'hunk':'note',text:row.hunk||row.note||'',parts:[]});continue}
    const left=row.left,right=row.right
    if(left?.kind==='removed'||right?.kind==='added'){
      const [leftParts,rightParts]=left&&right?inlineChange(left.text,right.text):[plain(left?.text||''),plain(right?.text||'')]
      if(left?.kind==='removed')removed.push({kind:'removed',leftNumber:left.number,text:left.text,parts:leftParts})
      if(right?.kind==='added')added.push({kind:'added',rightNumber:right.number,text:right.text,parts:rightParts})
      continue
    }
    flush()
    if(left||right)result.push({kind:'context',leftNumber:left?.number,rightNumber:right?.number,text:left?.text??right?.text??'',parts:plain(left?.text??right?.text??'')})
  }
  flush()
  return result
}
