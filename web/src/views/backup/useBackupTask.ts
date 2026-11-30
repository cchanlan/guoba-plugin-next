import { computed, onUnmounted, ref } from 'vue'
import { apiBackupCancel, apiBackupTask, type BackupLog, type BackupTask } from '@/api'

/**
 * 备份 / 还原任务的轮询。
 *
 * 后端同一时刻只允许一个任务，所以状态放在模块作用域里做单例 —— 新建 Tab 和还原 Tab
 * 看到的是同一份进度，刷新页面也能接着看（进来先 refresh 一次）。
 */

const INTERVAL = 1000

const task = ref<BackupTask | null>(null)
const logs = ref<BackupLog[]>([])
/** 已拿到的最大日志 seq，后端只回比它新的 */
let cursor = -1
let timer: number | undefined
let pulling = false
let requestSeq = 0
/** 有几个组件在用，都卸载了就停轮询 */
let refs = 0

async function pull() {
  if (pulling) return
  pulling = true
  const seq = ++requestSeq
  try {
    let data = await apiBackupTask(cursor)
    if (seq !== requestSeq) return
    if (data.task?.id && task.value?.id !== data.task.id && cursor >= 0) data = await apiBackupTask(-1)
    if (seq !== requestSeq) return
    if (data.task?.id !== task.value?.id) logs.value = []
    task.value = data.task
    if (data.logs?.length) logs.value = [...logs.value, ...data.logs].slice(-2000)
    cursor = data.cursor ?? cursor
    if (!data.task || data.task.done) stop()
  } catch {
    // 暂时断网时保留状态，下轮自动重试，不把仍在服务器运行的任务卡成静止。
  } finally {
    if (seq === requestSeq) pulling = false
  }
}

function start() {
  stop()
  timer = window.setInterval(pull, INTERVAL)
}

function stop() {
  if (timer) window.clearInterval(timer)
  timer = undefined
}

export function useBackupTask() {
  refs++
  onUnmounted(() => {
    refs--
    if (refs <= 0) stop()
  })

  /** 进页面时拉一次：可能有别的浏览器标签或定时任务正在跑 */
  async function refresh() {
    requestSeq++
    pulling = false
    cursor = -1
    logs.value = []
    start()
    await pull()
  }

  /** create / restore 接口返回的就是任务初态，直接接上 */
  function begin(res: { task: BackupTask | null; logs: BackupLog[]; cursor: number }) {
    requestSeq++
    pulling = false
    logs.value = (res.logs ?? []).slice(-2000)
    cursor = res.cursor ?? -1
    task.value = res.task
    start()
  }

  async function cancel() {
    await apiBackupCancel()
    await pull()
  }

  const running = computed(() => !!task.value && !task.value.done)

  /** 进度百分比，total 还没算出来时按 0 */
  const percent = computed(() => {
    const t = task.value
    if (!t) return 0
    if (t.done) return t.phase === 'done' ? 100 : 0
    if (!t.total) return 0
    return Math.min(99, Math.floor((t.current / t.total) * 100))
  })

  return { task, logs, running, percent, refresh, begin, cancel, pull }
}
