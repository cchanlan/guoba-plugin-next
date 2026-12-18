import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const LOCAL = 'http://192.168.5.4:2536/guoba'
const REMOTE = 'http://14.145.44.18:2536/guoba'
const CUSTOM = 'http://panel.example.com/guoba'

function setup(t, {platform, isGroup, loginInGroup, privateSent = 1}) {
  const state = {replies: [], logs: [], privateSends: [], loginInGroup}
  const modules = {
    '#guoba.platform': `
      export const cfg = { get: key => key === 'base.loginInGroup' ? globalThis.__loginGroupTest.loginInGroup : undefined }
      export const Constant = { REDIS_PREFIX: 'guoba:', LOGIN_REQUESTER_TTL: 300 }
    `,
    '#guoba.framework': `
      export const autowired = name => name === 'loginService'
        ? { getWebAddress: async () => ({custom: ['${CUSTOM}'], local: ['${LOCAL}'], remote: ['${REMOTE}']}) }
        : name === 'loginSecurityService'
          ? { configured: true }
          : { getInfo: async () => null, unfreeze: async () => false }
    `,
    '#guoba.utils': `
      export const makeForwardMsg = async (_e, msg) => ({forward: msg})
      export const sendToOneMaster = async (msg, target, options) => {
        globalThis.__loginGroupTest.privateSends.push({msg, target, options})
        return globalThis.__loginGroupTest.privateSent
      }
      export const sendToMasterUser = async () => 1
    `,
  }
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (!Object.hasOwn(modules, specifier)) return next(specifier, context)
      return {shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(modules[specifier])}`}
    },
  })
  const previous = {
    Bot: globalThis.Bot, logger: globalThis.logger, plugin: globalThis.plugin,
    redis: globalThis.redis, test: globalThis.__loginGroupTest,
    log: console.log,
  }
  state.privateSent = privateSent
  globalThis.__loginGroupTest = state
  globalThis.plugin = class { constructor() {} reply(msg) { const e = this.e; if (!e?.reply) return false; return e.reply(msg) } }
  globalThis.logger = {mark() {}, warn() {}, error() {}, info() {}}
  globalThis.redis = {set: async () => 'OK'}
  globalThis.Bot = {bots: {}}
  console.log = item => state.logs.push(item)
  t.after(() => {
    hooks.deregister()
    console.log = previous.log
    for (const key of ['Bot', 'logger', 'plugin', 'redis']) {
      if (previous[key] === undefined) delete globalThis[key]
      else globalThis[key] = previous[key]
    }
    if (previous.test === undefined) delete globalThis.__loginGroupTest
    else globalThis.__loginGroupTest = previous.test
  })
  const e = {
    isMaster: true,
    isGroup,
    isPrivate: !isGroup,
    self_id: '2854196306',
    user_id: '2606138772',
    msg: '#锅巴登录',
    reply: async msg => { state.replies.push(msg); return true },
    ...(platform ? {platform} : {}),
  }
  return {state, e}
}

function assertNoAddress(text) {
  for (const url of [LOCAL, REMOTE, CUSTOM]) assert.ok(!String(text).includes(url), `群里出现了地址 ${url}`)
}

test('官bot 群聊登录：地址走私聊与后台日志，群里只提示去后台查看', async t => {
  const {state, e} = setup(t, {platform: 'QQ-group', isGroup: true, loginInGroup: false})
  const {GuobaLogin} = await import('../../apps/login.js?group-address-qqbot')
  const p = new GuobaLogin(e)
  p.e = e
  await p.login()
  assert.equal(state.privateSends.length, 1)
  const [{msg, target, options}] = state.privateSends
  assert.deepEqual(target, {botId: '2854196306', userId: '2606138772'})
  assert.equal(options.combineQQBot, true)
  assert.ok(msg.some(i => String(i).includes(LOCAL)), '私聊里应带上地址')
  assert.equal(state.replies.length, 1)
  for (const reply of state.replies) assertNoAddress(reply)
})

test('普通协议群聊登录：地址只走私聊，群里不出现任何地址', async t => {
  const {state, e} = setup(t, {isGroup: true, loginInGroup: false})
  const {GuobaLogin} = await import('../../apps/login.js?group-address-onebot')
  const p = new GuobaLogin(e)
  p.e = e
  await p.login()
  assert.equal(state.privateSends.length, 1)
  const [{msg, target, options}] = state.privateSends
  assert.deepEqual(target, {botId: '2854196306', userId: '2606138772'})
  assert.equal(options.combineQQBot, true)
  assert.ok(msg.some(i => String(i).includes(LOCAL)), '私聊里应带上地址')
  assert.equal(state.replies.length, 1)
  assertNoAddress(state.replies[0])
})

test('私聊发送失败时，地址只留后台日志，群里不给地址', async t => {
  for (const platform of ['QQ-group', undefined]) {
    const {state, e} = setup(t, {platform, isGroup: true, loginInGroup: false, privateSent: 0})
    const {GuobaLogin} = await import(`../../apps/login.js?group-address-fail-${platform ?? 'plain'}`)
    const p = new GuobaLogin(e)
    p.e = e
    await p.login()
    assert.equal(state.replies.length, 1)
    assertNoAddress(state.replies[0])
    assert.ok(state.logs.some(i => String(i).includes(LOCAL)))
  }
})

test('主人显式允许群聊登录时，官bot 群聊仍可按原逻辑发送', async t => {
  const {state, e} = setup(t, {platform: 'QQ-group', isGroup: true, loginInGroup: true})
  const {GuobaLogin} = await import('../../apps/login.js?group-address-allow')
  const p = new GuobaLogin(e)
  p.e = e
  await p.login()
  assert.ok(state.replies.some(i => String(i).includes(LOCAL)))
  assert.ok(state.replies.includes('[请在后台查看地址]'))
})
