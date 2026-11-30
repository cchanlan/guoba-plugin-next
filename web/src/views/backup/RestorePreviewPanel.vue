<script setup lang="ts">
import {ref,watch} from 'vue'
import {restorePreviewPage,type RestorePreview} from '@/api/safeTools'
import {formatBytes} from '@/utils/format'
const props=defineProps<{open:boolean;preview:RestorePreview|null;starting:boolean}>()
const emit=defineEmits<{'update:open':[boolean];confirm:[]}>()
const current=ref<RestorePreview|null>(null),page=ref(1),loading=ref(false),invalid=ref(false)
let seq=0
watch(()=>props.preview,p=>{seq++;current.value=p;page.value=1;invalid.value=false;loading.value=false},{immediate:true})
async function changePage(n:number){
  if(!props.preview)return
  const generation=++seq;loading.value=true
  try{const result=await restorePreviewPage(props.preview.token,(n-1)*100);if(generation===seq){current.value=result;page.value=n}}
  catch{if(generation===seq)invalid.value=true}
  finally{if(generation===seq)loading.value=false}
}
const labels:Record<string,string>={add:'新增',overwrite:'覆盖（先备份旧文件）',directory:'目录',blocked:'阻止还原',pending:'暂存（插件未安装）'}
</script>
<template>
  <a-modal :open="open" title="还原前逐文件冲突预览" :width="960" :mask-closable="false" @cancel="emit('update:open',false)">
    <template v-if="current">
      <a-alert show-icon :type="current.canRestore?'info':'error'" :message="current.canRestore?'确认后会再次检查备份包和目标文件；文件发生变化必须重新预览。':'发现路径类型冲突、链接或空间不足，请处理后重新预览。'" style="margin-bottom:12px" />
      <div class="preview-counts"><span>新增 {{current.counts.add}}</span><span>覆盖 {{current.counts.overwrite}}</span><span>目录 {{current.counts.directory}}</span><span>暂存 {{current.counts.pending}}</span><span>阻止 {{current.counts.blocked}}</span><span>共 {{current.total}} 项</span></div>
      <p class="preview-note">文件写入及旧文件备份预估 {{formatBytes(current.required)}}（另留 512 MiB 余量；不含远程仓库与依赖）。预览有效 10 分钟，不能保证其他程序不会在还原过程中修改文件。</p>
      <a-table :data-source="current.rows" row-key="path" :pagination="false" :loading="loading" size="small" :scroll="{x:680,y:360}">
        <a-table-column title="目标路径" data-index="path" key="path"><template #default="{text}"><span style="overflow-wrap:anywhere">{{text}}</span></template></a-table-column>
        <a-table-column title="大小" key="size" :width="100"><template #default="{record}">{{formatBytes(record.size)}}</template></a-table-column>
        <a-table-column title="处理方式" key="action" :width="230"><template #default="{record}"><span :style="{color:record.action==='blocked'?'var(--g-danger)':''}">{{labels[record.action]}}</span><small v-if="record.reason" style="display:block">{{record.reason}}</small></template></a-table-column>
      </a-table>
      <a-pagination v-if="current.total>100" :current="page" :total="current.total" :page-size="100" :show-size-changer="false" style="margin-top:12px" @change="changePage" />
      <p class="preview-note">所有插件文件落地后才统一安装依赖（若勾选）；需要反代时，到「插件配置 → GitHub 反代」实时测速、手选或手填地址。未安装插件的最终路径可能因克隆结果进入 .pending-restore。</p>
    </template>
    <a-alert v-if="invalid" type="error" show-icon message="预览失效，请关闭后重新预览，不能继续执行。" />
    <template #footer><a-button :disabled="starting" @click="emit('update:open',false)">取消</a-button><a-button type="primary" danger :disabled="!current?.canRestore||invalid||loading" :loading="starting" @click="emit('confirm')">确认还原这份预览</a-button></template>
  </a-modal>
</template>
<style scoped>.preview-counts{display:flex;flex-wrap:wrap;gap:8px 20px;font-weight:500}.preview-note{font-size:12px;color:var(--g-text-sub);margin:10px 0}</style>
