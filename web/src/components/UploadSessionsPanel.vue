<script setup lang="ts">
import {ref} from 'vue'
import {message,Modal} from 'ant-design-vue'
import {uploadSessions,discardUpload,type UploadSession} from '@/api/safeTools'
const open=ref(false),loading=ref(false),rows=ref<UploadSession[]>([])
async function load(){loading.value=true;try{rows.value=await uploadSessions()}finally{loading.value=false}}
function show(){open.value=true;void load()}
function discard(s:UploadSession){Modal.confirm({title:`清理 ${s.name} 的上传断点？`,content:'仅清理暂存分片和断点记录，不会删除已经上传完成的目标文件。正在合并的文件不可清理。',okText:'清理断点',okType:'danger',onOk:async()=>{await discardUpload(s.id);message.success('已清理');await load()}})}
const bytes=(n:number)=>(n/1024/1024).toFixed(1)+' MiB'
const percent=(s:UploadSession)=>s.size?Math.round(Object.keys(s.chunks).reduce((n,i)=>n+Math.min(s.chunkSize,s.size-Number(i)*s.chunkSize),0)*100/s.size):100
</script>
<template>
  <a-button @click="show">上传断点</a-button>
  <a-modal v-model:open="open" title="上传断点" :width="760" :footer="null">
    <a-alert type="info" show-icon message="刷新、断网或暂停后，重选原文件可继续；分片绑定当前登录会话。已完成文件单独保留。" style="margin-bottom:12px" />
    <a-button size="small" :loading="loading" @click="load">刷新</a-button>
    <a-table :data-source="rows" row-key="id" size="small" :loading="loading" :pagination="{pageSize:6}" :scroll="{x:620}">
      <a-table-column title="文件" key="name"><template #default="{record}"><div>{{record.name}}</div><small>{{record.kind==='backup'?'备份包':record.path||'根目录'}} · {{bytes(record.size)}}</small></template></a-table-column>
      <a-table-column title="已保存" key="progress"><template #default="{record}">{{percent(record)}}% · {{record.state==='uploading'?'等待续传':record.state==='done'?'已完成':'待完成校验'}}</template></a-table-column>
      <a-table-column title="操作" key="action"><template #default="{record}"><a-button type="link" danger @click="discard(record)">清理断点</a-button></template></a-table-column>
    </a-table>
    <p style="color:var(--g-text-dim);font-size:12px">无法在刷新后自动取得本机文件，请重新选择同一文件。退出登录或令牌更换后，不会展示其他会话的断点。</p>
  </a-modal>
</template>
