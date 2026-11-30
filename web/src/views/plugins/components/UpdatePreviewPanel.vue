<script setup lang="ts">
import {computed,ref,watch,onBeforeUnmount} from 'vue'
import {apiPluginUpdatePreviewDiff,type PluginUpdatePreview,type PluginUpdateDiff,type PluginUpdatePreviewFile} from '@/api/pluginUpdatePreview'
const props=defineProps<{preview:PluginUpdatePreview}>()
const emit=defineEmits<{invalid:[]}>()
const selected=ref(''),page=ref(1),riskOnly=ref(false),detailOpen=ref(false),detail=ref<PluginUpdateDiff|null>(null),detailLoading=ref(false)
let seq=0,controller:AbortController|undefined
const item=computed(()=>props.preview.items.find(i=>i.name===selected.value)||props.preview.items[0])
const rows=computed(()=>item.value?.files.filter(r=>!riskOnly.value||r.kind!=='change')||[])
const options=computed(()=>props.preview.items.map(i=>({value:i.name,label:`${i.name} · ${i.counts.conflicts} 冲突 / ${i.counts.collisions} 路径占用 · ${i.disposition==='update'?'可更新':'跳过'}`})))
watch(()=>props.preview,()=>{selected.value=(props.preview.items.find(i=>i.counts.conflicts||i.counts.collisions)||props.preview.items[0])?.name||'';page.value=1;detailOpen.value=false;detail.value=null;seq++;controller?.abort()},{immediate:true})
watch([selected,riskOnly],()=>{page.value=1})
const labels:Record<string,string>={change:'普通变更',overlap:'同文件，可自动合并',conflict:'无法自动合并',collision:'本地路径占用'}
const codes:Record<string,string>={A:'新增',M:'修改',D:'删除',T:'类型变化',U:'未解决冲突'}
function code(value:string){return codes[value]||value||'—'}
async function showDiff(row:PluginUpdatePreviewFile){
 const generation=++seq,name=item.value.name;controller?.abort();controller=new AbortController();const signal=controller.signal;detailOpen.value=true;detail.value=null;detailLoading.value=true
 try{const value=await apiPluginUpdatePreviewDiff(props.preview.token,name,row.path,signal);if(generation===seq)detail.value=value}
 catch{if(generation===seq&&!signal.aborted){detailOpen.value=false;emit('invalid')}}
 finally{if(generation===seq)detailLoading.value=false}
}
function closeDiff(){seq++;controller?.abort();detailOpen.value=false;detailLoading.value=false}
onBeforeUnmount(()=>{seq++;controller?.abort()})
</script>
<template>
 <div class="g-update-preview">
  <a-alert show-icon type="info" message="预览只拉取上游引用；合并模拟在临时仓库进行，不改插件文件、真实索引或 stash。" />
  <div class="g-update-preview-summary"><span>选择 {{preview.counts.plugins}} 个插件</span><b>可更新 {{preview.counts.update}}</b><span>跳过 {{preview.counts.skip}}</span><span>内容冲突 {{preview.counts.conflicts}}</span><span>路径占用 {{preview.counts.collisions}}</span></div>
  <a-alert v-if="preview.options.mode==='stash'" type="warning" show-icon message="暂存模式：预演无法自动合并、路径被占用或有未推送提交的插件会跳过，不把冲突标记写进插件。其他可更新项继续。" />
  <a-alert v-if="preview.options.mode==='force'" type="error" show-icon message="强制模式会丢弃本地改动和未推送提交；与上游路径重名的未跟踪/忽略文件也可能被删除。预览不是备份。" />
  <div class="g-update-preview-controls"><a-select v-model:value="selected" :options="options" style="flex:1;min-width:0" /><a-checkbox v-model:checked="riskOnly">只看双方改动 / 冲突</a-checkbox></div>
  <template v-if="item">
   <div class="g-update-preview-meta"><code>{{item.before.slice(0,8)||'—'}} → {{item.target.slice(0,8)||'—'}}</code><span>{{item.branch}} · {{item.counts.total}} 个变更文件</span><b :class="{'is-skip':item.disposition!=='update'}">{{item.disposition==='update'?'本次可更新':'本次跳过'}}</b></div>
   <a-alert v-if="item.reason||item.simulationError" :message="item.reason||item.simulationError" type="warning" show-icon style="margin:10px 0" />
   <div class="g-update-preview-list">
    <div v-for="row in rows.slice((page-1)*30,page*30)" :key="row.path" class="g-update-preview-row">
     <div class="g-update-preview-file"><code>{{row.path}}</code><a-button size="small" type="link" @click="showDiff(row)">查看差异</a-button></div>
     <div class="g-update-preview-tags"><a-tag :color="row.kind==='conflict'||row.kind==='collision'?'red':row.kind==='overlap'?'orange':'default'">{{labels[row.kind]}}</a-tag><span>本地 {{code(row.local)}} · 上游 {{code(row.remote)}}</span></div>
     <p v-if="row.reason">{{row.reason}}</p>
    </div>
    <a-empty v-if="!rows.length" :image="false" description="当前筛选没有变更文件" />
   </div>
   <a-pagination v-if="rows.length>30" v-model:current="page" :total="rows.length" :page-size="30" :show-size-changer="false" size="small" style="margin-top:10px" />
  </template>
  <p class="g-update-preview-note">预览有效 10 分钟；确认后只使用这次预览的选择和模式。执行前及每个插件拉取后会再次核验，文件或上游变化就停止该项，要求重新预览。二进制文件仅展示变更信息，不强行展示文本。</p>
  <a-drawer :open="detailOpen" title="插件更新差异（只读）" width="min(100vw, 1000px)" @close="closeDiff">
   <a-spin :spinning="detailLoading"><template v-if="detail"><p class="g-update-diff-path">{{detail.path}}</p><div class="g-update-diff-grid"><section><h4>本地改动 · 相对当前提交</h4><pre>{{detail.local.text}}</pre></section><section><h4>上游改动 · 相对当前提交</h4><pre>{{detail.remote.text}}</pre></section></div></template></a-spin>
  </a-drawer>
 </div>
</template>
<style scoped>
.g-update-preview-summary,.g-update-preview-controls,.g-update-preview-meta{display:flex;flex-wrap:wrap;gap:8px 18px;align-items:center;margin:12px 0}.g-update-preview-summary b{color:var(--g-primary)}.g-update-preview-meta{font-size:12px;color:var(--g-text-sub)}.g-update-preview-meta b{margin-left:auto}.g-update-preview-meta .is-skip{color:var(--g-danger)}.g-update-preview-list{max-height:42vh;overflow:auto}.g-update-preview-row{padding:10px 0;border-bottom:1px solid var(--g-border)}.g-update-preview-file{display:flex;gap:8px;align-items:flex-start;justify-content:space-between}.g-update-preview-file code{overflow-wrap:anywhere;min-width:0}.g-update-preview-file button{flex-shrink:0}.g-update-preview-tags{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:center;margin-top:5px;font-size:12px;color:var(--g-text-sub)}.g-update-preview-row p,.g-update-preview-note{color:var(--g-text-sub);font-size:12px;line-height:1.7;margin:5px 0 0}.g-update-preview-note{margin-top:12px}.g-update-diff-path{overflow-wrap:anywhere}.g-update-diff-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}.g-update-diff-grid section{min-width:0}.g-update-diff-grid h4{margin:0 0 10px}.g-update-diff-grid pre{margin:0;max-height:70vh;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.7 monospace;background:var(--g-bg-soft);padding:12px;border-radius:6px}
@media(max-width:600px){.g-update-preview-controls{align-items:stretch}.g-update-preview-controls :deep(.ant-select){flex-basis:100%!important}.g-update-preview-meta b{margin-left:0}.g-update-diff-grid{grid-template-columns:1fr}.g-update-diff-grid pre{max-height:34vh}}
</style>
