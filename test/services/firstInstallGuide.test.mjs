import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

test('QQBot 首次安装引导发送结果未确认时只尝试一次，其他适配器仍保留重试', async t => {
  const state = {guide: true, sendCalls: 0, warnings: [], marks: []}
  const modules = {
    '#guoba.platform': `
      const state = globalThis.__guobaFirstGuideTest
      export const cfg = {
        get(key) { return key === 'base.guide' ? state.guide : undefined },
        set(key, value) { if (key === 'base.guide') state.guide = value },
      }
    `,
    '#guoba.utils': `
      export const getMasterBotIds = async () => new Set()
      export const isFakeAccount = () => false
      export const sendToBotMaster = async (_botId, _message, options) => {
        if (options?.beforeSend?.() === false) return 0
        globalThis.__guobaFirstGuideTest.sendCalls++
        return 0
      }
    `,
  }
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (!Object.hasOwn(modules, specifier)) return next(specifier, context)
      return {shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(modules[specifier])}`}
    },
  })
  const previous = {
    Bot: globalThis.Bot,
    logger: globalThis.logger,
    plugin: globalThis.plugin,
    state: globalThis.__guobaFirstGuideTest,
  }
  globalThis.__guobaFirstGuideTest = state
  globalThis.Bot = {bots: {
    qqbot: {adapter: {id: 'QQBot-Web-Adapter'}},
    onebot: {adapter: {id: 'OneBot'}},
  }}
  globalThis.logger = {
    warn: message => state.warnings.push(message),
    mark: message => state.marks.push(message),
  }
  globalThis.plugin = class { constructor() {} }
  t.after(() => {
    hooks.deregister()
    for (const [key, value] of Object.entries({Bot: previous.Bot, logger: previous.logger, plugin: previous.plugin})) {
      if (value === undefined) delete globalThis[key]
      else globalThis[key] = value
    }
    if (previous.state === undefined) delete globalThis.__guobaFirstGuideTest
    else globalThis.__guobaFirstGuideTest = previous.state
  })

  const {GuobaHelp} = await import('../../apps/helper.js?first-guide-regression')
  const helper = new GuobaHelp({})

  await helper.sendGuide('qqbot')
  assert.equal(state.sendCalls, 1)
  assert.equal(state.guide, false)
  assert.match(state.warnings.at(-1), /停止自动重发/)
  await helper.sendGuide('qqbot')
  assert.equal(state.sendCalls, 1)

  state.guide = true
  state.sendCalls = 0
  const nativeSetTimeout = globalThis.setTimeout
  globalThis.setTimeout = (callback, _delay, ...args) => nativeSetTimeout(callback, 0, ...args)
  try {
    await helper.sendGuide('onebot')
  } finally {
    globalThis.setTimeout = nativeSetTimeout
  }
  assert.equal(state.sendCalls, 3)
  assert.equal(state.guide, true)
})
