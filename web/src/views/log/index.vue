<script setup lang="ts">
/**
 * 运行日志。
 *
 * 日志在 Bot 进程里被 LogService 接管 stdout / stderr 收下来（见
 * server/service/both/LogService.js），这里按秒轮询取增量：带上上次的 cursor，
 * 后端只返回更新的行。比长连接省事，断网恢复后自己就接上了。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import {
  Button,
  Empty,
  Input,
  InputNumber,
  Modal,
  Select,
  Switch,
  Tag,
  Tooltip,
  message,
} from 'ant-design-vue'
import GIcon from '@/components/GIcon.vue'
import GBackTop from '@/components/GBackTop.vue'
import { scrollPageToBottom } from '@/utils/scroll'
import { ansiStyle, parseAnsi, type AnsiSpan } from '@/utils/ansi'
import {
  apiClearLog,
  apiGetLogClean,
  apiLogSendImage,
  apiLogStatus,
  apiRunLogClean,
  apiSaveLogClean,
  apiTailLog,
  type LogCleanSettings,
  type LogLine,
  type LogStatus,
} from '@/api'

/** 轮询间隔，1 秒足够跟上刷屏，也不至于让面板一直忙着请求 */
const INTERVAL = 1000
/** 页面上最多留多少行，超了从头砍，浏览器渲染吃不住太多 DOM */
const MAX_KEEP = 3000

const lines = ref<LogLine[]>([])
const status = ref<LogStatus | null>(null)
// 配置和筛选共用宿主返回的顺序；旧后端或状态接口不可用时保留原来的选项。
const levels = computed(() => {
  const options = status.value?.levels ?? ['Trace', 'Debug', 'Info', 'Warn', 'Error', 'Fatal', 'Mark', 'Off']
    .map(label => ({ value: label.toLowerCase(), label }))
  return [
    { value: 'all', label: '全部' },
    ...options.map(({ value, label }) => ({ value, label: value === 'off' ? '不显示（Off）' : `${label} 以上` })),
  ]
})

const level = ref('all')
const keyword = ref('')
/** 自动滚到底，用户往上翻的时候自动关掉 */
const follow = ref(true)
const paused = ref(false)
const loading = ref(true)
const errMsg = ref('')

const boxEl = ref<HTMLElement | null>(null)
let timer: number | undefined
/** 上次取到的游标，0 表示还没取过 */
let cursor = 0
/** 请求在飞的时候不再发下一个，慢网络下别把请求堆起来 */
let inflight = false
let instance = ''
let requestGeneration = 0
let resetQueued = false
let disposed = false

const empty = computed(() => !loading.value && !lines.value.length)

/**
 * ANSI 解析结果按 seq 缓存。
 *
 * 日志每秒都在追加，追加会让整屏重新渲染 —— 已经解析过的行不能每帧再解析一遍。
 */
const spanCache = new Map<number, AnsiSpan[]>()

function spansOf(line: LogLine) {
  let spans = spanCache.get(line.seq)
  if (!spans) {
    spans = parseAnsi(line.ansi ?? '')
    spanCache.set(line.seq, spans)
  }
  return spans
}

/** 行被挤出显示范围后把缓存一起丢掉，别让 Map 无限长 */
function pruneCache() {
  const oldest = lines.value[0]?.seq ?? 0
  for (const seq of spanCache.keys()) {
    if (seq < oldest) spanCache.delete(seq)
  }
}

async function pull(reset = false) {
  if (disposed) return
  if (inflight) {
    if (reset) resetQueued = true
    return
  }
  inflight = true
  const generation = requestGeneration
  try {
    const data = await apiTailLog({
      cursor: reset ? undefined : cursor,
      instance: reset ? undefined : instance || undefined,
      limit: reset ? 800 : 500,
      level: level.value,
      keyword: keyword.value.trim(),
    })
    // 旧筛选或已卸载页面的响应不得覆盖当前状态。
    if (disposed || generation !== requestGeneration) return
    cursor = data.cursor
    instance = data.instance || ''
    if (reset || data.reset) {
      lines.value = data.lines
      spanCache.clear()
    } else if (data.lines.length) {
      if (data.missed || data.truncated > 0) {
        // 缓冲被挤掉了一段，插一条提示，免得看的人以为日志是连续的
        lines.value.push({
          seq: -Date.now(),
          time: '',
          level: 'warn',
          text: data.truncated > 0 ? `…… 中间有 ${data.truncated} 行日志未显示 ……` : '…… 中间有日志因缓冲上限被丢弃 ……',
          cont: false,
        })
      }
      lines.value.push(...data.lines)
      if (lines.value.length > MAX_KEEP) {
        lines.value.splice(0, lines.value.length - MAX_KEEP)
        pruneCache()
      }
    }
    errMsg.value = ''
    if (follow.value) await scrollToEnd()
  } catch (e: any) {
    if (!disposed && generation === requestGeneration) errMsg.value = e?.message || '日志获取失败'
  } finally {
    inflight = false
    if (!disposed && generation === requestGeneration) loading.value = false
    if (resetQueued && !disposed) {
      resetQueued = false
      void pull(true)
    }
  }
}

async function scrollToEnd() {
  await nextTick()
  const box = boxEl.value
  if (box) box.scrollTop = box.scrollHeight
}

/** 手动往上翻就别再抢着往下拉了，滚回底部自动恢复 */
function onScroll() {
  const box = boxEl.value
  if (!box) return
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40
  if (follow.value !== atBottom) follow.value = atBottom
}

function start() {
  stop()
  timer = window.setInterval(() => {
    if (!paused.value) pull()
  }, INTERVAL)
}

function stop() {
  if (timer) window.clearInterval(timer)
  timer = undefined
}

/** 筛选条件变了，整个重新取一遍 —— 筛选在后端做，本地这份对不上了 */
async function refresh() {
  requestGeneration++
  resetQueued = false
  loading.value = true
  cursor = 0
  instance = ''
  await pull(true)
}

watch(level, refresh)

let keywordTimer: number | undefined
watch(keyword, () => {
  // 输入框防抖，别每敲一个字就打一次请求
  if (keywordTimer) window.clearTimeout(keywordTimer)
  keywordTimer = window.setTimeout(refresh, 300)
})

async function clear() {
  requestGeneration++
  await apiClearLog()
  lines.value = []
  spanCache.clear()
  await refresh()
  await loadStatus()
}

async function loadStatus() {
  try {
    status.value = await apiLogStatus()
  } catch {
    // 状态栏是附加信息，取不到就算了
  }
}

/** 复制文本：clipboard API 可用就走它，否则退回 execCommand（http://ip 下 clipborad 是 undefined） */
function copyText(text: string, done: () => void, fail: () => void) {
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(done, fail)
  } else {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    if (ok) done()
    else fail()
  }
}

/** 复制最近 100 行日志的文本（要图就点「发给主人」） */
function copyAll() {
  const all = lines.value
  if (!all.length) return
  const text = all
    .slice(-100)
    .map((it) => (it.time ? `[${it.time}][${it.level}]${it.text}` : it.text))
    .join('\n')
  copyText(
    text,
    () => message.success(`已复制最近 ${Math.min(all.length, 100)} 行`),
    () => message.warn('复制失败，浏览器不允许访问剪贴板'),
  )
}

const sendingImage = ref(false)

/**
 * 把最近的日志发给主人。
 *
 * 图由服务端渲染（模板 resources/html/log.html），跟聊天里的 #锅巴日志 是同一套 UI、
 * 同样的条数上限（30 条），两边发出来的图长得一样 —— 早先是这里用 canvas 画一张深色
 * 终端图上传，风格完全不同还得单独维护。多传几行是因为堆栈会被合并成一条。
 */
async function sendImageToMaster() {
  const all = lines.value
  if (!all.length) {
    message.info('还没有日志')
    return
  }
  sendingImage.value = true
  try {
    const data = await apiLogSendImage({ lines: all.slice(-150) })
    const tip = data.fallback ? '（已改为文字日志）' : ''
    message.success(`已发送给 ${data.sent.length} 个主人${tip}`)
  } catch {
    // 发送失败的错误已由请求层弹出
  } finally {
    sendingImage.value = false
  }
}

/* -------- 日志文件清理（清的是 Yunzai logs 目录，跟上面「清空」清内存缓冲不是一回事） -------- */

const cleanOpen = ref(false)
const cleanLoading = ref(false)
const cleanSaving = ref(false)
const cleanRunning = ref(false)
const cleanInfo = ref<LogCleanSettings | null>(null)
const cleanForm = reactive({ enable: true, cron: '0 30 4 1 * ?', keepDays: 30, errorLogMaxMB: 5 })

function fmtSize(bytes = 0) {
  if (!bytes) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let idx = 0
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024
    idx++
  }
  return `${value.toFixed(idx ? 1 : 0)} ${units[idx]}`
}

async function loadClean() {
  cleanLoading.value = true
  try {
    const data = await apiGetLogClean()
    cleanInfo.value = data
    Object.assign(cleanForm, {
      enable: data.enable,
      cron: data.cron,
      keepDays: data.keepDays,
      errorLogMaxMB: data.errorLogMaxMB,
    })
  } catch {
    // 错误已由请求层提示
  } finally {
    cleanLoading.value = false
  }
}

function openClean() {
  cleanOpen.value = true
  loadClean()
}

async function saveClean() {
  cleanSaving.value = true
  try {
    cleanInfo.value = await apiSaveLogClean({ ...cleanForm })
    cleanOpen.value = false
  } catch {
    // 错误已由请求层提示（cron 写错时后端会说明）
  } finally {
    cleanSaving.value = false
  }
}

/** 立刻清一次，清完把占用数字刷新一下 */
async function runClean() {
  cleanRunning.value = true
  try {
    const res = await apiRunLogClean()
    const freed = fmtSize(res.freed + res.truncated)
    message.success(`已删除 ${res.removed} 个文件，释放 ${freed}`)
    await loadClean()
  } catch {
    // 错误已由请求层提示
  } finally {
    cleanRunning.value = false
  }
}

onMounted(async () => {
  await Promise.all([pull(true), loadStatus()])
  // 手机上日志框只占页面的一部分，光贴容器底还是看不到最新几行 ——
  // 首屏连页面一起拖到底。之后来新日志只滚容器，页面不再动。
  await nextTick()
  scrollPageToBottom()
  start()
})

onBeforeUnmount(() => {
  disposed = true
  requestGeneration++
  stop()
  if (keywordTimer) window.clearTimeout(keywordTimer)
})
</script>

<template>
  <div class="g-page g-log">
    <div class="g-page-head">
      <h2 class="g-page-title">运行日志</h2>
      <p class="g-page-desc">
        云崽控制台的实时输出，每秒刷新一次。日志里可能带有 token、QQ 号等信息，截图分享前记得先打码。
      </p>
    </div>

    <div class="g-log-bar">
      <Select v-model:value="level" :options="levels" style="width: 148px" size="small" />
      <Input
        v-model:value="keyword"
        placeholder="过滤关键字"
        size="small"
        allow-clear
        style="width: 200px"
      >
        <template #prefix><GIcon icon="ant-design:search-outlined" /></template>
      </Input>

      <span class="g-log-switch">
        <Switch v-model:checked="paused" size="small" />
        <span>{{ paused ? '已暂停' : '实时' }}</span>
      </span>
      <span class="g-log-switch">
        <Switch v-model:checked="follow" size="small" @change="follow && scrollToEnd()" />
        <span>自动滚动</span>
      </span>

      <span class="g-log-gap" />

      <Tooltip title="把当前显示的日志复制到剪贴板">
        <Button size="small" @click="copyAll">复制</Button>
      </Tooltip>
      <Tooltip title="把最近 30 条日志出成图，私聊发给主人">
        <Button size="small" :loading="sendingImage" @click="sendImageToMaster">
          <GIcon icon="ant-design:send-outlined" :size="13" /> 发给主人
        </Button>
      </Tooltip>
      <Tooltip title="只清面板里的显示，磁盘上的日志文件不动">
        <Button size="small" @click="clear">清空</Button>
      </Tooltip>
      <Tooltip title="定时清理 Yunzai logs 目录里的日志文件">
        <Button size="small" @click="openClean">
          <GIcon icon="ant-design:delete-outlined" :size="13" /> 日志清理
        </Button>
      </Tooltip>
      <Button size="small" :loading="loading" @click="refresh">刷新</Button>
    </div>

    <div ref="boxEl" class="g-log-box" @scroll="onScroll">
      <Empty v-if="empty" :description="errMsg || '还没有日志'" class="g-log-empty" />
      <template v-else>
        <div v-for="line in lines" :key="line.seq" class="g-log-line" :class="`is-${line.level}`">
          <span class="g-log-time">{{ line.time }}</span>
          <span class="g-log-level">{{ line.cont ? '' : line.level === 'command' ? 'CMD' : line.level }}</span>
          <!-- 原始日志带颜色时按 ANSI 还原终端配色，否则按级别染色 -->
          <span class="g-log-text">
            <template v-if="line.ansi">
              <span v-for="(s, i) in spansOf(line)" :key="i" :style="ansiStyle(s)">{{ s.text }}</span>
            </template>
            <template v-else>{{ line.text }}</template>
          </span>
        </div>
      </template>
    </div>

    <div class="g-log-foot">
      <span>{{ lines.length }} 行</span>
      <Tag v-if="paused" color="orange">已暂停，日志仍在后台累积</Tag>
      <Tag v-else-if="errMsg" color="red">{{ errMsg }}</Tag>
      <span v-if="status" class="g-log-dim">
        缓冲 {{ status.lines }} / {{ status.max }} 行
        <template v-if="status.logFile"> · 历史日志 {{ status.logFile }}</template>
      </span>
    </div>

    <GBackTop />

    <Modal
      v-model:open="cleanOpen"
      title="日志清理"
      :confirm-loading="cleanSaving"
      ok-text="保存"
      cancel-text="取消"
      @ok="saveClean"
    >
      <div class="g-clean">
        <p class="g-clean-desc">
          清理的是 <code>{{ cleanInfo?.dir || 'logs' }}</code> 里的日志文件，跟工具栏的「清空」（只清页面显示）无关。
        </p>

        <div class="g-clean-stat" v-if="cleanInfo">
          当前 {{ cleanInfo.files }} 个文件、{{ fmtSize(cleanInfo.size) }}；
          其中 {{ cleanInfo.expired }} 个已超出保留天数，
          这次清理预计释放 {{ fmtSize(cleanInfo.expiredSize) }}。
          <template v-if="cleanInfo.errorLogSize">
            error.log 现在 {{ fmtSize(cleanInfo.errorLogSize) }}。
          </template>
        </div>

        <div class="g-clean-row">
          <span class="g-clean-label">定时清理</span>
          <span>
            <Switch v-model:checked="cleanForm.enable" size="small" />
            <Tag v-if="cleanForm.enable && cleanInfo && !cleanInfo.scheduled" color="orange">未挂上定时任务</Tag>
          </span>
        </div>

        <div class="g-clean-row">
          <span class="g-clean-label">清理周期</span>
          <Input v-model:value="cleanForm.cron" placeholder="0 30 4 1 * ?" :disabled="!cleanForm.enable" />
        </div>
        <p class="g-clean-hint">cron 表达式，5 段或 6 段。默认每月 1 号凌晨 4:30。</p>

        <div class="g-clean-row">
          <span class="g-clean-label">保留天数</span>
          <InputNumber v-model:value="cleanForm.keepDays" :min="1" :max="3650" style="width: 100%" />
        </div>
        <p class="g-clean-hint">按修改时间算，更早的归档日志直接删；当天正在写的那份不会动。</p>

        <div class="g-clean-row">
          <span class="g-clean-label">error.log 上限</span>
          <InputNumber
            v-model:value="cleanForm.errorLogMaxMB"
            :min="1"
            :max="10240"
            addon-after="MB"
            style="width: 100%"
          />
        </div>
        <p class="g-clean-hint">
          error.log 一直被写着删不掉，超过这个大小就在清理时截断（同样的报错在 command 日志里还有一份）。
        </p>

        <Button :loading="cleanRunning" :disabled="cleanLoading" @click="runClean">立即清理一次</Button>
      </div>
    </Modal>
  </div>
</template>

<style scoped>
.g-log {
  display: flex;
  flex-direction: column;
  min-height: 100%;
}

.g-log-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}

.g-log-gap {
  flex: 1;
}

.g-log-switch {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--g-text-sub);
  font-size: 12px;
}

.g-log-box {
  flex: 1;
  min-height: 420px;
  max-height: calc(100vh - 260px);
  /* 手机浏览器的地址栏会吃掉高度，有 dvh 就按真正的可视高度算 */
  max-height: calc(100dvh - 260px);
  overflow: auto;
  padding: 10px 12px;
  border: 1px solid var(--g-border);
  border-radius: 10px;
  background: var(--g-bg-soft);
  font-family: 'JetBrains Mono', Menlo, Consolas, 'Courier New', monospace;
  font-size: 12px;
  line-height: 1.65;
}

.g-log-empty {
  margin: 80px auto;
}

/* 手机上整页不滚：页面撑满可视高度，日志只在框里滚，框底正好贴到屏幕底部。
   原来靠 min-height / max-height 猜高度，猜多了页面被撑长、猜少了下面空一截 */
@media (max-width: 768px) {
  /* 顶栏已经写着「运行日志」了，页面里这个大标题在手机上纯占高度 */
  .g-page-head {
    display: none;
  }

  .g-log {
    height: 100%;
    min-height: 0;
  }

  .g-log-box {
    /* 工具栏折成两三行时也别把日志框挤没 */
    min-height: 160px;
    max-height: none;
  }
}

.g-log-line {
  display: flex;
  gap: 8px;
  color: var(--g-text);
  white-space: pre-wrap;
  word-break: break-all;
}

.g-log-line:hover {
  background: var(--g-bg-card);
}

/* 时间是 hh:mm:ss.SSS 整 12 个字符，宽度按字符数给（等宽字体下正好），
   固定 px 稍微差一点就会把毫秒的末位折到下一行。字体 fallback 更宽时列跟着撑开 */
.g-log-time {
  flex: none;
  min-width: 12ch;
  color: var(--g-text-dim);
  white-space: nowrap;
}

.g-log-level {
  flex: none;
  /* trace / debug / error / fatal 都是 5 个字符 */
  min-width: 5ch;
  text-transform: uppercase;
  white-space: nowrap;
  opacity: 0.85;
}

.g-log-text {
  flex: 1;
  min-width: 0;
}

/* 级别配色跟 ANSI 色板同源（终端里 INFO 也是绿的），带 ANSI 的正文由行内样式覆盖 */
.is-trace .g-log-level {
  color: var(--g-text-dim);
}

.is-debug .g-log-level {
  color: var(--g-ansi-blue);
}

.is-trace .g-log-text,
.is-debug .g-log-text {
  color: var(--g-text-sub);
}

.is-info .g-log-level {
  color: var(--g-ansi-green);
}

.is-command .g-log-level {
  color: var(--g-ansi-cyan);
}

.is-mark .g-log-level {
  color: var(--g-ansi-magenta);
}

.is-warn .g-log-level,
.is-warn .g-log-text {
  color: var(--g-ansi-yellow);
}

.is-error .g-log-level,
.is-error .g-log-text,
.is-fatal .g-log-level,
.is-fatal .g-log-text {
  color: var(--g-ansi-red);
}

.g-log-foot {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 8px;
  color: var(--g-text-sub);
  font-size: 12px;
}

.g-log-dim {
  color: var(--g-text-dim);
}

/* 清理设置弹窗：label 在上、控件在下，窄屏也不会被挤成竖排文字 */
.g-clean {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.g-clean-desc,
.g-clean-hint {
  margin: 0;
  color: var(--g-text-sub);
  font-size: 12px;
}

.g-clean-hint {
  margin: -2px 0 6px;
  color: var(--g-text-dim);
}

.g-clean-stat {
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--g-bg-soft);
  color: var(--g-text-sub);
  font-size: 12px;
  line-height: 1.7;
}

.g-clean-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 6px;
}

.g-clean-label {
  color: var(--g-text-sub);
  font-size: 12px;
}
</style>
