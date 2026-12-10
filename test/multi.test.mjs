import http from 'node:http'
import assert from 'node:assert/strict'
import { createTrustnetProxy } from '../lib/proxy.js'

const TARGET = 18986
const L1 = 18987
const L2 = 18988
const BAD = 18989 // nothing listens here yet -> bind conflict simulation later

const target = http.createServer((req, res) => { res.writeHead(200); res.end('UP') })
await new Promise((r) => target.listen(TARGET, '127.0.0.1', r))

const proxy = createTrustnetProxy({
  listeners: [
    { ip: '127.0.0.1', port: L1 },
    { ip: '127.0.0.1', port: L2 },
  ],
  target: '127.0.0.1:' + TARGET,
  launchUrl: '',
  logger: { info: () => {}, warn: () => {} },
})

const started = await proxy.start()
assert.equal(started, true)

const got = []
for (const port of [L1, L2]) {
  got.push(await new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: '/' }, (res) => {
      let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => resolve(b))
    }).on('error', reject)
  }))
}
assert.deepEqual(got, ['UP', 'UP'], 'every listener must proxy to the same target')

const status = proxy.status()
assert.equal(status.listen.ok, true)
assert.equal(status.listen.listeners.length, 2)
assert.deepEqual(status.listen.listeners.map((l) => l.port), [L1, L2])

// A second proxy on an occupied port must report that listener as failed, not throw.
const clash = createTrustnetProxy({
  listeners: [{ ip: '127.0.0.1', port: L1 }],
  target: '127.0.0.1:' + TARGET,
  launchUrl: '',
  logger: { info: () => {}, warn: () => {} },
})
const clashStarted = await clash.start()
assert.equal(clashStarted, false)
assert.equal(clash.status().listen.ok, false)
assert.match(clash.status().listen.error, /EADDRINUSE|listen failed/i)
await clash.stop()

await proxy.stop()
target.closeAllConnections?.()
await new Promise((r) => target.close(r))
console.log('MULTI-LISTENER CHECK PASSED')
process.exit(0)
