import {spawn} from 'node:child_process'
import {gitArgs} from './backupDiscover.js'

export const DEFAULT_GITHUB_PROXIES = [
  'https://github.akams.cn/', 'https://ghfast.top/', 'https://gh-proxy.com/',
  'https://ghproxy.net/', 'https://github.moeyy.xyz/', 'https://hub.gitmirror.com/',
]
const MODES = new Set(['auto', 'manual', 'direct'])
const TIMEOUT = 6000
const TTL = 5 * 60 * 1000
const PROBE_REPO = 'https://github.com/octocat/Hello-World.git'

/** 只接受 HTTP(S) 前缀，不接受凭证、参数或已经套好的仓库地址。 */
export function normalizeProxyPrefix(value) {
  const s = String(value ?? '').trim()
  if (!s) return ''
  let u
  try { u = new URL(s) } catch { throw new Error('反代地址格式不正确，请填写完整的 http:// 或 https:// 地址') }
  if (!['http:', 'https:'].includes(u.protocol) || !u.hostname || u.username || u.password
      || u.search || u.hash || /https?:\/\//i.test(u.pathname) || u.hostname.toLowerCase() === 'github.com') {
    throw new Error('反代需填写 HTTP(S) 前缀地址，不能包含账号密码、查询参数或 GitHub 仓库地址')
  }
  return u.href.endsWith('/') ? u.href : `${u.href}/`
}

export function normalizeProxySettings(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('GitHub 反代配置格式不正确')
  const mode = value.mode ?? 'auto'
  if (!MODES.has(mode)) throw new Error('请选择自动测速、手动指定或直连模式')
  const url = normalizeProxyPrefix(value.url)
  const input = value.candidates ?? DEFAULT_GITHUB_PROXIES
  const list = typeof input === 'string' ? input.split(/\r?\n/) : input
  if (!Array.isArray(list) || list.length > 20) throw new Error('反代候选最多填写 20 条，每行一个地址')
  const candidates = [...new Set(list.map(normalizeProxyPrefix).filter(Boolean))]
  if (mode === 'manual' && !url) throw new Error('手动指定模式请填写或选择反代地址；不使用反代请选择直连')
  return {mode, url, candidates}
}

/** 旧安装反代和旧还原候选只作为迁移来源；新配置一旦保存就只读新字段。 */
export function readProxySettings(raw = {}) {
  if (raw.base?.githubProxy != null) return normalizeProxySettings(raw.base.githubProxy)
  const url = raw.base?.githubProxyUrl || ''
  return normalizeProxySettings({
    mode: raw.base?.githubReverseProxy && url ? 'manual' : 'auto', url,
    candidates: raw.backup?.githubProxies ?? DEFAULT_GITHUB_PROXIES,
  })
}

export function isGithubRepo(repo) {
  try { return new URL(repo).hostname.toLowerCase() === 'github.com' } catch { return false }
}

export function applyGithubProxy(repo, prefix = '') {
  return prefix && isGithubRepo(repo) ? `${normalizeProxyPrefix(prefix)}${repo}` : repo
}

function killProcessTree(proc) {
  if (!proc?.pid) return
  if (process.platform === 'win32') {
    const killer = spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], {windowsHide: true, stdio: 'ignore'})
    killer.on('error', () => { try { proc.kill() } catch {} })
  } else {
    try { process.kill(-proc.pid, 'SIGKILL') } catch { try { proc.kill('SIGKILL') } catch {} }
  }
}

/** 使用真实 git 协议探测，避免首页能访问但不能 clone 的反代被判为可用。 */
export function probeGithubProxy(prefix, {root, onSpawn, onFinish} = {}) {
  return new Promise((resolve) => {
    const started = Date.now()
    let settled = false
    let out = ''
    let timer
    let proc
    const done = (ok, reason = '') => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      onFinish?.(proc)
      resolve({prefix, ok, ms: ok ? Date.now() - started : null, reason: ok ? '' : reason})
    }
    try {
      proc = spawn('git', gitArgs('ls-remote', '--heads', `${prefix}${PROBE_REPO}`), {
        cwd: root, windowsHide: true, detached: process.platform !== 'win32',
        env: {...process.env, GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: 'echo'},
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch { done(false, '无法启动 Git，请检查是否已安装'); return }
    onSpawn?.(proc)
    proc.stdout.on('data', (b) => { if (out.length < 8192) out += b })
    // 持续排空 stderr，但不要把内部网络地址、堆栈或原始凭证发给前端。
    proc.stderr.on('data', () => {})
    proc.on('error', () => done(false, '无法启动 Git，请检查是否已安装'))
    proc.on('close', (code) => done(code === 0 && out.includes('refs/heads/'), '连接失败或不支持 Git 克隆'))
    timer = setTimeout(() => {
      killProcessTree(proc)
      // 不等后代进程关闭管道，严格限制 HTTP 测速等待时间。
      proc.stdout.destroy(); proc.stderr.destroy()
      done(false, '超时（6 秒）')
    }, TIMEOUT)
  })
}

/** 安装与还原共用，配置变化立即失效；实时测速无条件重测，不拿缓存冒充。 */
export class GithubProxyManager {
  constructor({root, probe = probeGithubProxy, now = Date.now} = {}) {
    this.root = root; this.probe = probe; this.now = now
    this.cache = null; this.active = null
  }

  async test(settings, hooks = {}) {
    const normalized = normalizeProxySettings(settings)
    const prefixes = [...new Set(['', ...normalized.candidates, normalized.url].filter((p) => p !== undefined))]
    const key = JSON.stringify(prefixes)
    if (this.active) {
      if (this.active.key === key) return this.active.promise
      throw new Error('正在测试其他线路，请稍后重试')
    }
    const promise = (async () => {
      const results = new Array(prefixes.length)
      let next = 0
      const worker = async () => {
        while (next < prefixes.length) {
          const i = next++
          results[i] = await this.probe(prefixes[i], {root: this.root, ...hooks})
        }
      }
      await Promise.all(Array.from({length: Math.min(4, prefixes.length)}, worker))
      results.sort((a, b) => Number(b.ok) - Number(a.ok) || (a.ms ?? Infinity) - (b.ms ?? Infinity))
      const report = {testedAt: new Date(this.now()).toISOString(), results}
      this.cache = {key, report, at: this.now()}
      return report
    })()
    this.active = {key, promise}
    try { return await promise } finally { this.active = null }
  }

  async choose(settings, remotes, hooks = {}) {
    const s = normalizeProxySettings(settings)
    if (!remotes.some(isGithubRepo)) return ''
    const log = hooks.log ?? (() => {})
    if (s.mode === 'direct') { log('GitHub 线路：直连（插件配置）'); return '' }
    if (s.mode === 'manual') { log(`GitHub 线路：${s.url}（手动指定）`); return s.url }
    const key = JSON.stringify([...new Set(['', ...s.candidates, s.url])])
    const cached = this.cache?.key === key && this.now() - this.cache.at < TTL
    log(cached ? '沿用 5 分钟内的 GitHub 测速结果' : '按插件配置自动测试 GitHub 线路')
    const report = cached ? this.cache.report : await this.test(s, hooks)
    for (const r of report.results) log(`${r.prefix || '直连'}：${r.ok ? `${r.ms} ms` : r.reason}`)
    const best = report.results.find((r) => r.ok)
    log(best ? `选用线路：${best.prefix || '直连'}（${best.ms} ms）` : '所有线路暂不可用，按直连尝试；可去插件配置实时测速或手动指定反代')
    return best?.prefix ?? ''
  }
}
