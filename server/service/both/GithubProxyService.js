import {Service, GuobaError} from '#guoba.framework'
import {cfg, _paths} from '#guoba.platform'
import {GithubProxyManager, readProxySettings, normalizeProxySettings, applyGithubProxy} from '../../utils/githubProxy.js'

export default class GithubProxyService extends Service {
  manager = new GithubProxyManager({root: _paths.root})

  settings() {
    return readProxySettings(cfg.config.reader.jsonData)
  }

  async test(settings) {
    try { return await this.manager.test(settings == null ? this.settings() : normalizeProxySettings(settings)) }
    catch (err) { throw new GuobaError(err.message) }
  }

  async choose(remotes, hooks = {}) {
    try { return await this.manager.choose(this.settings(), remotes, hooks) }
    catch (err) { throw new GuobaError(err.message) }
  }

  apply(repo, prefix) { return applyGithubProxy(repo, prefix) }
}
