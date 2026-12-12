import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {registerHooks} from 'node:module'
import {pathToFileURL} from 'node:url'

test('恢复带背景图的 V1 帮助备份时以备份 ID 命名皮肤，保留原备注', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'guoba-miao-'))
  t.after(() => fs.rmSync(root, {recursive: true, force: true}))
  const data = path.join(root, 'data')
  fs.mkdirSync(data)
  const modules = {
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
  fs.writeFileSync(cfgPath, 'export const helpCfg = {}; export const helpList = []')
  const remark = '周六 18:30'
  old.addBackup(remark)
  const {id} = old.getBackupCfg().backupList[0]
  current._miaoUtils = {Data: {
    importModule: async (file, dir) => dir ? import(pathToFileURL(path.join(dir, file)).href) : {helpCfg: {}, helpList: []},
  }}

  assert.equal(await current.restoreBackup(id), true)
  const {helpCfg} = await import(pathToFileURL(helpCfgPath).href)
  assert.deepEqual(helpCfg.theme, [`backup-${id}`])
  assert.equal(fs.readFileSync(path.join(themePath, helpCfg.theme[0], 'main.png'), 'utf8'), 'background')
  const again = new V2({})
  assert.equal(again.getBackupCfg().find(id).remark, remark)
  assert.equal(again.getBackupCfg().find(id).version, 2)
  assert.equal(await again.restoreBackup(id), true)
  assert.deepEqual(fs.readdirSync(themePath), helpCfg.theme)
})
