import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {registerHooks} from 'node:module'
import {pathToFileURL} from 'node:url'

test('恢复 V1 喵喵帮助备份', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'guoba-miao-'))
  t.after(() => fs.rmSync(root, {recursive: true, force: true}))
  const data = path.join(root, 'data')
  fs.mkdirSync(data)
  const modules = {
    // 临时目录中的喵喵源码也使用测试环境已安装的 lodash。
    'lodash': 'export {default} from ' + JSON.stringify(import.meta.resolve('lodash')),
    '#guoba.platform': 'export const _paths = ' + JSON.stringify({root, data}),
    '#guoba.framework': 'export class Service {}; export const Result = {}; export class GuobaError extends Error {}',
    '#guoba.utils': 'import fs from "node:fs"; export const moveFile = fs.renameSync; export const getRenderer = () => {}',
  }
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (!Object.hasOwn(modules, specifier)) return next(specifier, context)
      return {shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(modules[specifier])}
    },
  })
  const previous = globalThis.Guoba
  globalThis.Guoba = {createImport: url => ({GID: async file => (await import(new URL(file, url))).default})}
  t.after(() => {
    hooks.deregister()
    if (previous === undefined) delete globalThis.Guoba
    else globalThis.Guoba = previous
  })
  const {default: V1} = await import('../../server/service/both/plugin/miao/MiaoPluginV1Service.js')
  const {default: V2} = await import('../../server/service/both/plugin/miao/MiaoPluginService.js')
  const old = new V1({})
  const current = new V2({})
  const {mainImgPath, iconPath, cfgPath} = old.miaoPath
  const {themePath, helpCfgPath} = current.miaoPath
  for (const dir of [path.dirname(mainImgPath), themePath, path.dirname(helpCfgPath)]) {
    fs.mkdirSync(dir, {recursive: true})
  }
  fs.writeFileSync(mainImgPath, 'background')
  fs.writeFileSync(iconPath, 'icon')
  const original = `// V1 允许手写对象字面量
export const helpCfg = { title: '自定义标题', style: { offset: -1 } };
export const helpList = [{group: '自定义分组', list: [{title: '自定义菜单'}]}]`
  fs.writeFileSync(cfgPath, original)
  const remark = '周六 18:30'
  old.addBackup(remark)
  const {id} = old.getBackupCfg().backupList[0]
  // 模拟升级，旧版活动配置已不存在，只有备份可读。
  fs.unlinkSync(cfgPath)
  const backupDir = path.join(old.getBackupCfg().backupPath, id)
  const source = path.join(backupDir, 'help-cfg.js')
  const {miaoPath} = current.miaoPath
  const systemFile = 'config/system/help_system.js'
  let Data
  if (process.env.REAL_MIAO) {
    for (const file of ['package.json', 'components/Data.js', 'tools/path.js', systemFile]) {
      fs.cpSync(path.join(process.env.REAL_MIAO, file), path.join(miaoPath, file))
    }
    Data = (await import(pathToFileURL(path.join(miaoPath, 'components/Data.js')).href)).default
  } else {
    const sysCfg = {helpCfg: {title: '默认帮助', theme: 'all'}, helpList: [{group: '默认分组'}]}
    Data = {
      importModule: async (file, plugin) => plugin === 'miao' && file === systemFile ? sysCfg : {},
      importCfg: async () => ({sysCfg, diyCfg: await import(pathToFileURL(helpCfgPath).href)}),
    }
  }
  current._miaoUtils = {Data}
  assert.deepEqual(await Data.importModule('help-cfg.js', backupDir), {})

  await t.test('无效或包含可执行表达式的备份不执行、不覆盖、不升级', async () => {
    fs.writeFileSync(helpCfgPath, '原有配置')
    for (const invalid of [
      '', 'export const helpCfg = {', 'export const helpList = {}',
      'export const helpCfg = {title: (globalThis.miaoTestRan = true)}',
    ]) {
      fs.writeFileSync(source, invalid)
      await assert.rejects(current.restoreBackup(id))
      assert.equal(globalThis.miaoTestRan, undefined)
      assert.equal(fs.readFileSync(source, 'utf8'), invalid)
      assert.equal(fs.readFileSync(helpCfgPath, 'utf8'), '原有配置')
      assert.equal(current.getBackupCfg().find(id).version, 1)
    }
    fs.writeFileSync(source, original)
  })

  await t.test('读取器返回空对象时不能把默认配置误判为有效', async () => {
    const broken = new V2({})
    broken._miaoUtils = {Data: {importModule: async () => ({})}}
    await assert.rejects(broken.restoreBackup(id))
    assert.equal(fs.readFileSync(source, 'utf8'), original)
    assert.equal(new V2({}).getBackupCfg().find(id).version, 1)
    assert.deepEqual(fs.readdirSync(themePath), [])
  })

  await t.test('写入失败后保留 V1 备份和索引，允许重试', async () => {
    fs.unlinkSync(helpCfgPath)
    fs.mkdirSync(helpCfgPath)
    await assert.rejects(current.restoreBackup(id))
    fs.rmdirSync(helpCfgPath)
    assert.equal(fs.readFileSync(source, 'utf8'), original)
    assert.equal(fs.readFileSync(path.join(backupDir, 'main-01.png'), 'utf8'), 'background')
    assert.equal(current.getBackupCfg().find(id).version, 1)
    assert.equal(new V2({}).getBackupCfg().find(id).version, 1)
    assert.deepEqual(fs.readdirSync(themePath), [])
  })

  assert.equal(await current.restoreBackup(id), true)
  const {helpCfg, helpList} = await import(pathToFileURL(helpCfgPath).href)
  assert.equal(helpCfg.title, '自定义标题')
  assert.deepEqual(helpCfg.style, {offset: -1})
  assert.deepEqual(helpList, [{group: '自定义分组', list: [{title: '自定义菜单'}]}])
  assert.deepEqual(helpCfg.theme, [`backup-${id}`])
  assert.equal(fs.readFileSync(path.join(themePath, helpCfg.theme[0], 'main.png'), 'utf8'), 'background')
  assert.equal(fs.readFileSync(source, 'utf8'), original)
  assert.equal(fs.readFileSync(path.join(backupDir, 'main-01.png'), 'utf8'), 'background')
  const again = new V2({})
  assert.equal(again.getBackupCfg().find(id).remark, remark)
  assert.equal(again.getBackupCfg().find(id).version, 2)
  assert.equal(await again.restoreBackup(id), true)
  assert.deepEqual(fs.readdirSync(themePath), helpCfg.theme)
  const shown = await current.getHelpSetting()
  assert.equal(shown.helpCfg.title, helpCfg.title)
  assert.deepEqual(shown.helpCfg.theme, helpCfg.theme)
  assert.deepEqual(shown.helpList, helpList)

  await t.test('旧版 helpCfg 数组仍作为菜单，缺省标题来自喵喵默认配置', async () => {
    fs.writeFileSync(cfgPath, 'export const helpCfg = [{group: "旧菜单", list: []}]')
    const legacy = new V1({})
    legacy.addBackup('旧版数组')
    const legacyId = legacy.getBackupCfg().backupList.at(-1).id
    const upgraded = new V2({})
    upgraded._miaoUtils = {Data}
    assert.equal(await upgraded.restoreBackup(legacyId), true)
    const restored = await import(pathToFileURL(helpCfgPath).href + '?legacy')
    assert.equal(restored.helpCfg.title, (await Data.importModule(systemFile, 'miao')).helpCfg.title)
    assert.deepEqual(restored.helpList, [{group: '旧菜单', list: []}])
  })
})
