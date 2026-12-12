import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import net from 'node:net'
import { managedPath } from '../server/utils/managedPath.js'
import { listen } from '../server/helper/listen.js'

test('备份和插件目录只接受有效的一级名称', () => {
  for (const name of ['图库 01', 'My-Plugin', '1700000000000']) {
    assert.equal(managedPath('data', name), path.resolve('data', name))
  }
  for (const name of [undefined, '', ' ', '.', '..', 'a/b', 'a\\b', 'C:', 'sample.']) {
    assert.throws(() => managedPath('data', name))
  }
})

test('已有目录链接需要人工确认', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guoba-link-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.mkdirSync(path.join(dir, 'data'))
  fs.symlinkSync(path.join(dir, 'data'), path.join(dir, 'linked'), 'junction')
  assert.throws(() => managedPath(dir, 'linked'), /链接/)
})

test('端口占用时保留已有服务，不向其发请求', async t => {
  globalThis.logger = { mark() {} }
  t.after(() => delete globalThis.logger)
  let hits = 0
  const active = net.createServer(socket => { hits++; socket.destroy() })
  await new Promise(resolve => active.listen(0, '127.0.0.1', resolve))
  t.after(() => active.close())
  const app = { listen: port => net.createServer().listen(port, '127.0.0.1') }
  await assert.rejects(listen(app, active.address().port), { code: 'EADDRINUSE' })
  assert.equal(hits, 0)
  assert.equal(active.listening, true)
})

test('正常监听仍可用', async () => {
  const server = await listen(net.createServer(), 0)
  assert.ok(server.listening)
  await new Promise(resolve => server.close(resolve))
})
