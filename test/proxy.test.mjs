import http from 'node:http'
import assert from 'node:assert/strict'
import { createTrustnetProxy } from '../lib/proxy.js'

const TOKEN = 'test-token-123'
const COOKIE = 'dsh_session=deadbeef'

/** A fake Harness: token exchange on GET /, cookie required everywhere else. */
function startFakeHarness(port) {
  const server = http.createServer((req, res) => {
    const host = req.headers.host
    const url = new URL(req.url, 'http://' + host)
    if (req.method === 'GET' && url.pathname === '/' && url.searchParams.get('token') === TOKEN) {
      res.writeHead(302, { 'set-cookie': COOKIE + '; Path=/; HttpOnly', location: './' })
      return res.end()
    }
    const cookie = String(req.headers.cookie ?? '')
    if (!cookie.includes(COOKIE)) {
      res.writeHead(401, { 'content-type': 'text/plain' })
      return res.end('dsh web authentication required')
    }
    res.writeHead(200, { 'content-type': 'text/plain' })
    res.end('HARNESS_OK host=' + host)
  })
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)))
}

function get(port, path = '/') {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path }, (res) => {
      let body = ''
      res.on('data', (c) => (body += c))
      res.on('end', () => resolve({ status: res.statusCode, body }))
    }).on('error', reject)
  })
}

const HARNESS_PORT = 17844
const PROXY_PORT = 17845

const harness = await startFakeHarness(HARNESS_PORT)
const proxy = createTrustnetProxy({
  listenIp: '127.0.0.1',
  listenPort: PROXY_PORT,
  target: '127.0.0.1:' + HARNESS_PORT,
  launchUrl: 'http://127.0.0.1:' + HARNESS_PORT + '/?token=' + TOKEN,
  logger: { info: () => {} },
})
await proxy.start()

// 1) First request has no cookie: proxy must auto-exchange and retry.
const first = await get(PROXY_PORT)
assert.equal(first.status, 200, 'expected 200 after automatic cookie exchange')
assert.match(first.body, /HARNESS_OK/)
assert.match(first.body, new RegExp('host=127\.0\.0\.1:' + HARNESS_PORT), 'Host header must be rewritten to the target authority')

// 2) Second request reuses the stored cookie.
const second = await get(PROXY_PORT)
assert.equal(second.status, 200)

const status = proxy.status()
assert.equal(status.listen.ok, true)
assert.equal(status.cookie.ok, true)
assert.equal(status.stats.requests >= 2, true)

await proxy.stop()
harness.close()
console.log('ALL CHECKS PASSED')
console.log(JSON.stringify(status, null, 2))
