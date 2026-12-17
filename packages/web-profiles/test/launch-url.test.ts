import test from 'node:test'
import assert from 'node:assert/strict'
import { checkLaunchUrl } from '../src/launch-url.ts'

function reasonOf(result: ReturnType<typeof checkLaunchUrl>): string {
  return result.ok ? '' : result.reason
}

test('a launch URL must match the configured host, port, and token', () => {
  assert.deepEqual(
    checkLaunchUrl('http://192.168.1.23:3080/?token=abc', '192.168.1.23', 3080),
    { ok: true, url: 'http://192.168.1.23:3080/?token=abc', token: 'abc' },
  )
  assert.deepEqual(
    checkLaunchUrl('http://127.0.0.1:3080/?token=abc', '127.0.0.1', 3080),
    { ok: true, url: 'http://127.0.0.1:3080/?token=abc', token: 'abc' },
  )
  assert.match(reasonOf(checkLaunchUrl('http://127.0.0.1:3080/?token=abc', '192.168.1.23', 3080)), /主机/)
  assert.match(reasonOf(checkLaunchUrl('http://192.168.1.23:3081/?token=abc', '192.168.1.23', 3080)), /端口/)
  assert.match(reasonOf(checkLaunchUrl('http://192.168.1.23:3080/?other=1', '192.168.1.23', 3080)), /缺少 token/)
  assert.match(reasonOf(checkLaunchUrl('ftp://192.168.1.23:3080/?token=abc', '192.168.1.23', 3080)), /HTTP/)
  assert.match(reasonOf(checkLaunchUrl('http://u:p@192.168.1.23:3080/?token=abc', '192.168.1.23', 3080)), /用户名或密码/)
  assert.match(reasonOf(checkLaunchUrl('not a url', '192.168.1.23', 3080)), /格式无效/)
})
