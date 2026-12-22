<script setup lang="ts">
import {ref} from 'vue'
import {message,Modal} from 'ant-design-vue'
import {recycleList,recycleRestore,recyclePurge,recyclePurgeAll,type RecycleState,type RecycleItem} from '@/api/safeTools'
const emit=defineEmits<{changed:[]}>()
const open=ref(false),loading=ref(false),clearing=ref(false),state=ref<RecycleState|null>(null)
const bytes=(n:number)=>n>=1024**3?(n/1024**3).toFixed(2)+' GiB':(n/1024**2).toFixed(1)+' MiB'
const autoPurgeText=()=>state.value?.autoPurgeEnabled?`超过 ${state.value.retentionDays} 天自动清理`:'自动清理未开启'
async function load(){loading.value=true;try{state.value=await recycleList()}finally{loading.value=false}}
function show(){open.value=true;void load()}
async function restore(item:RecycleItem){loading.value=true;try{await recycleRestore(item.id);message.success('已恢复到原路径');emit('changed');await load()}finally{loading.value=false}}
function purge(item:RecycleItem){Modal.confirm({title:`彻底删除 ${item.path}？`,content:'此操作不可撤销，不再进入回收站。',okText:'彻底删除',okType:'danger',onOk:async()=>{await recyclePurge(item.id);message.success('已彻底删除');await load()}})}
function purgeAll(){
  const current=state.value
  if(!current?.items.length)return
  Modal.confirm({
    title:`清空回收站内 ${current.items.length} 项？`,
    content:`当前 ${bytes(current.used)} 的回收内容将被彻底删除，此操作不可撤销。异常记录会保留，不会被静默清掉。`,
    okText:'全部彻底删除',
    okType:'danger',
    onOk:async()=>{
      clearing.value=true
      try{
        const result=await recyclePurgeAll()
        if(result.failed.length)message.warning(`已清理 ${result.purged} 项，${result.failed.length} 项失败并已保留`)
        else if(result.damaged)message.warning(`已清理 ${result.purged} 项；另有 ${result.damaged} 项异常记录保留`)
        else message.success(`已清空 ${result.purged} 项回收内容`)
        await load()
      }finally{clearing.value=false}
    }
  })
}
</script>
<template>
  <a-button @click="show">回收站</a-button>
  <a-modal v-model:open="open" title="文件回收站" :width="860" :footer="null">
    <a-alert show-icon type="info" :message="state?.enabled?'删除默认移入回收站；恢复不覆盖同名文件。容量满时不会偷偷改为永久删除。':'回收站当前已关闭，新删除为永久删除；已有回收记录仍可恢复。'" style="margin-bottom:12px" />
    <div v-if="state" class="recycle-bar">
      <span>已用 {{bytes(state.used)}} / {{bytes(state.maxBytes)}} · {{state.items.length}} 项</span>
      <div class="recycle-actions">
        <a-tag :color="state.autoPurgeEnabled?'green':'default'">{{autoPurgeText()}}</a-tag>
        <a-button size="small" :loading="loading" :disabled="clearing" @click="load">刷新</a-button>
        <a-button size="small" danger :disabled="loading||clearing||!state.items.length" :loading="clearing" @click="purgeAll">一键清空</a-button>
      </div>
    </div>
    <a-alert v-if="state?.damaged" type="warning" show-icon message="发现异常回收记录，已停止继续移入文件；请查看服务器日志，自动清理不会删除异常记录。" />
    <a-table :data-source="state?.items||[]" row-key="id" size="small" :loading="loading" :pagination="{pageSize:7}" :scroll="{x:660}">
      <a-table-column title="原路径" data-index="path" key="path"><template #default="{text}"><span style="overflow-wrap:anywhere">{{text}}</span></template></a-table-column>
      <a-table-column title="大小 / 删除时间" key="info"><template #default="{record}">{{bytes(record.bytes)}}<br><small>{{new Date(record.createdAt).toLocaleString()}}</small></template></a-table-column>
      <a-table-column title="操作" key="action" :width="180"><template #default="{record}"><a-button type="link" :disabled="record.state!=='ready'||loading||clearing" @click="restore(record)">恢复</a-button><a-button type="link" danger :disabled="loading||clearing" @click="purge(record)">彻底删除</a-button></template></a-table-column>
    </a-table>
    <small>在「插件配置 → 文件管理」调整容量、自动清理开关和保留期限。自动清理只删除到期记录；异常记录会保留，待排查后再处理。父目录已消失时，请先创建原父目录再恢复。</small>
  </a-modal>
</template>
<style scoped>
.recycle-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px;color:var(--g-text-sub)}
.recycle-actions{display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap}
@media (max-width:640px){.recycle-bar{align-items:flex-start;flex-direction:column}.recycle-actions{width:100%;justify-content:flex-start}}
</style>
