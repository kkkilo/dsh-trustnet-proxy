import http from 'node:http'
import assert from 'node:assert/strict'
import { createTrustnetProxy } from '../lib/proxy.js'

const A = 18976
const B = 18977
const PROXY = 18978

const mk = (port, label) => {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain' })
    res.end(label)
  })
  return new Promise((r) => server.listen(port, '127.0.0.1', () => r(server)))
}

const a = await mk(A, 'A')
const b = await mk(B, 'B')

let current = A
const proxy = createTrustnetProxy({
  listenIp: '127.0.0.1',
  listenPort: PROXY,
  target: () => '127.0.0.1:' + current,   // provider, not a fixed string
  launchUrl: '',
  logger: { info: () => {} },
})
await proxy.start()

const get = () => new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port: PROXY, path: '/' }, (res) => {
    let body = ''
    res.on('data', (c) => (body += c))
    res.on('end', () => resolve(body))
  }).on('error', reject)
})

assert.equal(await get(), 'A')
current = B
assert.equal(await get(), 'B', 'provider target must be re-read on each request')

const status = proxy.status()
assert.equal(status.target.address, '127.0.0.1:' + B, 'status must report the live target')

await proxy.stop()
a.close(); b.close()
console.log('DYNAMIC CHECK PASSED')
process.exit(0)
