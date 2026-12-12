import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const sourceUrl = new URL('../../server/service/interface/IPluginService.js', import.meta.url)
const mock = source => 'data:text/javascript,' + encodeURIComponent(source)
const dependencies = {
  '#guoba.framework': mock('export class Service {}; export const autowired = () => null'),
  '#guoba.platform': mock('export const cfg = {}, Constant = {}, _paths = {}, GuobaSupportMap = new Map(), PluginsMap = new Map()'),
  '#guoba.utils': mock('export const BotActions = {}'),
  '../../helper/pluginsIndex.js': mock('export const parsePluginsIndexByLocal = () => ({}), parseReadmeLink = () => null'),
  '../../utils/pluginUtils.js': mock('export const getPluginIconPath = () => null, parseShowInMenu = () => false'),
}
const source = fs.readFileSync(sourceUrl, 'utf8').replace(/from (['"])([^'"]+)\1/g, (_, quote, specifier) =>
  'from ' + JSON.stringify(dependencies[specifier] || (specifier.startsWith('.') ? new URL(specifier, sourceUrl).href : import.meta.resolve(specifier))))
const {default: IPluginService} = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))

test('本地插件扫描按独立仓库显示，不要求锅巴配置接口，兼容 .git 指针文件', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'guoba-plugin-discovery-'))
  t.after(() => fs.rmSync(root, {recursive: true, force: true}))
  const makeDir = name => {const dir = path.join(root, name); fs.mkdirSync(dir); return dir}
  const genshin = makeDir('genshin')
  fs.mkdirSync(path.join(genshin, '.git'))
  const system = makeDir('system')
  fs.writeFileSync(path.join(system, '.git'), 'gitdir: /fixture/worktree\n')
  for (const name of ['example', 'other', 'custom']) {
    fs.writeFileSync(path.join(makeDir(name), 'index.js'), 'export const apps = {}\n')
  }
  const service = Object.create(IPluginService.prototype)
  service.exclude = ['example', 'genshin', 'other', 'system']
  service.pluginsPath = root
  const result = await service.getPlugins(true, false)
  assert.deepEqual(result.map(item => item.dir).sort(), ['custom', 'genshin', 'system'])
  for (const name of ['genshin', 'system']) {
    const plugin = result.find(item => item.dir === name)
    assert.equal(plugin.installed, true)
    assert.equal(plugin.hasConfig, undefined)
  }
  assert.equal((await service.getPlugins(false, false)).length, 3)
})
