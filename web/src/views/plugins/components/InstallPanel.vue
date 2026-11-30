<script setup lang="ts">
import {computed,onMounted,onBeforeUnmount,ref,watch} from 'vue'
import {message} from 'ant-design-vue'
import {apiInstallPlugins,apiPluginInstallTask,apiPluginInstallCancel,type PluginInstallState} from '@/api'
const props=defineProps<{open:boolean;links:string[]}>()
const emit=defineEmits<{'update:open':[boolean];installed:[]}>()
const text=ref(''),deps=ref(true),restart=ref(false),starting=ref(false)
const state=ref<PluginInstallState>({task:null,logs:[]})
const running=computed(()=>!!state.value.task&&!state.value.task.done)
const links=computed(()=>[...new Set(text.value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean))])
let timer:ReturnType<typeof setTimeout>|undefined,disposed=false,notified=''
watch(()=>[props.open,props.links] as const,()=>{if(props.open&&!running.value)text.value=props.links.join('\n')},{immediate:true})
async function refresh(){
 try{state.value=await apiPluginInstallTask();const t=state.value.task;if(t?.done&&t.id!==notified){notified=t.id;if(t.result.installed.length)emit('installed')}}catch{}
 if(!disposed&&running.value)timer=setTimeout(refresh,1000)
}
async function start(){
 if(!links.value.length){message.warning('请勾选插件或填写仓库地址');return}
 starting.value=true
 try{state.value=await apiInstallPlugins({links:links.value,autoNpmInstall:deps.value,autoRestart:restart.value});if(timer)clearTimeout(timer);void refresh()}finally{starting.value=false}
}
async function cancel(){await apiPluginInstallCancel();void refresh()}
onMounted(refresh);onBeforeUnmount(()=>{disposed=true;if(timer)clearTimeout(timer)})
const phase:Record<string,string>={cloning:'下载插件',installing:'统一安装依赖',done:'已完成',error:'出错',canceled:'已取消',interrupted:'已中断'}
</script>
<template>
  <a-modal :open="open" title="批量安装插件" :width="760" :footer="null" @cancel="emit('update:open',false)">
    <p>每行一个 Git 仓库地址，也可在「未安装」列表勾选多个插件。白名单和 GitHub 反代沿用锅巴插件配置。</p>
    <a-textarea v-model:value="text" :disabled="running" :auto-size="{minRows:4,maxRows:9}" placeholder="https://github.com/owner/first-plugin&#10;https://gitee.com/owner/second-plugin" />
    <div class="g-install-opts"><a-checkbox v-model:checked="deps" :disabled="running">全部下载后统一安装依赖</a-checkbox><a-checkbox v-model:checked="restart" :disabled="running">成功后统一重启 Bot</a-checkbox></div>
    <p class="g-install-tip">先下载全部插件，再准备 README 补充依赖，最后在根目录安装一次；非 workspace 环境会在最后逐个补装。失败项单独保留，已有目录不会覆盖。</p>
    <a-button type="primary" :loading="starting" :disabled="running||!links.length" @click="start">开始安装 {{links.length}} 个插件</a-button>
    <a-button v-if="running" danger style="margin-left:8px" @click="cancel">取消任务</a-button>
    <template v-if="state.task">
      <h4>{{phase[state.task.phase]||state.task.phase}} · {{state.task.current}} / {{state.task.total}}</h4>
      <a-progress :percent="state.task.total?Math.round(state.task.current/state.task.total*100):0" :status="state.task.error?'exception':running?'active':'normal'" />
      <a-alert v-if="state.task.error" type="error" show-icon :message="state.task.error" />
      <p>已安装 {{state.task.result.installed.length}} 个 · 跳过 {{state.task.result.skipped.length}} 个 · 失败 {{state.task.result.failed.length}} 个</p>
      <a-alert v-if="state.task.result.deps && !state.task.result.deps.ok" type="error" show-icon message="插件文件已落地，但依赖安装失败，未自动重启；请检查下方日志。" />
      <div v-for="f in state.task.result.failed" :key="f.name" class="g-install-error">{{f.name}}：{{f.reason}}</div>
      <pre class="g-install-log">{{state.logs.map(l=>l.text).join('\n')}}</pre>
    </template>
  </a-modal>
</template>
<style scoped>
.g-install-opts{display:flex;gap:12px;flex-wrap:wrap;margin:12px 0 8px}.g-install-tip{font-size:12px;color:var(--g-text-dim);line-height:1.7}.g-install-log{white-space:pre-wrap;overflow-wrap:anywhere;max-height:260px;overflow:auto;padding:10px;background:var(--g-bg-soft);font-size:12px;line-height:1.6;border-radius:6px}.g-install-error{color:var(--g-danger);margin:6px 0}h4{margin:18px 0 6px}
</style>
