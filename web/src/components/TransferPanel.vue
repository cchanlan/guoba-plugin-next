<script setup lang="ts">
import {useTransfers} from '@/composables/useTransfers'
import {formatBytes} from '@/utils/format'
const transfers=useTransfers()
const labels:Record<string,string>={pending:'等待浏览器开始',running:'传输中',done:'已完成',error:'失败',canceled:'已取消',interrupted:'已中断'}
</script>
<template>
  <section v-if="transfers.items.value.length" class="g-transfer-panel" aria-label="文件传输">
    <h4>文件传输 <span>上传和下载均不设置锅巴主动超时；支持局域网访问</span><a-button size="small" type="link" @click="transfers.clear()">清理已结束记录</a-button></h4>
    <div v-for="t in transfers.items.value" :key="t.id" class="g-transfer-row">
      <div class="g-transfer-line"><b>{{t.kind==='upload'?'上传':'下载'}} · {{t.label}}</b><span>{{labels[t.status]||t.status}}</span></div>
      <a-progress v-if="t.total!=null && t.total>0" :percent="Math.min(100,Math.round(t.loaded/t.total*1000)/10)" :status="['error','interrupted'].includes(t.status)?'exception':t.status==='done'?'success':'normal'" size="small" />
      <div class="g-transfer-line g-transfer-detail">
        <span>{{formatBytes(t.loaded)}}<template v-if="t.total!=null"> / {{formatBytes(t.total)}}</template><template v-else> · 打包下载，总大小未知</template> · {{formatBytes(t.speed)}}/s</span>
        <a-button v-if="['running','pending'].includes(t.status)" size="small" type="link" @click="transfers.cancel(t)">{{t.kind==='upload'?'暂停':'取消'}}</a-button>
      </div>
      <p v-if="t.error" class="g-transfer-error">{{t.error}}</p>
    </div>
    <p class="g-transfer-note">下载由浏览器直接保存，不整包占用网页内存；速度按服务器已发送字节估算。连接中断或浏览器取消会显示失败/中断。上传暂停保留分片，重选同一文件继续；在「上传断点」清理。</p>
  </section>
</template>
<style scoped>
.g-transfer-panel{margin:14px 0 18px;min-width:0}.g-transfer-panel h4{margin:0 0 8px;font-size:14px}.g-transfer-panel h4 span,.g-transfer-note{font-size:12px;color:var(--g-text-dim);font-weight:400}.g-transfer-row{padding:10px 0;border-bottom:1px solid var(--g-border)}.g-transfer-line{display:flex;align-items:center;justify-content:space-between;gap:12px}.g-transfer-line b{font-weight:500;min-width:0;overflow-wrap:anywhere}.g-transfer-line>span{flex-shrink:0;font-size:12px;color:var(--g-text-sub)}.g-transfer-detail{margin-top:3px;flex-wrap:wrap}.g-transfer-error{color:var(--g-danger);font-size:12px;margin:5px 0}.g-transfer-note{margin:8px 0}.g-transfer-panel :deep(.ant-progress){margin:3px 0 0}
@media(max-width:600px){.g-transfer-panel h4 span{display:block;margin-top:5px}.g-transfer-line{align-items:flex-start}.g-transfer-detail>span{flex-shrink:1;overflow-wrap:anywhere}}
</style>
