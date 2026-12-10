import http from 'node:http'
import net from 'node:net'
import assert from 'node:assert/strict'
import { createTrustnetProxy } from '../lib/proxy.js'

const TOKEN = 'tok'
const COOKIE = 'dsh_session=abc'
const HARNESS_PORT = 18946
const PROXY_PORT = 18947

// Hard stop: a leaked socket must never hang the test run.
const bail = setTimeout(() => { console.error('FORCED EXIT (timeout)'); process.exit(2) }, 12000)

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

let seen = null
harness.on('upgrade', (req, socket) => {
  seen = { cookie: req.headers.cookie, host: req.headers.host, url: req.url }
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n')
  socket.write('HELLO')
})

await new Promise((r) => harness.listen(HARNESS_PORT, '127.0.0.1', r))

const proxy = createTrustnetProxy({
  listenIp: '127.0.0.1',
  listenPort: PROXY_PORT,
  target: '127.0.0.1:' + HARNESS_PORT,
  launchUrl: 'http://127.0.0.1:' + HARNESS_PORT + '/?token=' + TOKEN,
  logger: { info: () => {} },
})
await proxy.start()

await new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port: PROXY_PORT, path: '/' }, (res) => { res.resume(); res.on('end', resolve) }).on('error', reject)
})

const result = await new Promise((resolve, reject) => {
  const socket = net.connect(PROXY_PORT, '127.0.0.1', () => {
    socket.write('GET /api/remote.mux HTTP/1.1\r\nHost: 100.64.0.12:1485\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n')
  })
  let data = ''
  const timer = setTimeout(() => { socket.destroy(); reject(new Error('upgrade timeout')) }, 4000)
  socket.on('data', (chunk) => {
    data += chunk.toString()
    if (data.includes('HELLO')) { clearTimeout(timer); socket.destroy(); resolve(data) }
  })
  socket.on('error', reject)
})

assert.match(result, /101 Switching Protocols/)
assert.ok(seen, 'upgrade must reach the target')
assert.equal(seen.cookie, COOKIE, 'cookie must be injected on upgrade')
assert.equal(seen.host, '127.0.0.1:' + HARNESS_PORT, 'Host must be rewritten on upgrade')

clearTimeout(bail)
console.log('UPGRADE CHECK PASSED', JSON.stringify(seen))
process.exit(0)
