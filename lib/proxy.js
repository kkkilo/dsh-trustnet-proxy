import http from 'node:http'
import net from 'node:net'

const DEFAULT_PORT = 80
const EXCHANGE_TIMEOUT_MS = 5000

/** Parse "host:port" with a fallback port. */
export function parseTarget(target) {
  const raw = String(target ?? '').trim()
  if (!raw) throw new Error('target is required, e.g. 127.0.0.1:1484')
  const idx = raw.lastIndexOf(':')
  if (idx === -1) return { host: raw, port: 80, authority: raw + ':80' }
  const host = raw.slice(0, idx).replace(/^\[|\]$/g, '')
  const port = Number(raw.slice(idx + 1))
  if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error('target port is invalid: ' + raw)
  return { host, port, authority: raw }
}

/**
 * Exchange the launch URL token for a session cookie against the real Harness.
 * The Host header is rewritten to the target authority so the cookie's audience matches.
 */
export async function exchangeCookie({ target, launchUrl, timeoutMs = EXCHANGE_TIMEOUT_MS }) {
  if (!launchUrl) throw new Error('launchUrl is empty')
  const src = new URL(launchUrl)
  const token = src.searchParams.get('token')
  if (!token) throw new Error('launchUrl has no ?token=')

  const { host, port, authority } = parseTarget(target)
  return await new Promise((resolve, reject) => {
    const req = http.request({
      agent: false, // never reuse an upstream socket: a restarted Host leaves zombies
      host,
      port,
      method: 'GET',
      path: '/?token=' + encodeURIComponent(token),
      headers: { Host: authority },
      timeout: timeoutMs,
    }, (res) => {
      res.resume()
      const raw = res.headers['set-cookie']
      const cookie = Array.isArray(raw) ? raw.map((c) => c.split(';')[0]).join('; ') : String(raw ?? '').split(';')[0]
      if (!cookie) return reject(new Error('token exchange returned no cookie (HTTP ' + res.statusCode + ')'))
      resolve(cookie)
    })
    req.on('timeout', () => req.destroy(new Error('token exchange timed out')))
    req.on('error', reject)
    req.end()
  })
}

/** Minimal HTTP/WebSocket reverse proxy that injects a cookie and reports status. */
export function createTrustnetProxy({ listeners, listenIp, listenPort = DEFAULT_PORT, target, launchUrl, logger = console }) {
  // One listening socket per entry; an omitted port falls back to 80 so that
  // plain http://<ip> works without a suffix.
  const bindings = (Array.isArray(listeners) && listeners.length
    ? listeners
    : [{ ip: listenIp, port: listenPort }]
  ).map((entry) => ({
    ip: String(entry?.ip ?? '').trim(),
    port: Number(entry?.port) > 0 ? Number(entry.port) : DEFAULT_PORT,
  })).filter((entry) => entry.ip)
  // target and launchUrl may be providers so the live port/token are read on
  // every use instead of being frozen at plugin start.
  const resolveTarget = () => (typeof target === 'function' ? target() : target)
  const resolveLaunchUrl = () => (typeof launchUrl === 'function' ? launchUrl() : launchUrl)
  const upstreamNow = () => parseTarget(resolveTarget())
  const upstream = upstreamNow()
  let cookie = ''
  let lastError = ''
  let stats = { requests: 0, authenticated: 0, failures: 0 }
  /** Ring buffer of the last requests, for diagnosing a stuck page. */
  const recent = []
  const record = (entry) => {
    recent.push(entry)
    if (recent.length > 24) recent.shift()
  }
  /** State of every bound socket, in configuration order. */
  const sockets = bindings.map((binding) => ({
    ...binding,
    server: null,
    ok: false,
    error: '',
  }))
  const listening = () => sockets.length > 0 && sockets.every((s) => s.ok)

  /** One-shot connectivity probe against the real Harness. */
  function probeUpstream() {
    const started = Date.now()
    return new Promise((resolve) => {
      const up = upstreamNow()
      const req = http.request({
      agent: false, // never reuse an upstream socket: a restarted Host leaves zombies
        host: up.host,
        port: up.port,
        method: 'GET',
        path: '/',
        headers: { Host: up.authority, ...(cookie ? { cookie } : {}) },
        timeout: 3000,
      }, (res) => {
        res.resume()
        resolve({ ok: true, status: res.statusCode, ms: Date.now() - started })
      })
      req.on('timeout', () => req.destroy(new Error('probe timed out')))
      req.on('error', (error) => resolve({ ok: false, error: String(error?.message ?? error), ms: Date.now() - started }))
      req.end()
    })
  }

  const statusPayload = () => {
    let tokenReady = false
    try { tokenReady = Boolean(resolveLaunchUrl()) } catch { tokenReady = false }
    return {
    listen: {
      ok: listening(),
      // Single-listener shape stays for compatibility; listeners carries the rest.
      address: sockets.length === 1 ? sockets[0].ip + ':' + sockets[0].port : sockets.map((s) => s.ip + ':' + s.port).join(', '),
      error: listening() ? '' : (sockets.find((s) => !s.ok)?.error || lastError),
      listeners: sockets.map((s) => ({ ip: s.ip, port: s.port, ok: s.ok, error: s.error })),
    },
    target: { ok: Boolean(upstream), address: resolveTarget() },
    cookie: { ok: Boolean(cookie), error: lastError },
    stats,
    recent: recent.slice(-24),
    // Derived values the client may display; the launch token is never serialized.
    auto: {
      target: resolveTarget(),
      tokenReady,
    },
  }
  }

  const proxyRequest = (clientReq, clientRes, attempt = 0) => {
    // Same-origin diagnostics for the client half; nothing sensitive is returned.
    if (clientReq.method === 'GET' && clientReq.url.startsWith('/__status')) {
      const withProbe = clientReq.url.includes('probe=1')
      const send = (extra) => {
        clientRes.writeHead(200, {
          'content-type': 'application/json; charset=utf-8',
          'access-control-allow-origin': '*',
          'cache-control': 'no-store',
        })
        clientRes.end(JSON.stringify({ ...statusPayload(), ...extra }))
      }
      if (!withProbe) return send({})
      return void probeUpstream().then((probe) => send({ probe }))
    }
    stats.requests += 1
    const startedAt = Date.now()
    const shortPath = String(clientReq.url ?? '/').slice(0, 80)
    record({ at: startedAt, method: clientReq.method, path: shortPath, status: 0, ms: 0 })
    const log = recent[recent.length - 1]
    const up = upstreamNow()
    const headers = { ...clientReq.headers, host: up.authority }
    // The Host/Origin fence compares Origin against the bound authority, so the
    // browser's own origin (100.x) must be rewritten too, or every /api call 403s.
    const origin = 'http://' + up.authority
    if (headers.origin) headers.origin = origin
    if (headers.referer) headers.referer = origin + '/'
    if (cookie) headers.cookie = cookie

    const upstreamReq = http.request({
      agent: false, // fresh connection per request (see above)
      host: up.host,
      port: up.port,
      method: clientReq.method,
      path: clientReq.url,
      headers,
    }, async (upstreamRes) => {
      if (upstreamRes.statusCode === 401 && launchUrl && attempt === 0) {
        upstreamRes.resume()
        try {
          cookie = await exchangeCookie({ target: resolveTarget(), launchUrl: resolveLaunchUrl() })
          lastError = ''
          return proxyRequest(clientReq, clientRes, attempt + 1)
        } catch (error) {
          lastError = String(error?.message ?? error)
          clientRes.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' })
          return clientRes.end('trustnet-proxy: Harness rejected the cookie and re-exchange failed: ' + lastError)
        }
      }
      if (upstreamRes.statusCode !== 401) stats.authenticated += 1
      else stats.failures += 1
      log.status = upstreamRes.statusCode ?? 0
      log.ms = Date.now() - startedAt
      clientRes.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers)
      upstreamRes.pipe(clientRes)
    })

    upstreamReq.on('error', (error) => {
      stats.failures += 1
      lastError = String(error?.message ?? error)
      if (!clientRes.headersSent) {
        clientRes.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' })
        clientRes.end('trustnet-proxy: upstream unreachable — ' + lastError)
      } else {
        clientRes.destroy()
      }
    })
    clientReq.pipe(upstreamReq)
  }

  function attachUpgrade(server) {
    server.on('upgrade', (req, socket, head) => {
    const up = upstreamNow()
    const upstreamSocket = net.connect(up.port, up.host, () => {
      const lines = [req.method + ' ' + req.url + ' HTTP/1.1']
      const headers = { ...req.headers, host: up.authority }
      const origin = 'http://' + up.authority
      if (headers.origin) headers.origin = origin
      if (headers.referer) headers.referer = origin + '/'
      if (cookie) headers.cookie = cookie
      for (const [key, value] of Object.entries(headers)) {
        lines.push(key + ': ' + value)
      }
      upstreamSocket.write(lines.join('\r\n') + '\r\n\r\n')
      if (head?.length) upstreamSocket.write(head)
      upstreamSocket.pipe(socket)
      socket.pipe(upstreamSocket)
    })
      const drop = () => { upstreamSocket.destroy(); socket.destroy() }
      upstreamSocket.on('error', drop)
      socket.on('error', drop)
      socket.on('close', drop)
      upstreamSocket.on('close', drop)
    })
  }

  return {
    async start() {
      for (const entry of sockets) {
        entry.server = http.createServer(proxyRequest)
        attachUpgrade(entry.server)
        await new Promise((resolve) => {
          const onError = (error) => {
            entry.ok = false
            entry.error = 'listen failed: ' + String(error?.message ?? error)
            lastError = entry.error
            logger.warn?.('[trustnet-proxy] ' + entry.error)
            resolve()
          }
          entry.server.once('error', onError)
          entry.server.listen(entry.port, entry.ip, () => {
            entry.server.removeListener('error', onError)
            entry.ok = true
            entry.error = ''
            logger.info?.('[trustnet-proxy] listening on ' + entry.ip + ':' + entry.port)
            resolve()
          })
        })
      }
      if (sockets.every((s) => s.ok)) lastError = ''
      return sockets.every((s) => s.ok)
    },
    async stop() {
      await Promise.all(sockets.map((entry) => new Promise((resolve) => {
        const server = entry.server
        entry.ok = false
        if (!server) return resolve()
        server.closeAllConnections?.()
        const timer = setTimeout(() => resolve(), 2000)
        server.close(() => { clearTimeout(timer); resolve() })
      })))
    },
    status: statusPayload,
    probe: probeUpstream,
  }
}