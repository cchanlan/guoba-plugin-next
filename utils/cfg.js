import fs from 'fs'
import path from 'path'
import lodash from 'lodash'
import {YamlReader} from '#guoba.framework'
import {_paths} from '#guoba.platform'
import {isTRSS} from '#guoba.adapter'
import {randomString} from '#guoba.utils'

/**
 * 首次安装时随机挑一个面板端口。
 * 避开宿主自己占用的端口（共享端口模式下这个值不生效，但换了模式就会生效）。
 */
function pickRandomPort(trssCfg) {
  const hostPort = Number(trssCfg?.server?.port ?? trssCfg?.bot?.port ?? 0)
  for (let i = 0; i < 20; i++) {
    const port = lodash.random(20000, 59999)
    if (port !== hostPort) return port
  }
  return lodash.random(20000, 59999)
}

/** 配置文件 */
class GuobaConfig {
  constructor(options) {
    this.trssCfg = options.trssCfg
    /** 默认配置 */
    this.defSet = {
      path: path.join(_paths.pluginRoot, 'defSet/application.yaml'),
      reader: null,
    }
    /** 用户配置 */
    this.config = {
      path: path.join(_paths.pluginRoot, 'config/application.yaml'),
      reader: null,
    }
    this.initConfig()
  }

  /** 初始化用户配置文件 */
  initConfig() {
    let isInit = false
    if (!fs.existsSync(this.config.path)) {
      isInit = true
      let configDir = path.dirname(this.config.path)
      if (!fs.existsSync(configDir)) {
        fs.mkdirSync(configDir)
      }
      fs.copyFileSync(this.defSet.path, this.config.path)
    }
    try {
      this.defSet.reader = new YamlReader(this.defSet.path, false)
      this.config.reader = new YamlReader(this.config.path, true)
    } catch (error) {
      logger.error(`[Guoba] 配置文件格式错误! `, error)
      throw error
    }
    if (isInit) {
      // 随机生成32位 secret
      this.set('jwt.secret', randomString(32))
      // 端口也随机。写死一个默认端口，等于告诉整个网段「这个端口上就是锅巴」，
      // 别人扫一遍端口段就能把装了这插件的面板全找出来，逐个试密码。
      // 只在首次生成配置时挑一次，之后主人自己改的值不会被覆盖。
      this.set('server.port', pickRandomPort(this.trssCfg))
    }
    // 旧版缺省开启共享端口；仅为已有配置补齐旧值，避免升级后入口意外改变。
    // 新安装直接使用默认配置中的 false，已有的显式设置不覆盖。
    if (!isInit && !this.config.reader.has('server.helloTRSS')) {
      this.set('server.helloTRSS', true)
    }
    // 旧版本配置没有 auth 节点时，仅补齐结构，不覆盖用户已有配置。
    if (!this.config.reader.jsonData.auth || typeof this.config.reader.jsonData.auth !== 'object') {
      this.set('auth', {username: '', passwordHash: '', trustedIps: [], trustedDevices: []})
    } else {
      if (!Array.isArray(this.config.reader.jsonData.auth.trustedIps)) this.set('auth.trustedIps', [])
      if (!Array.isArray(this.config.reader.jsonData.auth.trustedDevices)) this.set('auth.trustedDevices', [])
      if (typeof this.config.reader.jsonData.auth.username !== 'string') this.set('auth.username', '')
      if (typeof this.config.reader.jsonData.auth.passwordHash !== 'string') this.set('auth.passwordHash', '')
    }
    this.config.reader.watcher.on('change', () => {
      if (!this.config.reader.isSave) {
        logger.mark(`[Guoba] 配置文件重载成功~`)
      }
    })
  }

  /** 合并默认配置和用户配置 */
  get merged() {
    return lodash.merge({}, this.defSet.reader.jsonData, this.config.reader.jsonData)
  }

  /** 通过配置路径获取值，例如：server.port */
  get(keyPath) {
    return lodash.get(this.merged, keyPath)
  }

  set(keyPath, value) {
    this.config.reader.set(keyPath, value)
  }

  get serverHost() {
    let host = this.get('server.host')
    if (Array.isArray(host)) {
      if (host.length <= 1) {
        return host[0]
      } else {
        return host.splice(0, 2)
      }
    }
    return host
  }

  get serverPort() {
    const {port, helloTRSS} = this.get('server')
    if (isTRSS && helloTRSS) {
      // 共享宿主端口。TRSS 把它放 server.yaml，早期版本和 Orangezai 这类 fork 放 bot.yaml
      const hostPort = this.trssCfg?.server?.port ?? this.trssCfg?.bot?.port
      if (hostPort) return hostPort
      logger.warn('[Guoba] 没能从宿主配置里读到 HTTP 端口，改用锅巴自己的端口')
    }
    return port
  }

  /**
   * 服务器挂载路径
   * @return {{mountRoot: string, mountPrefix: string, mountRootWithSlash: string}}
   */
  get serverMountPath() {
    let {mountPrefix, helloTRSS} = this.get('server')
    mountPrefix = mountPrefix ? mountPrefix : '/'

    // 集成trss下默认前缀为 /guoba
    if (isTRSS && helloTRSS && mountPrefix === '/') {
      mountPrefix = "/guoba"
    }

    // 挂载路径（末尾不带斜杠）
    let mountRoot
    // 挂载路径（末尾带斜杠）
    let mountRootWithSlash

    if (mountPrefix === '/') {
      mountRoot = mountPrefix
      mountRootWithSlash = mountPrefix
    } else if (mountPrefix.endsWith('/')) {
      mountRoot = mountPrefix.slice(0, -1)
      mountRootWithSlash = mountPrefix
    } else {
      mountRoot = mountPrefix
      mountRootWithSlash = mountPrefix + '/'
    }

    return {mountPrefix, mountRoot, mountRootWithSlash}
  }

  getJwtSecret() {
    let secret = this.get('jwt.secret')
    if (!secret || secret.length !== 32) {
      // 随机生成32位 secret
      secret = randomString(32)
      this.set('jwt.secret', secret)
      logger.warn(`[Guoba] 检测到 jwt.secret 配置损坏，已重新生成！请勿随意更改或泄漏此配置！`)
    }
    return secret
  }

}

const options = {}

if (isTRSS) {
  try {
    // TRSS-Yunzai / JiuLi 等宿主的核心配置
    options['trssCfg'] = (await import('../../../lib/config/config.js')).default
  } catch (e) {
    // JiuLi 可能路径不同，尝试其他可能的位置
    try {
      options['trssCfg'] = (await import('../../lib/config/config.js')).default
    } catch (e2) {
      logger.warn('[Guoba] 无法加载宿主配置，部分功能可能受限')
    }
  }
}

/** Guoba配置 */
export default new GuobaConfig(options)
