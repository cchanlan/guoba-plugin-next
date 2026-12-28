import { del, get, post, put, upload, type UploadOptions, type RequestOptions } from './request'
import { API_BASE } from '@/utils/env'
import type { DeviceCredential } from '@/utils/device'
import type { ThemePayload, ThemeSettings } from '@/theme/config'
import type {
  ConfigTab,
  FsTreeNode,
  HomeData,
  LoginUser,
  LoginStatus,
  LoginSecurity,
  MenuItem,
  MsgStat,
  PluginItem,
  SystemStatus,
} from '@/types'
import { StringifyOptions } from 'node:querystring'

/* ---------------- 登录 / 用户 ---------------- */

export const apiGetLoginStatus = () => get<LoginStatus>('/login/status', undefined, { showError: false })

export const apiLogin = (body: { username: string; password: string; captcha?: string }) =>
  post<{ token: string; device?: DeviceCredential }>('/login', body, { showError: false })

export const apiRequestLoginCaptcha = () =>
  post<{ pushed?: number; expire?: number }>('/login/captcha/request', {}, { showError: false })

export const apiGetLoginSecurity = () => get<LoginSecurity>('/login/security')

/** 可选的「安全通知接收人」列表（都是真实主人） */
export interface MasterUser {
  userId: string
  botId: string | null
}

export const apiGetMasterList = () => get<MasterUser[]>('/login/security/masters')

/**
 * 设置安全通知接收人：
 * 冻结/重置通知、登录验证码、#锅巴解冻 / #锅巴重置密码 都只认他。
 */
export const apiSetSecurityMaster = (body: { currentPassword: string; userId: string }) =>
  put<LoginSecurity>('/login/security/security-master', body, { showSuccess: true })

export const apiSetLoginCredentials = (body: { username: string; password: string; currentPassword?: string }) =>
  put<LoginSecurity & { device?: DeviceCredential }>('/login/security/credentials', body, { showSuccess: true })

export const apiRevokeTrustedIp = (ip: string) => del<LoginSecurity>(`/login/security/trusted-ips/${encodeURIComponent(ip)}`)

export const apiClearTrustedIps = () => del<LoginSecurity>('/login/security/trusted-ips')

/** 手动添加可信 IP；IP 已存在时只更新备注 */
export const apiAddTrustedIp = (ip: string, note?: string) =>
  post<LoginSecurity>('/login/security/trusted-ips', { ip, note }, { showSuccess: true })

/** 撤销一台可信设备，那台下次登录就得重新走验证码 */
export const apiRevokeTrustedDevice = (id: string) =>
  del<LoginSecurity>(`/login/security/trusted-devices/${encodeURIComponent(id)}`)

export const apiClearTrustedDevices = () => del<LoginSecurity>('/login/security/trusted-devices')

/**
 * 请求登录验证码：后端打印到控制台，同时私聊发给主人。
 * pushed 为收到私聊的主人数量，0 表示只能去控制台看。
 */
export const apiRequestLoginCode = () =>
  post<{ pushed?: number }>('/login/code/request', {})

/** 用控制台验证码换 token（仅未设置账号密码时可用） */
export const apiCheckLoginCode = (code: string) =>
  post<{ token: string }>('/login/code/check', { code }, { showError: false })

export const apiLogout = (token: string) =>
  post('/logout', { token }, { showError: false })

export const apiGetLoginUser = () => get<LoginUser>('/user/getLoginUser')

export const apiGetPermCode = () =>
  get<{ permCode: string[]; liteToken: string }>('/getPermCode')

export const apiGetMenuList = () => get<MenuItem[]>('/getMenuList')

/* ---------------- 冻结状态 ---------------- */

export interface FrozenStatus {
  frozen: boolean
  reason: string
  at: number
}

/** 公开接口：冻结时前端靠它显示冻结页并轮询是否已解冻 */
export const apiGetFrozenStatus = () =>
  get<FrozenStatus>('/frozen/status', undefined, { showError: false })

/* ---------------- 二级密码 ---------------- */
export interface GateStatus {
  /** 是否已设置二级密码 */
  configured: boolean
  /** 当前浏览器会话是否已解锁 */
  unlocked: boolean
  /** 旧版按 IP 锁定字段：当前恒为 false，保留兼容 */
  locked: boolean
  /** 锁定剩余秒数（旧字段，当前恒为 0） */
  lockSeconds: number
  /** 来源 IP 在可信 IP 列表里 */
  ipTrusted?: boolean
  /** 当前浏览器持有有效的可信设备凭证 */
  deviceTrusted?: boolean
  /** 上面两者之一命中：只有可信来源才允许「记住这台设备」 */
  trusted?: boolean
}

export const apiGetGateStatus = () =>
  get<GateStatus>('/gate/status', undefined, { showError: false })

export const apiGateUnlock = (password: string, remember = false) =>
  post<{ gateToken: string; remember?: boolean; ttl?: number }>(
    '/gate/unlock',
    { password, remember },
    { showError: false },
  )

export const apiSetGatePassword = (body: { currentPassword: string; password: string }) =>
  put<GateStatus>('/gate/password', body, { showSuccess: true })

/** 忘记二级密码：用登录密码重置（登录密码错误同样计入冻结次数） */
export const apiResetGatePassword = (body: { loginPassword: string; password: string }) =>
  post<GateStatus>('/gate/reset', body)

export const apiClearGatePassword = (currentPassword: string) =>
  del<GateStatus>('/gate/password', { currentPassword }, { showSuccess: true })

/* ---------------- 首页 ---------------- */

export const apiGetHomeData = () => get<HomeData>('/home/data')

/** 系统状态。轮询调用，失败不弹提示，避免断网时刷屏 */
export const apiGetSystemStatus = () =>
  get<SystemStatus>('/home/status', undefined, { showError: false })

/** 消息统计，days 为趋势天数（后端限制 1-30） */
export const apiGetMsgStat = (days = 7) =>
  get<MsgStat>('/home/msg-stat', { days }, { showError: false })

export const apiGetCityWeather = () =>
  get<{ weather: any }>('/helper/city_weather', undefined, { showError: false })

/** 当前配置的天气城市 */
export const apiGetCity = () => get<{ city: string }>('/helper/city')

/** 全部可选城市名，量大但只在打开选择器时拉一次 */
export const apiGetCityOptions = () => get<string[]>('/helper/city/options')

/** 切换天气城市 */
export const apiSetCity = (city: string) => post<{ city: string }>('/helper/city', { city })

/**
 * 随机角色图片地址（装了 miao-plugin 才有素材，否则后端回落到内置图）。
 * 该接口直接返回图片文件，token 走 query。
 */
export function homeRandomImageUrl(token: string, ts?: number) {
  const q = new URLSearchParams({ token })
  if (ts) q.set('_t', String(ts))
  return `${API_BASE}/home/random-image?${q.toString()}`
}

/* ---------------- 配置管理 ---------------- */

export const apiGetConfigTabs = () => get<ConfigTab[]>('/config/tabs')

export const apiGetConfigData = (key: string) => get<any>('/config/data', { key })

export const apiSetConfigData = (key: string, data: any) =>
  post('/config/data', { key, data }, { showSuccess: true })

export const apiRemoveCardForm = (formKey: string, cardKey: string) =>
  del('/config/card-Form', { formKey, cardKey }, { showSuccess: true })

/* ---------------- 插件 ---------------- */

export const apiGetPlugins = (force = false, remote = true) =>
  get<PluginItem[]>('/plugin/list', { force, remote })

export const apiGetPluginReadme = (link: string, force = false) =>
  get<string>('/plugin/readme', { link, force })

export const apiInstallPlugin = (body: {
  link: string
  autoRestart?: boolean
  autoNpmInstall?: boolean
}) => put<any>('/plugin/install', body, { showSuccess: true })

export const apiUninstallPlugin = (body: { name: string; autoRestart?: boolean }) =>
  put<any>('/plugin/uninstall', body, { showSuccess: true })

/* ---------------- 插件更新 ---------------- */

/** git log 里的一条提交 */
export interface GitCommit {
  hash: string
  author: string
  date: string
  subject: string
}

/**
 * 一个插件的 git 状态。
 * behind 是**上次 fetch 时**的数据，所以页面上要连 lastFetchAt 一起看。
 */
export interface PluginGitInfo {
  name: string
  isRepo: boolean
  branch: string
  detached: boolean
  commit: string
  shortCommit: string
  upstream: string
  remote: string
  remoteUrl: string
  ahead: number
  behind: number
  dirty: boolean
  changed: { code: string; file: string }[]
  untracked: string[]
  /** false 时看 reason，里面写了为什么不能更新 */
  updatable: boolean
  reason: string
  /** 上次 fetch 的时间戳（毫秒），0 = 从没检查过 */
  lastFetchAt: number
  canRollback: boolean
  /** 当前 HEAD 那条提交，用来在卡片上显示「装的是哪一版」 */
  lastCommit: GitCommit | null
  /** 检查更新后才有：落后的那些提交 */
  commits?: GitCommit[]
  checked?: boolean
  error?: string
}

/** 一个插件的更新日志（本地历史 + 待更新的提交），选版本回滚就从这里挑 */
export interface PluginGitLog extends PluginGitInfo {
  /** 从 HEAD 往回数的提交历史，第一条就是当前版本 */
  commits: GitCommit[]
  /** 上次检查时拉到、还没更新上来的提交 */
  pending: GitCommit[]
  /** 一键退回的目标：上次更新（或回滚）之前待在哪个提交上 */
  rollbackTo: { commit: string; short: string; at: number; via: 'update' | 'rollback' } | null
}

/** 更新单个插件的结果 */
export interface PluginUpdateResult {
  name: string
  status: 'updated' | 'up-to-date' | 'skipped' | 'failed'
  reason: string
  from: string
  to: string
  commits: GitCommit[]
  deps: { ran: boolean; ok: boolean; reason: string } | null
  /** 暂存的改动最后是放回去了（restored）还是留在 stash 里（kept） */
  stash: '' | 'restored' | 'kept'
}

export interface PluginUpdateTask {
  id: string
  type: 'check' | 'update'
  mode: string
  current: number
  total: number
  done: boolean
  error: string
  canceled?: boolean
  result: {
    items: (PluginGitInfo & PluginUpdateResult)[]
    checkedAt?: number
    restarted?: boolean
    restartSkipped?: boolean
  } | null
  startAt: number
  endAt: number
}

export interface PluginUpdateTaskState {
  task: PluginUpdateTask | null
  logs: { seq: number; level: string; text: string }[]
  cursor: number
}

/** 插件的 git 状态列表，不联网 */
export const apiPluginGitList = () => get<PluginGitInfo[]>('/plugin/update/list')

/** 起检查更新任务（联网 fetch），进度靠 apiPluginUpdateTask 轮询 */
export const apiPluginUpdateCheck = (names?: string[]) =>
  post<PluginUpdateTaskState>('/plugin/update/check', { names })

/** 起更新任务 */
export const apiPluginUpdateRun = (body: {
  previewToken: string
}) => post<PluginUpdateTaskState>('/plugin/update/run', body)

/** 任务状态 + 增量日志 */
export const apiPluginUpdateTask = (cursor?: number) =>
  get<PluginUpdateTaskState>('/plugin/update/task', { cursor }, { showError: false })

export const apiPluginUpdateCancel = () =>
  post<PluginUpdateTaskState>('/plugin/update/cancel', {})

/** 一个插件的更新日志，不联网（待更新那段是上次检查的结果） */
export const apiPluginGitLog = (name: string, limit = 50) =>
  get<PluginGitLog>('/plugin/update/log', { name, limit })

/** 回滚：不带 commit 就退回上次更新前，带了就去指定的那个版本 */
export const apiPluginUpdateRollback = (body: {
  name: string
  commit?: string
  discardLocal?: boolean
}) => post<{ name: string; commit: string; from: string; back: boolean }>(
  '/plugin/update/rollback', body, { showSuccess: true },
)

/** 一个 git remote 的配置（对应 .git/config 里的 remote.<name>.*） */
export interface PluginRemote {
  name: string
  /** 第一条拉取地址（fetch 用它），编辑框显示的是真值 */
  url: string
  /** 全部拉取地址；第 2 条起是备用，git 不会自动切过去。展示用，可能已打码 */
  urls: string[]
  /** fetch refspec，例如 +refs/heads/*:refs/remotes/origin/* */
  fetch: string[]
  /** 单独配的推送地址（remote set-url --add --push），没有就是空数组 */
  pushurl: string[]
}

/** 一个插件的全部 remote */
export interface PluginRemotes {
  name: string
  branch: string
  detached: boolean
  /** 当前分支上游挂在哪个 remote 上 */
  remote: string
  remotes: PluginRemote[]
}

/** 插件的 remote 列表，不联网 */
export const apiPluginRemotes = (name: string) =>
  get<PluginRemotes>('/plugin/update/remotes', { name })

/** 改一个 remote 的仓库地址 */
export const apiPluginSetRemote = (body: { name: string; remote: string; url: string }) =>
  post<{ name: string; remote: string; url: string }>('/plugin/update/remote', body, {
    showSuccess: true,
  })

/** 新增一个 remote */
export const apiPluginAddRemote = (body: { name: string; remote: string; url: string }) =>
  post<{ name: string; remote: string; url: string }>('/plugin/update/remote/add', body, {
    showSuccess: true,
  })

/** 删除一个 remote */
export const apiPluginRemoveRemote = (body: { name: string; remote: string }) =>
  post<{ name: string; remote: string; wasUpstream: boolean }>('/plugin/update/remote/remove', body, {
    showSuccess: true,
  })

/** 给 remote 追加一条推送地址（可以带账号令牌） */
export const apiPluginAddPushUrl = (body: { name: string; remote: string; url: string }) =>
  post<{ name: string; remote: string; url: string }>('/plugin/update/remote/pushurl/add', body, {
    showSuccess: true,
  })

/** 按序号删掉一条推送地址 */
export const apiPluginRemovePushUrl = (body: { name: string; remote: string; index: number }) =>
  post<{ name: string; remote: string; removed: string }>(
    '/plugin/update/remote/pushurl/remove', body, { showSuccess: true },
  )

/** 给 remote 追加一条备用拉取地址（git fetch 仍然只用第一条） */
export const apiPluginAddFetchUrl = (body: { name: string; remote: string; url: string }) =>
  post<{ name: string; remote: string; url: string }>('/plugin/update/remote/url/add', body, {
    showSuccess: true,
  })

/** 按序号删掉一条备用拉取地址（第一条不给删） */
export const apiPluginRemoveFetchUrl = (body: { name: string; remote: string; index: number }) =>
  post<{ name: string; remote: string; removed: string }>(
    '/plugin/update/remote/url/remove', body, { showSuccess: true },
  )

export const apiGetPluginConfig = (pluginName: string) =>
  get<any>(`/plugin/s/${encodeURIComponent(pluginName)}/config`)

export const apiSetPluginConfig = (pluginName: string, data: any) =>
  put(`/plugin/s/${encodeURIComponent(pluginName)}/config`, data, { showSuccess: true })

export const apiDoPluginAction = (
  pluginName: string,
  action: string,
  args?: any,
  options?: RequestOptions,
) =>
  post<any>(
    `/plugin/do/${encodeURIComponent(pluginName)}/action`,
    { action, args },
    { showSuccess: true, ...options },
  )

/* ---------------- 系统 ---------------- */

export const apiRestartBot = () => post('/bot/restart', {}, { showSuccess: true })

export const apiRestartGuoba = () => post('/sys/restart-guoba', {}, { showSuccess: true })

export const apiGetFsTreeRoot = () => get<FsTreeNode[]>('/sys/fs/tree/root')

export const apiGetFsTreeChildren = (path: string) =>
  get<FsTreeNode[]>('/sys/fs/tree/children', { path })

export const apiCreateDir = (path: string, name: string) =>
  put('/sys/fs/create-dir', { path, name }, { showSuccess: true })

/* ---------------- 外观主题 ---------------- */

/**
 * 面板外观主题，存在 config/application.yaml 的 theme 段，首屏由 preload 注入。
 */
export const apiGetTheme = () =>
  get<Partial<ThemeSettings>>('/theme', undefined, { showError: false })

export const apiSaveTheme = (body: ThemePayload) => put<Partial<ThemeSettings>>('/theme', body)

/**
 * 上传自定义背景图
 */
export const apiUploadThemeBackground = (formData: FormData) =>
  post<{ name: string }>('/theme/background', formData)

/* ---------------- QQ 好友 / 群 ---------------- */

export interface PageQuery {
  pageNo?: number
  pageSize?: number
  [key: string]: any
}

export const apiQueryFriendList = (params: PageQuery) =>
  get<any>('/oicq/friend/list', params)

export const apiQueryGroupList = (params: PageQuery) =>
  get<any>('/oicq/group/list', params)

/** 在线账号，账号管理页按它过滤好友 / 群列表（字段同沙盒的 SandboxBot） */
export const apiQueryBots = () => get<SandboxBot[]>('/oicq/bots')

export const apiPickUser = (qq: string | number) => get<any>('/oicq/pick/user', { qq })

export const apiPickGroup = (groupId: string | number) =>
  get<any>('/oicq/pick/group', { groupId })

/** 删除好友，不可逆 */
export const apiDeleteFriend = (body: { userId: string | number; botId?: string | number }) =>
  del<{ userId: number }>('/oicq/friend', body, { showSuccess: true })

/* ---------------- 群发 ---------------- */

export interface BroadcastTarget {
  id: string | number
  botId?: string | number
  /** 只用于失败列表里显示，服务端不据此发送 */
  name?: string
}

/** 群发任务进度，字段见 server/service/both/OicqService.js */
export interface BroadcastTask {
  id: string
  type: 'friend' | 'group'
  msg: string
  interval: number
  total: number
  sent: number
  failed: number
  status: 'running' | 'done' | 'canceled'
  startAt: number
  endAt: number | null
  errors: Array<{ id: number | string; name: string; error: string }>
}

/** 起一个群发任务，立刻返回任务信息，发送在后台按 interval 逐个进行 */
export const apiStartBroadcast = (body: {
  type: 'friend' | 'group'
  targets: BroadcastTarget[]
  msg: string
  interval?: number
}) => post<BroadcastTask>('/oicq/broadcast', body)

/** 查询群发进度 */
export const apiGetBroadcast = (taskId: string) =>
  get<BroadcastTask>(`/oicq/broadcast/${taskId}`)

/** 停止群发，已发出的收不回来 */
export const apiCancelBroadcast = (taskId: string) =>
  post<BroadcastTask>(`/oicq/broadcast/${taskId}/cancel`)

/** 退出群聊，isDismiss 为解散群（仅群主可用），不可逆 */
export const apiQuitGroup = (body: {
  groupId: string | number
  isDismiss?: boolean
  botId?: string | number
}) => del<{ groupId: number; isDismiss: boolean }>('/oicq/group', body, { showSuccess: true })

/* ---------------- 插件自定义页面 ---------------- */

/** 已注册的自定义页面，字段见 server/service/both/CustomPageService.js */
export interface CustomPage {
  id: string
  /** plugin：插件 guoba/ 目录提供；store：在面板里建的，可编辑 */
  source: 'plugin' | 'store'
  /** 来源插件目录名，面板内建页面为空 */
  pluginName: string
  /** 展示用的来源名 */
  label: string
  /** 该页面自定义接口的前缀，不含面板挂载前缀 */
  apiPath: string
  title: string
  icon?: string
  /** 直接注入的 HTML 片段 */
  html?: string
  /** iframe 嵌入的 HTML 文件名，优先级高于 html */
  src?: string
  style?: string
  script?: string
  priority?: number
}

/** 面板内建页面的描述符 */
export interface CustomPageMeta {
  id: string
  title: string
  icon: string
  /** html：注入片段，继承面板样式；frame：iframe 嵌完整 HTML */
  mode: 'html' | 'frame'
  priority: number
}

/** 面板内建页面的完整内容，编辑器用 */
export interface CustomPageSource extends CustomPageMeta {
  html: string
  css: string
  js: string
  /** 可选的 api.js，导出 init(ctx) 注册自定义接口 */
  api: string
}

export const apiGetCustomPages = () => get<CustomPage[]>('/custom-page/list')

export const apiGetCustomPage = (id: string) =>
  get<CustomPage>(`/custom-page/detail/${encodeURIComponent(id)}`, undefined, { showError: false })

export const apiReloadCustomPages = () =>
  post<number>('/custom-page/reload', {}, { showSuccess: true })

/** 页面静态资源地址，iframe 与注入的 css/js 都走这里 */
export function customPageAssetUrl(id: string, file: string) {
  return `${API_BASE}/custom-page/asset/${encodeURIComponent(id)}/${encodeURIComponent(file)}`
}

/* -------- 面板内建页面的管理 -------- */

export const apiGetStorePages = () => get<CustomPageMeta[]>('/custom-page/store/list')

export const apiGetStorePage = (id: string) =>
  get<CustomPageSource>(`/custom-page/store/detail/${encodeURIComponent(id)}`)

/** create 为真时是新建，id 撞车会被后端拒掉 */
export const apiSaveStorePage = (body: Partial<CustomPageSource> & { id: string; create?: boolean }) =>
  post<CustomPageMeta>('/custom-page/store/save', body, { showSuccess: true })

export const apiRemoveStorePage = (id: string) =>
  del<boolean>(`/custom-page/store/${encodeURIComponent(id)}`, undefined, { showSuccess: true })

/* -------- 运行日志 -------- */

/** 日志级别，与 log4js 一致 */
export type LogLevel = 'trace' | 'debug' | 'info' | 'command' | 'warn' | 'error' | 'fatal' | 'mark'

export interface LogLine {
  /** 单调递增，前端拿它当增量游标 */
  seq: number
  /** hh:mm:ss.SSS，续行为空 */
  time: string
  level: LogLevel
  text: string
  /** 带 ANSI 颜色码的正文，只有原始日志真带颜色时才有；纯文本一律用 text */
  ansi?: string
  /** 续行（堆栈之类），级别继承自上一行 */
  cont: boolean
}

export interface LogTail {
  lines: LogLine[]
  instance?: string
  reset?: boolean
  /** 下次请求带上它取增量 */
  cursor: number
  /** 本次因超出 limit 被丢掉的行数 */
  truncated: number
  /** 有日志在两次轮询之间被挤出缓冲 */
  missed: boolean
}

export interface LogStatus {
  levels?: { value: string; label: string }[]
  lines: number
  max: number
  cursor: number
  attached: boolean
  source: string
  logFile: string
}

export const apiTailLog = (params: {
  instance?: string
  cursor?: number
  limit?: number
  level?: string
  keyword?: string
}) => get<LogTail>('/log/tail', params, { showError: false })

export const apiLogStatus = () => get<LogStatus>('/log/status', undefined, { showError: false })

export const apiClearLog = () => post<number>('/log/clear', {}, { showSuccess: true })

/** 把日志渲染成图私聊发给主人。图由服务端渲染（跟 #锅巴日志 同一套模板），这里只传行数据 */
export const apiLogSendImage = (body: { lines: LogLine[] }) =>
  post<{ ok: boolean; sent: string[]; fallback?: boolean }>('/log/send-image', body)

/** 日志目录的占用情况 */
export interface LogDirStat {
  /** 日志文件个数 */
  files: number
  /** 合计占用字节 */
  size: number
  /** 已过期（超出保留天数）的文件数 */
  expired: number
  /** 这次清理预计能释放的字节，含要截断的 error.log */
  expiredSize: number
  /** 当前 error.log 的大小 */
  errorLogSize: number
}

/** 日志文件的定时清理设置 */
export interface LogCleanSettings extends LogDirStat {
  enable: boolean
  /** 六位或五位 cron */
  cron: string
  keepDays: number
  /** error.log 超过这个 MB 数就在清理时截断 */
  errorLogMaxMB: number
  /** 配置开着不等于真挂上了定时任务（缺 node-schedule / cron 写错都会失败） */
  scheduled: boolean
  /** 日志目录绝对路径 */
  dir: string
}

export interface LogCleanResult {
  removed: number
  freed: number
  truncated: number
  failed: number
  keepDays: number
  stat: LogDirStat
}

export const apiGetLogClean = () => get<LogCleanSettings>('/log/clean')

export const apiSaveLogClean = (body: {
  enable: boolean
  cron: string
  keepDays: number
  errorLogMaxMB: number
}) => put<LogCleanSettings>('/log/clean', body, { showSuccess: true })

export const apiRunLogClean = () => post<LogCleanResult>('/log/clean/run', {}, { showSuccess: true })

/* ---------------- 数据浏览（Redis / SQLite） ---------------- */

/** Redis key 的类型，与 `TYPE` 命令返回值一致 */
export type RedisKeyType = 'string' | 'list' | 'set' | 'zset' | 'hash' | 'stream' | 'none'

export interface RedisKeyItem {
  key: string
  type: RedisKeyType
  /** -1 永不过期，-2 已过期/不存在 */
  ttl: number
}

export interface RedisScanResult {
  /** 下一轮扫描用的游标，0 表示已扫完 */
  cursor: number
  items: RedisKeyItem[]
}

export interface RedisValue {
  key: string
  type: RedisKeyType
  ttl: number
  value: any
  /** 集合过大时只返回了前若干条 */
  truncated: boolean
}

export interface RedisInfo {
  dbSize: number
  memory: string
}

/**
 * key 的「顶层」：第一个 `:` 之前那一段（整条 key 没有 `:` 就是它自己）。
 * 面板「加载全部」时按它勾选要加载哪几层。
 */
export interface RedisNamespace {
  name: string
  count: number
  /** 是不是 QQBot-Plugin 的消息记录（wind-msg:* 等，一条消息一个 key 的那种） */
  message: boolean
}

export const apiRedisInfo = () =>
  get<RedisInfo>('/data/redis/info', undefined, { showError: false })

/** 当前匹配到的 key 分布在哪些顶层下，各多少条。只回聚合，不带 key 本体 */
export const apiRedisNamespaces = (match: string) =>
  get<RedisNamespace[]>('/data/redis/namespaces', { match })

export const apiRedisScan = (params: {
  cursor?: number
  match?: string
  count?: number
  /** 不加载哪些顶层，逗号分隔，见 RedisNamespace.name */
  exclude?: string
}) => get<RedisScanResult>('/data/redis/scan', params)

export const apiRedisGet = (key: string) => get<RedisValue>('/data/redis/get', { key })

export const apiRedisSet = (body: {
  key: string
  type?: string
  value: any
  ttl?: number
}) => post<RedisValue>('/data/redis/set', body, { showSuccess: true })

export const apiRedisExpire = (key: string, ttl: number) =>
  post<RedisValue>('/data/redis/expire', { key, ttl }, { showSuccess: true })

export const apiRedisCommand = (command: string) =>
  post<{ command: string; reply: any }>('/data/redis/command', { command })

export const apiRedisDel = (keys: string[]) =>
  del<{ deleted: number }>('/data/redis/keys', { keys }, { showSuccess: true })

export interface DbFile {
  /** 绝对路径，后续接口都用它定位 */
  path: string
  /** 相对 Yunzai 根目录的展示名 */
  name: string
  /** 是否为 db.yaml 里配置的主库 */
  primary: boolean
  size: number
  mtime: number
}

export interface DbTable {
  name: string
  type: 'table' | 'view'
  count: number
}

export interface DbColumn {
  name: string
  type: string
  notnull: boolean
  pk: boolean
  defaultValue: any
}

export interface DbRows {
  columns: string[]
  rows: Record<string, any>[]
  total: number
  page: number
  pageSize: number
}

export const apiDbList = () => get<DbFile[]>('/data/db/list')

export const apiDbTables = (path: string) => get<DbTable[]>('/data/db/tables', { path })

export const apiDbColumns = (path: string, table: string) =>
  get<DbColumn[]>('/data/db/columns', { path, table })

export const apiDbRows = (params: {
  path: string
  table: string
  page?: number
  pageSize?: number
  keyword?: string
}) => get<DbRows>('/data/db/rows', params)

/** 执行任意 SQL。SELECT 返回结果集，其余返回受影响行数 */
export const apiDbSql = (path: string, sql: string) =>
  post<{
    type: 'select' | 'exec'
    columns?: string[]
    rows?: Record<string, any>[]
    total?: number
    truncated?: boolean
    affected?: number | null
    elapsed: number
  }>('/data/db/sql', { path, sql })

export const apiDbUpdateRow = (body: {
  path: string
  table: string
  rowid: number
  data: Record<string, any>
}) => post('/data/db/row', body, { showSuccess: true })

export const apiDbDeleteRow = (body: { path: string; table: string; rowid: number }) =>
  del('/data/db/row', body, { showSuccess: true })

/* ---------------- 沙盒 ---------------- */

/**
 * 模拟的目标平台。
 * default 是普通适配器（OneBot 等），按钮与 markdown 段会被忽略；
 * qqbot 假装成 QQ 官方 Bot，这两类段会渲染出来，插件里判断 QQBot 的分支也会走通。
 */
export type SandboxPlatform = 'default' | 'qqbot'

/** 沙盒会话场景。id 全用字符串存，适配器不一定是数字 QQ 号 */
export interface SandboxScene {
  /** 用哪个账号的身份收这条消息，空则取第一个在线账号 */
  selfId: string
  isGroup: boolean
  userId: string
  nickname: string
  groupId: string
  groupName: string
  /** 群名片，空则用昵称 */
  card: string
  isMaster: boolean
  isOwner: boolean
  isAdmin: boolean
  /** 群聊里是否在消息前加一个 at 机器人 */
  atBot: boolean
  platform: SandboxPlatform
}

export interface SandboxBot {
  uin: string
  nickname: string
  adapter: string
  /** QQBot 的 appid，拼 openid 头像要用；其他适配器是空串 */
  appId?: string
}

/** 回复里的一个按钮 */
export interface SandboxButton {
  text: string
  /** 点击即以该文本触发指令 */
  callback?: string
  /** 点击只填进输入框，等用户补完参数再发 */
  input?: string
  link?: string
  /** 官方按钮限定了可点用户，沙盒里不校验，只做标注 */
  limited?: boolean
}

/** 回复里的一个消息段，字段见 server/service/both/SandboxService.js 的 #normalizeMsg */
export interface SandboxSegment {
  type: string
  text?: string
  /** at 的目标 QQ */
  qq?: string
  name?: string
  /** reply 段引用的消息 id */
  id?: string
  /** 图片等资源的取用 id，走 sandboxAssetUrl */
  assetId?: string
  mime?: string
  /** 图片的 sub_type，1 表示表情包（面板里按小图渲染） */
  subType?: number
  /** http 直链资源不落服务端，直接给 url */
  url?: string
  size?: number
  /** 超过大小上限，只报尺寸不留内容 */
  tooLarge?: boolean
  error?: string
  /** 转发消息的子消息 */
  nodes?: Array<{
    nickname: string
    userId: string
    time: number | null
    segments: SandboxSegment[]
  }>
  /** 转发层数超限，未继续展开 */
  truncated?: boolean
  /** 按钮段，一个元素是一行 */
  rows?: SandboxButton[][]
  /** markdown 段的正文 */
  content?: string
  /** markdown 原生模板：正文在 QQ 服务端，本地只有模板 id 与参数，还原不出来 */
  template?: boolean
  /** 当前模拟的平台不渲染这个段（按钮/markdown 发到 OneBot 那边就是被丢掉的） */
  ignored?: boolean
  /** 无法还原的段的原始 JSON */
  raw?: string
}

export interface SandboxReply {
  id: string
  /** 回复是从哪条通道发出来的：reply / friend / group / member */
  via: string
  time: number
  segments: SandboxSegment[]
}

/** 没有回复时的原因 */
export type SandboxBlocked = 'blacklist' | 'onlyReplyAt' | 'noRule' | 'noReply' | null

export interface SandboxResult {
  /** 经预处理后的文本，插件正则匹配的就是这个 */
  msg: string
  /** 命中的插件与方法，形如 `插件名(方法名)` */
  hit: string
  isMaster: boolean
  game: string
  elapsed: number
  blocked: SandboxBlocked
  error: string | null
  replies: SandboxReply[]
}

export interface SandboxRule {
  fnc: string
  reg: string
  event: string
  permission: string
  log: boolean
}

export interface SandboxPlugin {
  /** 插件文件，形如 `example/test.js` */
  key: string
  name: string
  dsc: string
  priority: number
  event: string
  rules: SandboxRule[]
}

export interface SandboxMatch {
  key: string
  name: string
  priority: number
  fnc: string
  reg: string
  permission: string
}

export const apiSandboxDefaults = () =>
  get<{ bots: SandboxBot[]; masterQQ: string[]; scene: SandboxScene }>('/sandbox/defaults')

export const apiSandboxRules = () => get<SandboxPlugin[]>('/sandbox/rules')

/** 只做匹配预览，不执行插件 */
export const apiSandboxMatch = (text: string, isGroup: boolean) =>
  post<{ msg: string; game: string; matched: SandboxMatch[] }>(
    '/sandbox/match',
    { text, isGroup },
    { showError: false },
  )

/**
 * 引用的那条消息。
 *
 * 沙盒的聊天记录只存在浏览器里，服务端不留会话，所以想让插件的 `e.getReply()`
 * 读到内容，就得把被引用气泡的段一起传回去。
 */
export interface SandboxQuote {
  /** 被引用消息的 id，会作为 reply 段的 id 发给插件 */
  id: string
  userId: string
  nickname: string
  time: number
  /** 纯文本摘要，作为被引用消息的 raw_message */
  text: string
  /** 只有 text / image 段会被后端采用 */
  segments: SandboxSegment[]
}

/** 发一条沙盒消息，images 为 dataURL */
export const apiSandboxSend = (body: {
  scene: SandboxScene
  text: string
  images?: string[]
  reply?: SandboxQuote | null
}) => post<SandboxResult>('/sandbox/send', body)

/** 回复里图片/文件的取用地址，token 走 query 以便 <img> 直接引用 */
export function sandboxAssetUrl(assetId: string, token: string) {
  return `${API_BASE}/sandbox/asset/${encodeURIComponent(assetId)}?token=${encodeURIComponent(token)}`
}

/* ---------------- 消息记录 ---------------- */

/**
 * 段结构与沙盒共用一份（server/service/both/model/msgSegment.js），
 * 这里给两个中性别名，公用的 MsgSegment.vue 用它们，读起来不像只服务沙盒。
 */
export type MsgSeg = SandboxSegment
export type MsgBtn = SandboxButton

export type ChatType = 'friend' | 'group'

/**
 * 输入区的档位。normal / raw 是所有适配器都有的，markdown / ark / media
 * 只有 QQ 官方机器人（QQBot-Plugin）认
 */
export type ChatSendMode = 'normal' | 'raw' | 'markdown' | 'ark' | 'media'

/**
 * 引用 / 回复的三种口径，对应后端 `send()` 的 replyTo / replyMsgId / replyEventId。
 *
 * - quote   落到 `message_reference`，QQ 上显示成一条引用，所有适配器都有
 * - msgId   官方机器人的「被动回复」（消息体上带 msg_id），只有 QQBot 有
 * - eventId 同上，带的是 event_id
 */
export type ChatReplyMode = 'quote' | 'msgId' | 'eventId'

/** 面板上「这条要回复谁」的状态，name / text 只用来显示 */
export interface ChatReplyTarget {
  mode: ChatReplyMode
  /** quote / msgId 是 message_id，eventId 是 event_id */
  id: string
  name: string
  text: string
}

/**
 * 输入区交上来的发送参数，页面按 mode 分派：
 * raw 走 /chat/send-raw，其余走 /chat/send 的 multipart（mode 转成后端的 kind）。
 */
export interface ChatSendPayload {
  mode: ChatSendMode
  /** normal / markdown 的正文 */
  text: string
  /** raw 档的段数组 JSON */
  raw: string
  images: File[]
  ats: Array<{ qq: string; name: string }>
  /** ark 档的 `{template_id, kv}` JSON */
  ark: string
  /** media 档选中的文件 */
  files: File[]
  /** QQBot 的「msg_id 回复」勾选状态 */
  useMsgIdReply: boolean
  /** 表情面板选的 QQ 自带表情 id */
  faces: string[]
  /** 表情面板选的收藏 / 自定义表情 */
  emojis: Array<{ kind: 'fav' | 'custom'; url?: string; id?: string }>
}

/** 活跃摘要：会话 key -> 最后一条 + 未读 */
export interface ChatActiveItem {
  /** 秒 */
  lastTime: number
  lastText: string
  unread: number
}

export interface ChatSession extends ChatActiveItem {
  key: string
  botId: string
  type: ChatType
  id: string
  name: string
  /** 群备注（用户自己起的别名，见后端 model/chatPrefs.js）。列表显示时优先用它 */
  note?: string
  /** 后端按适配器算好的头像地址，拼不出来时是空串 */
  avatar?: string
  /** 置顶（面板自己的状态，见后端 model/chatPrefs.js），置顶的排最前 */
  pinned?: boolean
  /** 已被拉黑，列表上给个标记 */
  blacklisted?: boolean
  /** 不是好友的私聊（群临时会话 / 陌生人），由收到过的消息补进列表 */
  temp?: boolean
}

export interface ChatMsg {
  /** 服务端生成的复读定位符，兼容没有平台消息 ID 的记录。 */
  resendId?: string
  /** 实时缓冲里的序号，历史消息没有 */
  seq?: number
  key: string
  botId: string
  type: ChatType
  id: string
  messageId: string
  /**
   * QQBot 事件 id，被动回复（右键「使用本消息 event_id 回复」）要用。
   * 别的适配器没有这个概念，是空串。
   */
  eventId: string
  /** 向上翻页的游标 */
  messageSeq: string
  /** 秒 */
  time: number
  /** bot 自己发的 */
  self: boolean
  /** title 是群头衔，role 是群主 / 管理，二者都可能没有 */
  sender: {
    userId: string
    nickname: string
    card: string
    role: string
    title: string
    /** 后端按适配器算好的头像地址，拼不出来时是空串 */
    avatar?: string
    /** QQBot 才有：不带 `${selfId}:` 前缀的裸 openid */
    openid?: string
    /** QQBot 才有 */
    unionid?: string
  }
  segments: MsgSeg[]
  /** 在面板里撤回过 */
  recalled?: boolean
}

export interface ChatTail {
  messages: ChatMsg[]
  /** 下次带上它取增量 */
  cursor: number
  /** 活跃表版本，变了才会带回 sessions */
  rev: number
  sessions: Record<string, ChatActiveItem> | null
  /** 有消息在两次轮询之间被挤出缓冲 */
  missed: boolean
  unread: number
}

export interface ChatStatus {
  /** 在线账号，多账号时得选一个来发 */
  bots: SandboxBot[]
  messages: number
  max: number
  cursor: number
  rev: number
  /** 消息监听是否挂上了 */
  attached: boolean
  maxImages: number
}

export const apiChatStatus = () => get<ChatStatus>('/chat/status', undefined, { showError: false })

export const apiChatSessions = (params: {
  type: ChatType
  botId?: string
  keyword?: string
  pageNo?: number
  pageSize?: number
}) =>
  get<{
    list: ChatSession[]
    total: number
    pageNo: number
    pageSize: number
    rev: number
    sessions: Record<string, ChatActiveItem>
  }>('/chat/sessions', params)

/**
 * 群信息。
 */
export interface ChatGroupInfo {
  key: string
  botId: string
  id: string
  type: 'group'
  name: string
  avatar: StringifyOptions
  openid: string
  recordedMemberCount: number
  liveMemberCount: number
  maxMemberCount: number
  remark: string
  intro: string
  category: string
  tags: string[]
  liveError: string
  refreshedAt: number
  pinned: boolean
  blacklisted: boolean
}

/**
 * 用户信息（私聊）
 */
export interface ChatUserInfo {
  key: string
  botId: string
  id: string
  type: 'friend'
  name: string
  avatar: string
  openid: string
  unionid: string
  remark: string
  liveError: string
  refreshedAt: number
  pinned: boolean
  blacklisted: boolean
  qqbot: boolean
}

export const apiChatGroupInfo = (params: { botId: string; id: string }) =>
  get<ChatGroupInfo>('/chat/group-info', params, { showError: false })

export const apiChatUserInfo = (params: { botId: string; id: string }) =>
  get<ChatUserInfo>('/chat/user-info', params, { showError: false })

/**
 * 群成员信息：消息记录里点头像的信息卡补的「入群时间」。
 *
 * 消息事件里不带你得单独问适配器，所以只在卡片打开时调，别在消息列表里批量请求。
 */
export interface ChatMemberInfo {
  userId: string
  /** 秒，0 表示取不到 */
  joinTime: number
  /** 个性签名，空串表示取不到或没设置 */
  sign: string
  /** 取不到时的原因，空串表示拿到了 */
  liveError: string
}

export const apiChatMemberInfo = (params: {
  botId: string
  groupId: string
  userId: string
}) => get<ChatMemberInfo>('/chat/member-info', params, { showError: false })

/** 群成员：输入框打 @ 时弹出的昵称索引 */
export interface ChatMember {
  userId: string
  /** 群名片优先，缺了用昵称 */
  name: string
  card: string
  role: string
}

export const apiChatMembers = (params: {
  botId: string
  groupId: string
  keyword?: string
}) => get<{ list: ChatMember[]; total: number }>('/chat/members', params, { showError: false })

/** 刷新群信息：跳过缓存强制问一次适配器，返回的是同一份结构 */
export const apiChatRefreshGroup = (body: { botId: string; id: string }) =>
  post<ChatGroupInfo>('/chat/refresh-group', body)

/**
 * 设置 / 清除群备注。传空串即清除。
 */
export const apiChatNote = (body: { botId: string; id: string; note: string }) =>
  post<{ key: string; note: string; saved: boolean }>('/chat/note', body)

/** 置顶 / 取消置顶。saved 为 false 表示没写进磁盘，重启会丢 */
export const apiChatPin = (body: {
  botId: string
  type: ChatType
  id: string
  pinned: boolean
}) => post<{ key: string; pinned: boolean; saved: boolean }>('/chat/pin', body)

/** 拉黑 / 取消拉黑。note 是「同步到机器人那边」这一步的结果，空串表示不用提示 */
export const apiChatBlacklist = (body: {
  botId: string
  type: ChatType
  id: string
  blacklisted: boolean
}) =>
  post<{
    key: string
    blacklisted: boolean
    saved: boolean
    mirrored: boolean
    note: string
  }>('/chat/blacklist', body)

/** 拉历史消息。seq 为向上翻页的游标，0 取最新 */
export const apiChatHistory = (params: {
  botId: string
  type: ChatType
  id: string
  seq?: string | number
  count?: number
}) =>
  get<{
    /** 适配器不支持拉历史时为 false，只能看面板运行期间的消息 */
    supported: boolean
    messages: ChatMsg[]
    hasMore: boolean
    cursor: number
    /** supported 为 false 时的具体原因（协议端报了什么），没有则用通用文案 */
    note?: string
  }>('/chat/history', params)

/** 实时增量，轮询调用，失败不弹提示 */
export const apiChatTail = (params: { key: string; cursor: number; rev?: number }) =>
  get<ChatTail>('/chat/tail', params, { showError: false })

/** 一条消息的原始数据，四档都是现成的 JSON 文本，拿不到的档位是空串 */
export interface ChatRaw {
  /** 取到了任何一档（前两档现取自 get_msg，失败时退回面板内存里那份） */
  found: boolean
  /** 适配器交给插件的消息段数组 */
  array: string
  /** 协议端上报的原文 */
  raw: string
  /** protobuf 元素，走 Packet-plugin + NapCat 的 send_packet 取 */
  pbElem: string
  /** protobuf 原文，同上 */
  pbRaw: string
  /** pb 两档取不到时的原因，原样显示 */
  pbNote: string
}

export const apiChatRaw = (params: {
  botId: string
  type: ChatType
  id: string
  messageId: string
}) => get<ChatRaw>('/chat/raw', params)

/**
 * 表情面板的一张待发表情。
 *
 * QQ 自带表情用 face 段（前端直接从静态资源里挑 id），收藏与自定义表情都是图片，
 * 通过 `emojis` 交给后端换成字节、带 sub_type=1 发出去。
 */
export interface ChatEmojiPick {
  kind: 'face' | 'fav' | 'custom'
  /** kind=face 时的 face id */
  id?: string
  /** kind=fav 时的图片地址 */
  url?: string
  /** 面板上显示用，face 是名称，其余是图片地址 */
  name?: string
}

/** 用户上传的自定义表情，图片地址见 chatEmojiUrl */
export interface ChatCustomEmoji {
  id: string
  ext: string
  size: number
  at: number
}

export interface ChatEmojiSnapshot {
  /** 收藏表情的图片地址，适配器给什么就用什么 */
  favorites: string[]
  /** 适配器不支持 / 拉取失败时的原因，正常是空串 */
  favoritesError: string
  custom: ChatCustomEmoji[]
}

/** 表情面板数据：收藏 + 自定义。QQ 自带的表情是前端静态资源，不走这里 */
export const apiChatEmoji = (params: { botId: string; refresh?: boolean }) =>
  get<ChatEmojiSnapshot>('/chat/emoji', params, { showError: false })

/** 上传自定义表情，multipart 的 files 字段，一次可以多张 */
export const apiChatEmojiUpload = (fd: FormData) =>
  post<{ added: string[]; custom: ChatCustomEmoji[] }>('/chat/emoji/custom', fd)

export const apiChatEmojiRemove = (id: string) =>
  del<{ removed: string; custom: ChatCustomEmoji[] }>(
    `/chat/emoji/custom/${encodeURIComponent(id)}`,
  )

/**
 * 右键「收藏表情」：把某条消息里的表情收进自定义表情。
 *
 * 段数据由页面一起传：后端的内存缓冲只有 1000 条、重启就清空，
 * 只给 messageId 的话翻几页历史消息就收藏不动了。
 */
export const apiChatEmojiImport = (body: {
  messageId: string
  segments: Array<{ type: string; id?: string; url?: string; assetId?: string; subType?: number }>
}) => post<{ added: string[]; custom: ChatCustomEmoji[] }>('/chat/emoji/custom/from-message', body)

/** 自定义表情图片的取用地址（短期媒体票据，同 chatAssetUrl） */
export function chatEmojiUrl(id: string, ticket: string) {
  const q = new URLSearchParams()
  if (ticket) q.set('ticket', ticket)
  return `${API_BASE}/chat/emoji/custom/${encodeURIComponent(id)}?${q.toString()}`
}

/**
 * 发消息，**会真的发到 QQ 上**。
 *
 * 图片走 multipart 上传（FormData 的 files 字段）。之前是把 base64 塞进 JSON body，
 * 共享 TRSS 端口时 body 解析器是宿主的 express.json（默认 100kb 上限），一张图就 413 了。
 */
export const apiChatSend = (fd: FormData) =>
  post<{ messageId: string; message: ChatMsg | null; cursor: number }>('/chat/send', fd)

/** 发原始消息段数组（JSON 文本） */
export const apiChatSendRaw = (body: {
  botId: string
  type: ChatType
  id: string
  raw: string
}) => post<{ messageId: string; message: ChatMsg | null; cursor: number }>('/chat/send-raw', body)

/** 撤回，只能撤 bot 自己发的且有时限 */
export const apiChatRecall = (body: {
  botId: string
  type: ChatType
  id: string
  messageId: string
}) => post<{ messageId: string }>('/chat/recall', body)

export const apiChatRead = (key: string) =>
  post<{ key: string; rev: number }>('/chat/read', { key }, { showError: false })

/** 戳一戳：群里 pokeMember、私聊 poke，适配器不支持会报错 */
export const apiChatPoke = (body: {
  botId: string
  type: ChatType
  id: string
  userId: string
}) => post<{ ok: boolean }>('/chat/poke', body)

/** 复读：后端按段原样重发（图片/表情不会被降级成文字占位） */
export const apiChatResend = (body: {
  botId: string
  type: ChatType
  id: string
  messageId: string
  resendId?: string
}) => post<{ messageId: string; message: ChatMsg | null; cursor: number }>('/chat/resend', body)

/** 展开合并转发，内容在 QQ 服务端 */
export const apiChatForward = (body: {
  botId: string
  type: ChatType
  id: string
  messageId: string
}) =>
  post<{
    nodes: Array<{ nickname: string; userId: string; time: number | null; segments: MsgSeg[] }>
  }>('/chat/forward', body)

/** 自己发出去的图片的取用地址（用短期媒体票据，不放登录令牌） */
export function chatAssetUrl(assetId: string, ticket: string) {
  const q = new URLSearchParams()
  if (ticket) q.set('ticket', ticket)
  return `${API_BASE}/chat/asset/${encodeURIComponent(assetId)}?${q.toString()}`
}

/** QQ 直链的 rkey 过期后的兜底：交给服务端代拉一次（同样走媒体票据） */
export function chatProxyUrl(url: string, ticket: string) {
  const q = new URLSearchParams({ url })
  if (ticket) q.set('ticket', ticket)
  return `${API_BASE}/chat/proxy?${q.toString()}`
}

/** QQ 语音先由服务端按真实格式转换；票据尚未就绪时不发未认证请求。 */
export function chatAudioUrl(seg: MsgSeg, ticket: string) {
  if (!ticket) return ''
  const url = seg.url ? chatProxyUrl(seg.url, ticket)
    : seg.assetId ? chatAssetUrl(seg.assetId, ticket) : ''
  return url ? `${url}&audio=1` : ''
}

/* ---------------- 文件管理 ---------------- */

/** 目录里的一项。path 用相对 Yunzai 根的路径，根本身是空串 */
export interface FsFile {
  name: string
  isDir: boolean
  size: number
  mtime: number
}

/** 列目录 */
export const apiFileList = (path: string) =>
  get<FsFile[]>('/file/list', { path }, { showError: false })

/** 读文本文件内容 */
export const apiFileRead = (path: string) =>
  get<{ content: string; size: number }>('/file/read', { path })

/** 保存文本文件 */
export const apiFileSave = (body: { path: string; content: string }) =>
  post<{ ok: boolean }>('/file/save', body)

/** 新建文件夹 */
export const apiFileMkdir = (path: string) => post<{ ok: boolean }>('/file/mkdir', { path })

/** 新建文件 */
export const apiFileCreate = (body: { path: string; content?: string }) =>
  post<{ ok: boolean }>('/file/create', body)

/** 重命名 */
export const apiFileRename = (body: { path: string; newName: string }) =>
  post<{ ok: boolean }>('/file/rename', body)

/** 删除（递归） */
export const apiFileDelete = (path: string, recycle?:boolean) => post<{ ok: boolean }>('/file/delete', { path,recycle })

/**
 * 批量删除。逐项删，单项失败不打断整单，
 * 所以返回里既要有删掉的，也要有没删成的（path + 原因）。
 */
export const apiFileDeleteBatch = (paths: string[], recycle?:boolean) =>
  post<{ deleted: string[]; failed: Array<{ path: string; message: string }> }>(
    '/file/delete-batch',
    { paths,recycle },
  )

/** 上传：FormData 带 path 字段 + 文件，走 multipart（同消息记录发图） */
export const apiFileUpload = (fd: FormData, options?: UploadOptions) =>
  upload<{ ok: boolean; saved: string[] }>('/file/upload', fd, options)

/** 下载地址，token 走 query 才能直接写进 <a href> */
/** 文件下载地址（用短期媒体票据，不放登录令牌） */
export function fileDownloadUrl(path: string, ticket: string) {
  const q = new URLSearchParams({ path })
  if (ticket) q.set('ticket', ticket)
  return `${API_BASE}/file/download?${q.toString()}`
}

/** 文件夹占用。partial = 撞上了后端的条目 / 时间上限，数字只是「至少这么多」 */
export interface FsDirSize {
  size: number
  files: number
  dirs: number
  partial: boolean
}

/** 算文件夹占用：要走完整棵子树，大目录会慢，所以只在用户点的时候调 */
export const apiFileDirSize = (path: string) => get<FsDirSize>('/file/dir-size', { path })

/** 文件夹打包 zip 下载的地址，同样把 token 放 query */
export function fileDownloadDirUrl(path: string, ticket: string) {
  const q = new URLSearchParams({ path })
  if (ticket) q.set('ticket', ticket)
  return `${API_BASE}/file/download-dir?${q.toString()}`
}

/* ---------------- 终端 ---------------- */

/** 一行输出。type: cmd = 输入的命令行，out = stdout，err = stderr */
export interface TermLine {
  seq: number
  type: 'cmd' | 'out' | 'err'
  text: string
}

/** 终端会话状态 */
export interface TermStatus {
  shell: string
  cwd: string
  running: boolean
  count: number
  attached: boolean
  /** 真终端风格提示符，如 `root@chan:~/Yunzai# ` */
  prompt: string
  /** security.enableTerminal：关着时只能看状态，不能执行命令 */
  enabled: boolean
}

/** 执行命令，写入 shell 的 stdin */
export const apiTermExec = (cmd: string) =>
  post<{ ok: boolean }>('/term/exec', { cmd }, { showError: false })

/** 增量拉取输出 */
export const apiTermTail = (cursor: number) =>
  get<{ lines: TermLine[]; cursor: number; running: boolean; shell: string; cwd: string; prompt: string }>(
    '/term/tail',
    { cursor },
    { showError: false },
  )

/** 中断当前前台进程（键盘 Ctrl+C 的等价物，pm2 log 这类要靠它退） */
export const apiTermInterrupt = () =>
  post<{ ok: boolean }>('/term/interrupt', {}, { showError: false })

/** 重启 shell 会话 */
export const apiTermRestart = () =>
  post<{ ok: boolean }>('/term/restart', {}, { showError: false })

/** 会话信息 */
export const apiTermStatus = () => get<TermStatus>('/term/status', {}, { showError: false })

/** 开关终端（写回 security.enableTerminal，需二级密码解锁） */
export const apiTermSetEnabled = (enabled: boolean) =>
  post<{ enabled: boolean }>('/term/enabled', { enabled }, { showError: false })

/* ---------------- 备份还原 ---------------- */

/**
 * 一个可备份的条目。
 *
 * `key` 形如 `root|data/PlayerData`、`plugin:miao-plugin|config/cfg`，前后端和 manifest
 * 都用它对齐，定时备份存的也是这个。
 */
export interface BackupEntry {
  key: string
  /** 相对所属目标的路径。非 git 插件是 `.`，表示整个插件目录 */
  rel: string
  /** 这个条目实际要打包的路径（git 把目录展开成多条时会多于一项） */
  paths: string[]
  /** 来源：被 .gitignore 忽略 / 未跟踪 / 跟踪文件被改过 / 仓库自带 / 非 git 插件 */
  kind: 'ignored' | 'untracked' | 'modified' | 'mixed' | 'plain' | 'tracked'
  size: number
  files: number
  /** 体积统计触顶提前结束了，size/files 是下限 */
  truncated: boolean
  /** 默认是否勾选（体积小、不像缓存的才勾） */
  recommended: boolean
}

/** 一个插件的备份信息 */
export interface BackupPlugin {
  name: string
  /** 是不是 git 仓库 */
  git: boolean
  noGit: boolean
  /** 首选的已脱敏仓库地址（不含 token 和反代前缀），兼容旧接口 */
  remote?: string
  /** .git 中筛出的全部 HTTP(S) remote，origin 优先，地址均已脱敏 */
  remotes?: Array<{ name: string; url: string }>
  branch?: string
  commit?: string
  /** 有未提交的改动 */
  dirty?: boolean
  entries: BackupEntry[]
  error?: string
}

export interface BackupScan {
  root: { entries: BackupEntry[]; deleted: string[]; isRepo: boolean }
  plugins: BackupPlugin[]
  limits: {
    RECOMMEND_MAX_SIZE: number
    RECOMMEND_MAX_FILES: number
    DRILL_SIZE: number
    STAT_MAX_FILES: number
    STAT_MAX_BYTES: number
  }
  scannedAt: number
}

/** 服务器上的一个备份包 */
export interface BackupFile {
  name: string
  size: number
  mtime: number
  /** 读取失败的中文提示，详细原因仅记录服务端日志 */
  readError?: string
  /** 清单读取失败时为 null，不能仅据此断言备份包损坏 */
  summary: {
    note: string
    createdAt: string
    entries: number
    plugins: number
    totalSize: number
  } | null
}

/** manifest 里的条目，比扫描结果少了 kind / recommended */
export interface BackupManifestEntry {
  key: string
  target: string
  rel: string
  paths: string[]
  size: number
  files: number
}

/** manifest 里的插件，inspect 时补上本地状态 */
export interface BackupManifestPlugin {
  name: string
  git: boolean
  noGit: boolean
  remote: string
  /** 新包有全部候选；旧包没有这个字段 */
  remotes?: Array<{ name: string; url: string; allowed?: boolean }>
  /** 新包明确记录是否勾选了插件全部条目；旧包缺失时按 false 处理 */
  whole?: boolean
  branch: string
  commit: string
  dirty: boolean
  keys: string[]
  /** 本地已经装了 */
  installed?: boolean
  /** remote 是否过得了 Git 安装白名单，false 则还原时装不了 */
  allowed?: boolean
}

export interface BackupManifest {
  version: number
  createdAt: string
  note: string
  bot: {
    name: string
    version: string
    guobaVersion: string
    node: string
    platform: string
  }
  totalFiles: number
  totalSize: number
  entries: BackupManifestEntry[]
  plugins: BackupManifestPlugin[]
  deleted: string[]
}

export interface BackupInspect {
  name: string
  manifest: BackupManifest
  installed: string[]
}

/** 还原完成后的依赖安装结果 */
export interface BackupDepsResult {
  /** pnpm install 真的跑了（找不到 pnpm 就是 false） */
  ran: boolean
  ok: boolean
  /** 没成功的原因 */
  reason: string
  /** 装完仍然解析不到的：声明在谁的 package.json 里（from 是「根」或插件名） */
  missing: Array<{ name: string; from: string }>
  /** 一条能直接复制的 `pnpm add ... -w` */
  addCmd: string
}

/** 备份 / 还原任务。同一时刻只会有一个 */
export interface BackupTask {
  id: string
  type: 'create' | 'restore'
  phase:
    | 'collecting'
    | 'packing'
    | 'cloning'
    | 'extracting'
    | 'installing'
    | 'done'
    | 'error'
    | 'canceled'
  file: string
  current: number
  total: number
  bytes: number
  totalBytes: number
  done: boolean
  error: string
  /** 定时备份触发的 */
  auto?: boolean
  startAt: number
  endAt: number
  /** 打包完成后是 `{file, size, files}`，还原完成后是下面这堆 */
  result:
    | { file: string; size: number; files: number }
    | {
        /** clone 装上的 */
        cloned: string[]
        /** 每个 clone 成功的插件实际使用的 manifest remote */
        cloneSources: Record<string, { name: string; url: string }>
        /** 包里就是整个插件，直接按文件还原、没走 clone 的 */
        copied: string[]
        skipped: Array<{ name: string; reason: string }>
        failed: Array<{ name: string; reason: string }>
        /** 解压 / 写入失败的文件；有值时旧文件已尽力自动回滚 */
        fileFailures: Array<{ name: string; reason: string }>
        pending: string[]
        restored: number
        /**
         * 还原完仍然没有 `.git` 的 git 插件：它们看着装好了，但没法 git 更新
         * （更新命令会误伤云崽本体的仓库，锅巴已在更新入口挡住）
         */
        noGit?: string[]
        /** 被覆盖的原文件挪去了哪儿（相对 Yunzai 根），空串表示没覆盖任何文件 */
        backupDir: string
        /** 没勾「还原后安装依赖」时是 null */
        deps: BackupDepsResult | null
        /** 每个插件落地后立即执行的依赖安装结果 */
        pluginDeps?: Array<{
          name: string
          ran: boolean
          ok: boolean
          reason: string
          readme: { accepted: string[]; rejected: string[] }
        }>
        /** 依赖没装上，所以没有按勾选去重启 */
        restartSkipped: boolean
      }
    | null
}

export interface BackupLog {
  seq: number
  level: 'info' | 'warn' | 'error' | 'cmd'
  text: string
}

export interface BackupSettings {
  enable: boolean
  cron: string
  keep: number
  keys: string[]
  /** node-schedule 当前确实挂着，不只是配置里 enable=true */
  active?: boolean
  /** 下一次执行时间（ISO），未启用或注册失败时为空 */
  nextAt?: string
}

/** 扫描可备份的条目。force 跳过后端 60 秒缓存 */
export const apiBackupScan = (force = false) =>
  get<BackupScan>('/backup/scan', force ? { force: 'true' } : {})

/** 服务器上已有的备份包，新的在前 */
export const apiBackupList = () => get<BackupFile[]>('/backup/list')

/** 开始打包，返回任务初态；进度靠 apiBackupTask 轮询 */
export const apiBackupCreate = (body: { keys: string[]; note?: string }) =>
  post<{ task: BackupTask | null; logs: BackupLog[]; cursor: number }>('/backup/create', body)

/** 任务状态 + 增量日志。cursor 传上次拿到的值，首次传 -1 拿全量 */
export const apiBackupTask = (cursor: number) =>
  get<{ task: BackupTask | null; logs: BackupLog[]; cursor: number }>(
    '/backup/task',
    { cursor },
    { showError: false },
  )

export const apiBackupCancel = () => post<boolean>('/backup/cancel', {})

/** 还原前预览包内容 */
export const apiBackupInspect = (file: string) => get<BackupInspect>('/backup/inspect', { file })

/** 开始还原，返回任务初态 */
export const apiBackupRestore = (body: {
  previewToken: string
}) => post<{ task: BackupTask | null; logs: BackupLog[]; cursor: number }>('/backup/restore', body)

export const apiBackupRemove = (file: string) => post<boolean>('/backup/remove', { file })

/** 上传外部备份包：FormData 的 files 字段，走 multipart */
export const apiBackupUpload = (fd: FormData, options?: UploadOptions) => upload<string[]>('/backup/upload', fd, options)

export const apiBackupSettings = () => get<BackupSettings>('/backup/settings')

export const apiBackupSaveSettings = (body: BackupSettings) =>
  post<BackupSettings>('/backup/settings', body)

/** 下载地址：URL 里只放短期媒体票据，不放登录令牌 */
export function backupDownloadUrl(file: string, ticket: string) {
  const q = new URLSearchParams({ file })
  if (ticket) q.set('ticket', ticket)
  return `${API_BASE}/backup/download?${q.toString()}`
}

/** 申请媒体票据（scope：backup 只能下载备份，chat 只能读消息图片，file 只能读写文件） */
export const apiCreateMediaTicket = (scope: 'chat' | 'backup' | 'file') =>
  post<{ ticket: string; ttl: number }>('/media-ticket', { scope })

export * from './miao'
export { request, get, post, put, del } from './request'

/* ---------------- GitHub 安装/还原统一反代 ---------------- */
export interface GithubProxySettings {
  mode: 'auto' | 'manual' | 'direct'
  url: string
  candidates: string[]
}
export interface GithubProxyReport {
  testedAt: string
  results: Array<{prefix: string; ok: boolean; ms: number | null; reason: string}>
}
export const apiTestGithubProxy = (settings: GithubProxySettings) =>
  post<GithubProxyReport>('/plugin/update/proxy-test', {settings})

export interface TransferItem {
  id: string; label: string; kind: string; status: string; loaded: number; total: number | null
  speed: number; startAt: number; updatedAt: number; endAt: number; error: string
}
export const apiCreateTransfer = (body: {kind: 'file' | 'dir' | 'backup'; target: string; label: string}) =>
  post<TransferItem>('/transfer/create',body)
export const apiTransferList = () => get<TransferItem[]>('/transfer/list',undefined,{showError:false})
export const apiCancelTransfer = (id: string) => post<boolean>('/transfer/cancel',{id})
export const apiFileContext = () => get<{root: string; separator: string; verified: boolean;recycleBin:{enabled:boolean}}>('/file/context')
export interface PluginInstallState {
  task: null | {id: string; phase: string; done: boolean; error: string; total: number; current: number
    result: {installed: string[]; skipped: Array<{name: string; reason: string}>; failed: Array<{name: string; reason: string}>
      pluginDeps: Array<{name: string; ok: boolean; reason: string}>; deps: null | {ok: boolean; reason: string}; restarted: boolean}}
  logs: Array<{seq: number; text: string; level: string}>
}
export const apiInstallPlugins = (body: {links: string[]; autoNpmInstall: boolean; autoRestart: boolean}) => post<PluginInstallState>('/plugin/install/batch',body)
export const apiPluginInstallTask = () => get<PluginInstallState>('/plugin/install/task',undefined,{showError:false})
export const apiPluginInstallCancel = () => post<boolean>('/plugin/install/cancel')

export const apiClearTransfers = () => post<boolean>('/transfer/clear')
