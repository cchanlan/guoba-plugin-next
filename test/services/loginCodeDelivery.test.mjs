import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {formatLogDisplay} from '../../utils/logText.js'
import Constant from '../../server/constant/Constant.js'
import {isSendSuccess, sendLogMessage} from '../../utils/logMessage.js'

const delivered = {message_id: ['msg1'], data: [{id: 'msg1'}], error: []}
const empty = {message_id: [], data: [], error: []}

test('QQBot 有 ID 且错误列表为空时确认成功，空回执和明确失败不算成功', async () => {
  assert.equal(isSendSuccess(delivered), true)
  assert.equal(isSendSuccess({message_id: [], data: [{id: 'msg2'}], error: []}), true)
  for (const result of [empty, {message_id: []}, {message_id: ['']}, undefined, false,
    {...delivered, error: [new Error('部分发送失败')]}, {...delivered, retcode: 1}, {status: 'failed'}]) {
    assert.equal(isSendSuccess(result), false)
  }
  // 日志图片也走同一个判断，无回执时不应误触发文字重发。
  let calls = 0
  const outcome = await sendLogMessage(() => { calls++; return empty }, Buffer.from('image'), 'text')
  assert.equal(calls, 1)
  assert.equal(outcome.uncertain, true)
})

test('登录私聊经过真实控制器、服务和发送工具，隔离宿主、Redis 和网络', async t => {
  const qqUser = '100:openid'
  const req = {socket: {remoteAddress: '192.0.2.5'}}
  const logs = [], calls = [], output = [], store = new Map()
  t.mock.method(console, 'log', text => output.push(text))
  const log = (...args) => logs.push(args.join(' '))
  const cfg = {get(key) { return this[key] }}
  let respond = () => delivered
  const account = adapter => ({
    adapter,
    pickFriend(userId) {
      return {bot: this, sendMsg(text) { calls.push({userId, text}); return respond(text) }}
    },
  })
  const qq = account({id: 'QQBot'})
  const globals = {
    Bot: {bots: {100: qq, 200: account({id: 'OneBotv11'})}},
    BotConfig: {master: {100: [qqUser], 200: [12345]}},
    logger: {mark: log, warn: log, info: log, error: log},
    redis: {
      get: key => store.get(key),
      set(key, value) { store.set(key, value); return 'OK' },
      del: (...keys) => keys.forEach(key => store.delete(key)),
      incr(key) { const value = (store.get(key) ?? 0) + 1; store.set(key, value); return value },
      expire() {},
    },
    __guobaLoginTest: {cfg, Constant},
  }
  const previous = Object.getOwnPropertyDescriptors(globalThis)
  Object.assign(globalThis, globals)
  const modules = {
    '#guoba.platform': `export const {cfg, Constant} = globalThis.__guobaLoginTest
      export const _paths = {}; export class ApiController {}`,
    '#guoba.framework': `export class Service {}; export class GuobaError extends Error {}
      export const autowired = () => null, Result = {ok: data => data}`,
    '#guoba.adapter': `export const isTRSS = true, isV3 = false, isV4 = false`,
  }
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === '#guoba.utils') return {shortCircuit: true, url: new URL('../../utils/common.js', import.meta.url).href}
      if (!Object.hasOwn(modules, specifier)) return next(specifier, context)
      return {shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(modules[specifier])}`}
    },
  })
  t.after(() => {
    hooks.deregister()
    for (const key of Object.keys(globals)) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key])
      else delete globalThis[key]
    }
  })
  const {LoginController} = await import('../../server/controller/system/LoginController.js')
  const {LoginService} = await import('../../server/service/both/LoginService.js')
  const {LoginSecurityService} = await import('../../server/service/both/LoginSecurityService.js')
  const controller = new LoginController()
  const login = controller.loginService = new LoginService()
  const security = controller.loginSecurityService = new LoginSecurityService()
  const requesterKey = Constant.REDIS_PREFIX + 'login-requester'
  const readQQCode = () => {
    assert.equal(calls.length, 1)
    assert.equal(calls[0].userId, qqUser)
    const lines = calls[0].text.split('\n')
    assert.equal(lines.length, 3)
    assert.match(lines[0], /五分钟内有效/)
    assert.match(lines[1], /^[0-9a-z]{16}$/)
    assert.match(lines[2], /非本人/)
    assert.ok(!logs.join('\n').includes(lines[1]))
    return lines[1]
  }
  const readConsoleCode = () => {
    assert.equal(output.length, 1)
    const code = output[0].match(/锅巴登录验证码: ([0-9a-z]{16})\b/)?.[1]
    assert.ok(code)
    assert.ok(!logs.join('\n').includes(code))
    assert.ok(!formatLogDisplay(output[0]).includes(code))
    return code
  }
  t.beforeEach(() => {
    calls.length = logs.length = output.length = 0
    store.clear()
    delete cfg['auth.securityMaster']
    respond = () => delivered
  })
  await t.test('初始化只发送一条 QQBot 私信，成功后不触发控制台兜底', async () => {
    store.set(requesterKey, JSON.stringify({botId: '100', userId: qqUser}))
    assert.deepEqual(await controller.codeLoginRequest(), {pushed: 1})
    assert.equal(output.length, 0)
    assert.equal(readQQCode(), store.get(Constant.REDIS_PREFIX + 'login-code'))
  })
  await t.test('新设备优先发给指定安全接收人，验证码可验证且只生效一次', async () => {
    store.set(requesterKey, JSON.stringify({botId: '200', userId: '12345'}))
    cfg['auth.securityMaster'] = qqUser
    qq.adapter = {name: 'QQBot-Web-Adapter'}
    assert.deepEqual(await controller.captchaRequest(req), {pushed: 1, expire: 300})
    assert.equal(output.length, 0)
    const code = readQQCode()
    assert.equal(await security.checkCaptcha(req.socket.remoteAddress, code), true)
    assert.equal(await security.checkCaptcha(req.socket.remoteAddress, code), false)
  })
  await t.test('OneBot 仍单独发送验证码，普通回执正常识别', async () => {
    store.set(requesterKey, JSON.stringify({botId: '200', userId: '12345'}))
    respond = () => ({retcode: 0, message_id: 12})
    assert.equal(await login.sendCodeToMaster('fixture'), 1)
    assert.deepEqual(calls.map(i => i.userId), [12345, 12345, 12345])
    assert.equal(calls[1].text, 'fixture')
  })
  await t.test('QQBot 回执为空时不换人，控制台的同一个码只可在请求 IP 使用一次', async () => {
    respond = () => empty
    assert.deepEqual(await controller.captchaRequest(req), {pushed: 0, expire: 300})
    const code = readConsoleCode()
    assert.equal(code, readQQCode())
    assert.equal(store.get(security.cooldownKey(req.socket.remoteAddress)), '1')
    await assert.rejects(controller.captchaRequest(req), /请求过于频繁/)
    assert.equal(await security.checkCaptcha('192.0.2.6', code), false)
    assert.equal(await security.checkCaptcha(req.socket.remoteAddress, code), true)
    assert.equal(await security.checkCaptcha(req.socket.remoteAddress, code), false)
  })
  await t.test('机器人全部离线时，初始化和新设备登录均可用控制台验证码', async t => {
    const bots = Bot.bots
    Bot.bots = {}
    t.after(() => { Bot.bots = bots })
    assert.deepEqual(await controller.codeLoginRequest(), {pushed: 0})
    const code = readConsoleCode()
    await assert.rejects(controller.codeLoginRequest(), /还未失效/)
    assert.equal(output.length, 1)
    t.mock.method(login, 'signToken', name => name)
    assert.equal(await login.codeLoginCheck(code), 'admin')
    assert.equal(await login.codeLoginCheck(code), false)
    output.length = 0
    assert.deepEqual(await controller.captchaRequest(req), {pushed: 0, expire: 300})
    assert.equal(await security.checkCaptcha(req.socket.remoteAddress, readConsoleCode()), true)
    assert.equal(calls.length, 0)
  })
  await t.test('普通协议私聊异常时不换人，验证码不出现在普通错误日志', async () => {
    cfg['auth.securityMaster'] = '12345'
    respond = text => { throw new Error(text) }
    assert.deepEqual(await controller.captchaRequest(req), {pushed: 0, expire: 300})
    assert.equal(calls.length, 1)
    assert.equal(calls[0].userId, 12345)
    assert.equal(await security.checkCaptcha(req.socket.remoteAddress, readConsoleCode()), true)
  })
  await t.test('指定接收人投递异常时不换人，错误日志不回显验证码', async () => {
    cfg['auth.securityMaster'] = qqUser
    respond = text => { throw new Error(text) }
    assert.equal(await login.sendCodeToMaster('fixture'), 0)
    assert.equal(calls.length, 1)
    assert.ok(!logs.join('\n').includes('fixture'))
  })
  await t.test('群聊地址只发给触发者：离线、身份缺失、空回执和转发失败都不换主人', async () => {
    const {sendToOneMaster} = await import('../../utils/common.js')
    const send = (botId, userId) => sendToOneMaster(['提示', '地址'], {botId, userId},
      {onlyTarget: true, sensitive: true, combineQQBot: true})
    assert.equal(await send('offline', '12345'), 0)
    assert.equal(await send('100', undefined), 0)
    assert.deepEqual(calls, [])
    respond = () => empty
    assert.equal(await send('100', '100:other-openid'), 0)
    assert.deepEqual(calls, [{userId: '100:other-openid', text: '提示\n地址'}])
    calls.length = 0
    respond = text => text === '提示' ? delivered : false
    assert.equal(await send('200', '23456'), 0)
    assert.deepEqual(calls.map(i => i.userId), [23456, 23456])
    calls.length = 0
    respond = () => delivered
    assert.equal(await send('100', '00123456789123456789'), 1)
    assert.deepEqual(calls.map(i => i.userId), ['00123456789123456789'])
  })
  await t.test('只有 masterQQ 时按实际选中的好友识别 QQBot', async () => {
    BotConfig.master = {}
    BotConfig.masterQQ = [qqUser]
    Bot.pickFriend = qq.pickFriend.bind(qq)
    assert.deepEqual(await controller.codeLoginRequest(), {pushed: 1})
    assert.equal(output.length, 0)
    assert.equal(readQQCode(), store.get(Constant.REDIS_PREFIX + 'login-code'))
  })
})
