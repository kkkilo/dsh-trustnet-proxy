import http from 'node:http'
import assert from 'node:assert/strict'
import { createTrustnetProxy } from '../lib/proxy.js'

const HARNESS_PORT = 18966
const PROXY_PORT = 18967
const TOKEN = 'tok'
const COOKIE = 'dsh_session=zzz'

const harness = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://' + req.headers.host)
  if (url.searchParams.get('token') === TOKEN) {
    res.writeHead(302, { 'set-cookie': COOKIE + '; Path=/' })
    return res.end()
  }
  if (String(req.headers.cookie ?? '').includes(COOKIE)) {
    res.writeHead(200, { 'content-type': 'text/plain' })
    return res.end('OK')
  }
  res.writeHead(401); res.end()
})
await new Promise((r) => harness.listen(HARNESS_PORT, '127.0.0.1', r))

const proxy = createTrustnetProxy({
  listenIp: '127.0.0.1', listenPort: PROXY_PORT,
  target: '127.0.0.1:' + HARNESS_PORT,
  launchUrl: 'http://127.0.0.1:' + HARNESS_PORT + '/?token=' + TOKEN,
  logger: { info: () => {} },
})
await proxy.start()

const get = (path) => new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port: PROXY_PORT, path }, (res) => {
    let b = ''
    res.on('data', (c) => (b += c))
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: b }))
  }).on('error', reject)
})

// 1) plain status
const s1 = await get('/__status')
assert.equal(s1.status, 200)
assert.equal(s1.headers['access-control-allow-origin'], '*')
const j1 = JSON.parse(s1.body)
assert.equal(j1.listen.ok, true)
assert.equal(j1.cookie.ok, false, 'no cookie before any traffic')

// 2) status with probe (harness reachable)
const s2 = await get('/__status?probe=1')
const j2 = JSON.parse(s2.body)
assert.equal(j2.probe.ok, true)
assert.equal(j2.probe.status, 401, 'probe reaches the harness (401 = alive but unauthenticated)')

// 3) normal traffic still proxies
const s3 = await get('/')
assert.equal(s3.status, 200)
assert.equal(s3.body, 'OK')

// 4) after traffic the cookie is recorded
const j4 = JSON.parse((await get('/__status')).body)
assert.equal(j4.cookie.ok, true)
assert.equal(j4.stats.requests >= 1, true)

// 5) probe against a dead target reports failure, not a hang
const dead = createTrustnetProxy({ listenIp: '127.0.0.1', listenPort: 18968, target: '127.0.0.1:1', launchUrl: '', logger: { info: () => {} } })
await dead.start()
const s5 = await new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port: 18968, path: '/__status?probe=1' }, (res) => {
    let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => resolve(JSON.parse(b)))
  }).on('error', reject)
})
assert.equal(s5.probe.ok, false)
assert.ok(s5.probe.ms < 4000, 'probe must time out fast')
await dead.stop()

await proxy.stop()
harness.closeAllConnections?.()
await new Promise((r) => harness.close(r))
console.log('STATUS CHECKS PASSED')
console.log(JSON.stringify({ j1, j2, j4, dead: s5 }, null, 2))
process.exit(0)
