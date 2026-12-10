import http from 'node:http'
import assert from 'node:assert/strict'
import { createTrustnetProxy } from '../lib/proxy.js'

const UP = 18996
const PX = 18997

// Upstream echoes the headers it received, so we can assert the rewrite.
const upstream = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'application/json' })
  res.end(JSON.stringify({ host: req.headers.host, origin: req.headers.origin ?? null, referer: req.headers.referer ?? null }))
})
await new Promise((r) => upstream.listen(UP, '127.0.0.1', r))

const proxy = createTrustnetProxy({
  listeners: [{ ip: '127.0.0.1', port: PX }],
  target: '127.0.0.1:' + UP,
  launchUrl: '',
  logger: { info: () => {}, warn: () => {} },
})
await proxy.start()

const got = await new Promise((resolve, reject) => {
  const req = http.request({
    host: '127.0.0.1', port: PX, method: 'POST', path: '/api/x',
    headers: {
      origin: 'http://100.123.211.5',
      referer: 'http://100.123.211.5/settings',
      'content-type': 'application/json',
    },
  }, (res) => {
    let body = ''
    res.on('data', (c) => (body += c))
    res.on('end', () => resolve(JSON.parse(body)))
  })
  req.on('error', reject)
  req.end('{}')
})

assert.equal(got.host, '127.0.0.1:' + UP, 'Host must be the upstream authority')
assert.equal(got.origin, 'http://127.0.0.1:' + UP, 'Origin must be rewritten to the upstream authority')
assert.equal(got.referer, 'http://127.0.0.1:' + UP + '/', 'Referer must be rewritten too')

await proxy.stop()
upstream.closeAllConnections?.()
await new Promise((r) => upstream.close(r))
console.log('ORIGIN REWRITE CHECK PASSED')
process.exit(0)
