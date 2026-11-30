<script setup lang="ts">
import {computed, ref} from 'vue'
import {message} from 'ant-design-vue'
import GIcon from '@/components/GIcon.vue'
import {apiTestGithubProxy, type GithubProxySettings, type GithubProxyReport} from '@/api'

const props = defineProps<{value?: GithubProxySettings}>()
const emit = defineEmits<{ 'update:value': [value: GithubProxySettings] }>()
const settings = computed<GithubProxySettings>(() => props.value ?? {mode: 'auto', url: '', candidates: []})
const testing = ref(false)
const report = ref<GithubProxyReport | null>(null)
const testError = ref('')
const candidateText = computed({
  get: () => settings.value.candidates.join('\n'),
  set: (text: string) => update({candidates: text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)}),
})
const manualOptions = computed(() => [...new Set([
  ...settings.value.candidates,
  ...(report.value?.results.map((r) => r.prefix).filter(Boolean) ?? []),
])].map((value) => ({value})))
const modeLabel = computed(() => settings.value.mode === 'auto' ? '自动测速择优' : settings.value.mode === 'direct' ? '直连 GitHub' : `手动指定：${settings.value.url || '请填写地址'}`)

function update(patch: Partial<GithubProxySettings>) {
  emit('update:value', {...settings.value, ...patch})
}
function choose(prefix: string) {
  update(prefix ? {mode: 'manual', url: prefix} : {mode: 'direct'})
  message.info('已选择，点页面右上角「保存」后对安装与还原生效')
}
function isSelected(prefix: string) {
  return settings.value.mode === 'direct' ? !prefix : settings.value.mode === 'manual' && settings.value.url.replace(/\/$/, '') === prefix.replace(/\/$/, '')
}
async function test() {
  testing.value = true
  testError.value = ''
  report.value = null
  try {
    // 测速不依赖模式；允许尚未填写手动地址时先测候选再选。
    report.value = await apiTestGithubProxy({...settings.value, mode: 'auto'})
  } catch (err: any) {
    testError.value = err?.message || '测速失败，请稍后重试'
  } finally { testing.value = false }
}
</script>

<template>
  <div class="g-github-proxy">
    <p class="g-proxy-intro">安装插件、备份还原共用这份设置。仅对 GitHub 仓库生效，Gitee / GitCode 等保持原地址。</p>
    <a-radio-group :value="settings.mode" :disabled="testing" class="g-proxy-modes" @update:value="update({mode: $event})">
      <a-radio-button value="auto">自动测速择优</a-radio-button>
      <a-radio-button value="manual">手动指定</a-radio-button>
      <a-radio-button value="direct">直连</a-radio-button>
    </a-radio-group>
    <p class="g-proxy-help">自动模式把直连也纳入比较，使用最快可用线路，结果缓存 5 分钟；手动模式只用指定线路，不会自动改选。</p>

    <label class="g-proxy-label">手动反代地址</label>
    <a-auto-complete :value="settings.url" :options="manualOptions" :disabled="testing" class="g-proxy-input" placeholder="选择已有线路，或填写 https://你的反代地址/" @update:value="update({url: $event})" />
    <p class="g-proxy-help">填写反代前缀，不要附加 GitHub 仓库地址；下方测速结果可直接选用。</p>

    <label class="g-proxy-label">测速候选（每行一个，最多 20 条）</label>
    <a-textarea v-model:value="candidateText" :disabled="testing" :auto-size="{minRows: 3, maxRows: 7}" placeholder="https://你的反代地址/" />
    <div class="g-proxy-toolbar">
      <a-button type="primary" :loading="testing" @click="test">
        <GIcon icon="ant-design:thunderbolt-outlined" :size="14" />
        {{ testing ? '正在实时测速' : '实时测速' }}
      </a-button>
      <span class="g-proxy-help">由 Bot 服务器实际执行 Git 连接测试，每次重新测试，不使用缓存。</span>
    </div>
    <a-alert v-if="testError" :message="testError" type="error" show-icon />
    <p v-if="testing" class="g-proxy-help" role="status">正在测试直连与候选线路，每条最多 6 秒，请稍候…</p>
    <div v-if="report" class="g-proxy-results">
      <p class="g-proxy-help">测速时间：{{ new Date(report.testedAt).toLocaleString() }} · 延迟越低越快；可用性以当次服务器网络为准。</p>
      <div v-for="line in report.results" :key="line.prefix" class="g-proxy-result">
        <span class="g-proxy-route">{{ line.prefix || '直连 GitHub' }}</span>
        <span class="g-proxy-speed" :class="{'is-ok': line.ok}">{{ line.ok ? `${line.ms} ms` : line.reason }}</span>
        <a-button size="small" :type="isSelected(line.prefix) ? 'primary' : 'default'" @click="choose(line.prefix)">{{ isSelected(line.prefix) ? '已选' : '选用' }}</a-button>
      </div>
    </div>
    <p class="g-proxy-current">当前选择：{{ modeLabel }}。修改后请点右上角「保存」，再开始安装或还原。</p>
  </div>
</template>

<style scoped>
.g-github-proxy {max-width: 880px; width: 100%; min-width: 0;}
.g-proxy-intro {margin: 0 0 12px; color: var(--g-text-sub);}
.g-proxy-modes {display: flex; flex-wrap: wrap;}
.g-proxy-label {display: block; margin: 16px 0 6px; font-weight: 500;}
.g-proxy-input {width: 100%;}
.g-proxy-help {font-size: 12px; color: var(--g-text-dim); margin: 7px 0; overflow-wrap: anywhere;}
.g-proxy-toolbar {display: flex; gap: 10px; align-items: center; margin: 14px 0 8px; flex-wrap: wrap;}
.g-proxy-toolbar :deep(.ant-btn) {display: inline-flex; gap: 5px; align-items: center;}
.g-proxy-result {display: grid; grid-template-columns: minmax(0, 1fr) minmax(90px, auto) 58px; gap: 12px; align-items: center; padding: 9px 0; border-bottom: 1px solid var(--g-border);}
.g-proxy-route {overflow-wrap: anywhere; min-width: 0;}
.g-proxy-speed {font-size: 12px; color: var(--g-text-dim);}
.g-proxy-speed.is-ok {color: var(--g-text); font-variant-numeric: tabular-nums;}
.g-proxy-current {margin: 14px 0 0; color: var(--g-text-sub); overflow-wrap: anywhere;}
@media (max-width: 600px) {
  .g-proxy-modes :deep(.ant-radio-button-wrapper) {padding: 0 10px;}
  .g-proxy-result {grid-template-columns: minmax(0, 1fr) 58px; grid-template-areas: "route select" "speed select"; gap: 5px 10px;}
  .g-proxy-route {grid-area: route;}
  .g-proxy-speed {grid-area: speed;}
  .g-proxy-result :deep(.ant-btn) {grid-area: select; align-self: center;}
}
</style>
