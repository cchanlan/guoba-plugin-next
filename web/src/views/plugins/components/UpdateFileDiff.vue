<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {Segmented} from 'ant-design-vue'
import {unifiedDiffRows} from '@/utils/updateDiffView'
import type {PluginFileComparison,PluginFileRow} from '@/api/pluginUpdatePreview'
const props=defineProps<{comparison:PluginFileComparison}>()
const layoutKey='guoba:update-diff-layout'
const layout=ref<'split'|'unified'>('split')
try{if(localStorage.getItem(layoutKey)==='unified')layout.value='unified'}catch{}
watch(layout,value=>{try{localStorage.setItem(layoutKey,value)}catch{}})
const layoutOptions=[{label:'左右对照',value:'split'},{label:'统一视图',value:'unified'}]
const rows=computed<PluginFileRow[]>(()=>{
 if(props.comparison.rows.length)return props.comparison.rows
 if(props.comparison.identical&&props.comparison.local.kind==='text'){
  const text=props.comparison.local.text
  if(!text)return []
  const lines=text.split('\n');if(lines.at(-1)==='')lines.pop()
  return lines.slice(0,400).map((text,index)=>({left:{number:index+1,text,kind:'context'},right:{number:index+1,text,kind:'context'}}))
 }
 return []
})
const unifiedRows=computed(()=>unifiedDiffRows(rows.value))
function status(side:PluginFileComparison['local']){return side.message||(side.kind==='text'&&!side.text?'空文件':'')}
const additions=computed(()=>props.comparison.rows.filter(r=>r.right?.kind==='added').length)
const removals=computed(()=>props.comparison.rows.filter(r=>r.left?.kind==='removed').length)
const sameTruncated=computed(()=>props.comparison.identical&&props.comparison.local.text.split('\n').length>401)
</script>
<template>
 <div class="g-file-compare" :data-layout="layout">
  <div class="g-file-compare-toolbar"><Segmented v-model:value="layout" :options="layoutOptions" aria-label="差异展示方式" /></div>
  <div class="g-file-compare-summary"><span>对照当前文件与上游版本，显示变更及附近内容</span><span class="g-file-compare-count"><b class="is-added">+{{additions}}</b><b class="is-removed">−{{removals}}</b></span></div>
  <p class="g-file-compare-note">{{layout==='unified'?'红色为本地删除行，绿色为上游新增行；深色块标出行内改动。':'右侧为上游原版；暂存模式会另行合并本地改动。'}}</p>
  <div v-if="layout==='split'" class="g-file-compare-head"><strong>本地文件</strong><strong>上游文件</strong></div>
  <div v-else class="g-file-unified-head"><span>本地</span><span>上游</span><strong>文件内容</strong></div>
  <div v-if="status(comparison.local)||status(comparison.remote)" class="g-file-compare-status"><span>{{status(comparison.local)?'本地：'+status(comparison.local):''}}</span><span>{{status(comparison.remote)?'上游：'+status(comparison.remote):''}}</span></div>
  <p v-if="comparison.message" class="g-file-compare-message">{{comparison.message}}</p>
  <div v-if="layout==='split'&&rows.length" class="g-file-compare-body">
   <template v-for="(row,index) in rows" :key="index">
    <div v-if="row.hunk" class="g-file-compare-hunk">{{row.hunk}}</div>
    <div v-else-if="row.note" class="g-file-compare-note-row">{{row.note}}</div>
    <div v-else class="g-file-compare-row">
     <div v-for="side in ['left','right'] as const" :key="side" class="g-file-compare-cell" :class="row[side]?'is-'+row[side]!.kind:'is-blank'"><span class="g-file-compare-number">{{row[side]?.number}}</span><span class="g-file-compare-sign">{{row[side]?.kind==='added'?'+':row[side]?.kind==='removed'?'−':''}}</span><pre>{{row[side]?.text??''}}</pre></div>
    </div>
   </template>
  </div>
  <div v-else-if="unifiedRows.length" class="g-file-compare-body g-file-unified-body">
   <template v-for="(row,index) in unifiedRows" :key="index">
    <div v-if="row.kind==='hunk'" class="g-file-compare-hunk">{{row.text}}</div>
    <div v-else-if="row.kind==='note'" class="g-file-compare-note-row">{{row.text}}</div>
    <div v-else class="g-file-unified-row" :class="'is-'+row.kind">
     <span class="g-file-unified-number">{{row.leftNumber}}</span><span class="g-file-unified-number">{{row.rightNumber}}</span><span class="g-file-compare-sign">{{row.kind==='added'?'+':row.kind==='removed'?'−':''}}</span><pre><span v-for="(part,partIndex) in row.parts" :key="partIndex" :class="{'is-inline-change':part.changed}">{{part.text}}</span></pre>
    </div>
   </template>
  </div>
  <p v-if="sameTruncated" class="g-file-compare-message">内容相同，仅展示前 400 行。</p>
 </div>
</template>
<style scoped>
.g-file-compare-summary{display:flex;justify-content:space-between;gap:12px;color:var(--g-text-sub);font-size:12px;line-height:1.6}.g-file-compare-count{display:flex;gap:10px;white-space:nowrap}.g-file-compare-count .is-added{color:#16804a}.g-file-compare-count .is-removed{color:#cc4050}.g-file-compare-note{margin:3px 0 12px;color:var(--g-text-sub);font-size:12px}.g-file-compare-head,.g-file-compare-status,.g-file-compare-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.g-file-compare-head{padding:10px 0;border-bottom:1px solid var(--g-border);font-size:13px}.g-file-compare-head strong{padding:0 12px}.g-file-compare-status span{padding:10px 12px;color:var(--g-text-sub);font-size:12px;overflow-wrap:anywhere}.g-file-compare-message{margin:10px 12px;font-size:12px;color:var(--g-text-sub)}.g-file-compare-body{max-height:65vh;overflow:auto;padding-bottom:4px}.g-file-compare-hunk{padding:7px 12px;margin-top:6px;background:var(--g-bg-soft);color:var(--g-text-sub);font:11px/1.6 monospace;overflow-wrap:anywhere}.g-file-compare-cell{display:flex;min-width:0;align-items:flex-start;padding:1px 8px 1px 0;font:12px/1.65 monospace}.g-file-compare-cell:nth-child(2){border-left:1px solid var(--g-border)}.g-file-compare-number{width:38px;flex:0 0 38px;text-align:right;padding-right:7px;opacity:.55;user-select:none}.g-file-compare-sign{width:14px;flex:0 0 14px;user-select:none}.g-file-compare-cell pre{white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;margin:0;font:inherit;color:inherit;min-width:0;tab-size:2}.g-file-compare-cell.is-added{background:rgba(36,160,90,.11)}.g-file-compare-cell.is-removed{background:rgba(220,60,80,.11)}.g-file-compare-cell.is-added .g-file-compare-sign{color:#16804a}.g-file-compare-cell.is-removed .g-file-compare-sign{color:#cc4050}.g-file-compare-note-row{padding:4px 12px;font-size:11px;color:var(--g-text-sub)}
@media(max-width:600px){.g-file-compare-cell{font-size:11px;padding-right:4px}.g-file-compare-number{width:26px;flex-basis:26px;padding-right:4px}.g-file-compare-sign{width:10px;flex-basis:10px}.g-file-compare-summary{align-items:flex-start}.g-file-compare-body{max-height:64vh}}
.g-file-compare-toolbar{display:flex;justify-content:flex-end;margin-bottom:12px}.g-file-unified-head{display:flex;align-items:center;padding:10px 0;border-bottom:1px solid var(--g-border);font-size:12px}.g-file-unified-head>span{width:44px;flex:0 0 44px;text-align:center;color:var(--g-text-sub)}.g-file-unified-head strong{padding-left:18px}.g-file-unified-row{display:flex;align-items:flex-start;min-width:0;font:12px/1.75 monospace;padding:2px 10px 2px 0;min-height:25px}.g-file-unified-number{width:44px;flex:0 0 44px;text-align:right;padding-right:10px;box-sizing:border-box;opacity:.65;user-select:none}.g-file-unified-row pre{min-width:0;margin:0;font:inherit;color:inherit;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;tab-size:2}.g-file-unified-row.is-removed{background:rgba(220,60,80,.11)}.g-file-unified-row.is-added{background:rgba(36,160,90,.13)}.g-file-unified-row.is-removed .is-inline-change{background:rgba(220,60,80,.23)}.g-file-unified-row.is-added .is-inline-change{background:rgba(36,160,90,.25)}.g-file-unified-row.is-removed .g-file-compare-sign{color:#cc4050}.g-file-unified-row.is-added .g-file-compare-sign{color:#16804a}
@media(max-width:600px){.g-file-compare-toolbar{justify-content:flex-start}.g-file-unified-number,.g-file-unified-head>span{width:34px;flex-basis:34px}.g-file-unified-number{padding-right:7px}.g-file-unified-row{font-size:12px;padding-right:4px}.g-file-unified-head strong{padding-left:12px}}
</style>
