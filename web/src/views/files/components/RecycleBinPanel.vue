<script setup lang="ts">
import {ref} from 'vue'
import {message,Modal} from 'ant-design-vue'
import {recycleList,recycleRestore,recyclePurge,type RecycleState,type RecycleItem} from '@/api/safeTools'
const emit=defineEmits<{changed:[]}>()
const open=ref(false),loading=ref(false),state=ref<RecycleState|null>(null)
const bytes=(n:number)=>n>=1024**3?(n/1024**3).toFixed(2)+' GiB':(n/1024**2).toFixed(1)+' MiB'
async function load(){loading.value=true;try{state.value=await recycleList()}finally{loading.value=false}}
function show(){open.value=true;void load()}
async function restore(item:RecycleItem){loading.value=true;try{await recycleRestore(item.id);message.success('已恢复到原路径');emit('changed');await load()}finally{loading.value=false}}
function purge(item:RecycleItem){Modal.confirm({title:`彻底删除 ${item.path}？`,content:'此操作不可撤销，不再进入回收站。',okText:'彻底删除',okType:'danger',onOk:async()=>{await recyclePurge(item.id);message.success('已彻底删除');await load()}})}
</script>
<template>
  <a-button @click="show">回收站</a-button>
  <a-modal v-model:open="open" title="文件回收站" :width="860" :footer="null">
    <a-alert show-icon type="info" :message="state?.enabled?'删除默认移入回收站；恢复不覆盖同名文件。容量满时拒绝删除，不会偷偷改成永久删除。':'回收站当前已关闭，新删除为永久删除；已有回收记录仍可恢复。'" style="margin-bottom:12px" />
    <div v-if="state" class="recycle-bar"><span>已用 {{bytes(state.used)}} / {{bytes(state.maxBytes)}} · {{state.items.length}} 项</span><a-button size="small" :loading="loading" @click="load">刷新</a-button></div>
    <a-alert v-if="state?.damaged" type="warning" show-icon message="发现异常回收记录，已停止继续移入文件；请查看服务器日志，未自动删除内容。" />
    <a-table :data-source="state?.items||[]" row-key="id" size="small" :loading="loading" :pagination="{pageSize:7}" :scroll="{x:660}">
      <a-table-column title="原路径" data-index="path" key="path"><template #default="{text}"><span style="overflow-wrap:anywhere">{{text}}</span></template></a-table-column>
      <a-table-column title="大小 / 删除时间" key="info"><template #default="{record}">{{bytes(record.bytes)}}<br><small>{{new Date(record.createdAt).toLocaleString()}}</small></template></a-table-column>
      <a-table-column title="操作" key="action" :width="180"><template #default="{record}"><a-button type="link" :disabled="record.state!=='ready'" @click="restore(record)">恢复</a-button><a-button type="link" danger @click="purge(record)">彻底删除</a-button></template></a-table-column>
    </a-table>
    <small>在「插件配置 → 文件管理」开关回收站、调整容量；不会按时间自动清空。父目录已消失时，请先创建原父目录再恢复。</small>
  </a-modal>
</template>
<style scoped>.recycle-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;color:var(--g-text-sub)}</style>
