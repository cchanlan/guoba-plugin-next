import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const LOCAL = 'http://192.168.5.4:2536/guoba'
const REMOTE = 'http://14.145.44.18:2536/guoba'
const CUSTOM = 'http://panel.example.com/guoba'

function setup(t, {platform, isGroup, loginInGroup, configured = true, privateSent = 1}) {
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
          ? { configured: ${configured} }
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

test('官bot 群聊登录：完整内容合成一条私信，群里只回提示', async t => {
  const {state, e} = setup(t, {platform: 'QQ-group', isGroup: true, loginInGroup: false})
  const {GuobaLogin} = await import('../../apps/login.js?group-address-qqbot')
  const p = new GuobaLogin(e)
  p.e = e
  await p.login()
  assert.equal(state.privateSends.length, 1)
  const [{msg, target, options}] = state.privateSends
  assert.deepEqual(target, {botId: '2854196306', userId: '2606138772'})
  assert.equal(options.onlyTarget, true)
  assert.equal(options.combineQQBot, true)
  assert.equal(msg.length, 1)
  assert.ok(String(msg[0]).includes(LOCAL), '私聊里应带上地址')
  assert.ok(String(msg[0]).includes('当前已启用用户名密码登录'), '私聊里应带上登录提示')
  assert.equal(state.replies.length, 1)
  for (const reply of state.replies) assertNoAddress(reply)
})

test('普通协议群聊登录：按私聊样式发送提示和合并转发，群里不出现地址', async t => {
  const {state, e} = setup(t, {isGroup: true, loginInGroup: false})
  const {GuobaLogin} = await import('../../apps/login.js?group-address-onebot')
  const p = new GuobaLogin(e)
  p.e = e
  await p.login()
  assert.equal(state.privateSends.length, 1)
  const [{msg, target, options}] = state.privateSends
  assert.deepEqual(target, {botId: '2854196306', userId: '2606138772'})
  assert.equal(options.onlyTarget, true)
  assert.equal(options.combineQQBot, false)
  assert.equal(msg.length, 2)
  assert.equal(msg[0], '当前已启用用户名密码登录，请使用以下地址打开面板：')
  assert.deepEqual(msg[1], {forward: [
    '这是锅巴面板的地址，请使用用户名密码登录：',
    '自定义地址：', CUSTOM,
    '内网地址：', LOCAL,
    '外网地址：', REMOTE,
    '外网地址默认不开放，要从外网访问请发「#开启锅巴外网」。',
    '忘记账号或密码可发送“#锅巴重置账号”。',
  ]})
  assert.equal(state.replies.length, 1)
  assertNoAddress(state.replies[0])
})

test('官bot 未设置账号密码时，合并私信包含全部登录说明', async t => {
  const {state, e} = setup(t, {platform: 'QQ-group', isGroup: true, loginInGroup: false, configured: false})
  const {GuobaLogin} = await import('../../apps/login.js?group-address-qqbot-unconfigured')
  const p = new GuobaLogin(e)
  p.e = e
  await p.login()
  assert.equal(state.privateSends.length, 1)
  const [{msg}] = state.privateSends
  assert.equal(msg.length, 1)
  assert.ok(String(msg[0]).includes('欢迎回来主人~'))
  assert.ok(String(msg[0]).includes('获取登录令牌'))
  assert.ok(String(msg[0]).includes(LOCAL))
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

test('未配置群发开关时，群聊和频道只私发给触发者', async t => {
  const {state, e} = setup(t, {platform: 'QQ-group', isGroup: true})
  const {GuobaLogin} = await import('../../apps/login.js?group-address-default')
  const p = new GuobaLogin(e)
  p.e = e
  for (const event of [
    {isGroup: true, message_type: 'group', user_id: '100:group-openid'},
    {isGroup: false, message_type: 'guild', user_id: 'qg_00123456789123456789'},
  ]) {
    Object.assign(e, event)
    await p.login()
    assert.equal(state.privateSends.at(-1).target.userId, event.user_id)
    assert.equal(state.privateSends.at(-1).options.onlyTarget, true)
  }
  assert.equal(state.privateSends.length, 2)
  assert.equal(state.replies.length, 2)
  for (const reply of state.replies) assertNoAddress(reply)
})

test('开启群聊登录时，普通群直接回复合并转发，不另发私信', async t => {
  const {state, e} = setup(t, {isGroup: true, loginInGroup: true})
  const {GuobaLogin} = await import('../../apps/login.js?group-address-public')
  const p = new GuobaLogin(e)
  p.e = e
  await p.login()
  assert.equal(state.privateSends.length, 0)
  assert.ok(state.replies[1].forward.includes(LOCAL))
})

test('开启群聊登录时，官bot 每个群聊或频道事件只回复一次，不另发私信', async t => {
  const {state, e} = setup(t, {platform: 'QQ-group', isGroup: true, loginInGroup: true})
  const {GuobaLogin} = await import('../../apps/login.js?group-address-public-qqbot')
  const p = new GuobaLogin(e)
  p.e = e
  await p.login()
  Object.assign(e, {isGroup: false, message_type: 'guild', platform: 'guild-channel'})
  await p.login()
  assert.equal(state.privateSends.length, 0)
  assert.equal(state.replies.length, 2)
  for (const reply of state.replies) {
    for (const address of [LOCAL, REMOTE, CUSTOM]) assert.ok(reply.includes(address))
  }
})

test('非主人无法触发，主人私聊仍直接回复合并转发', async t => {
  const {state, e} = setup(t, {isGroup: true, loginInGroup: true})
  const {GuobaLogin} = await import('../../apps/login.js?group-address-permission')
  const p = new GuobaLogin(e)
  p.e = e
  e.isMaster = false
  assert.equal(await p.login(), false)
  assert.equal(state.replies.length, 0)
  Object.assign(e, {isMaster: true, isGroup: false, isPrivate: true})
  await p.login()
  assert.equal(state.privateSends.length, 0)
  assert.ok(state.replies[1].forward.includes(LOCAL))
})
