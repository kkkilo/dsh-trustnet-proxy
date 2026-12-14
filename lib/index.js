import os from 'node:os'
import path from 'node:path'
import { createTrustnetProxy } from './proxy.js'
import { resolveAuthenticatedUrl } from './launch-url.js'
import { normalizeListeners, readState, writeState } from './state.js'

export const name = 'trustnet-proxy'
export const inject = ['webServer', 'connection']

const STATE_ROUTE = '/_trustnet/state'
const CONFIG_ROUTE = '/_trustnet/config'
const BODY_LIMIT = 64 * 1024

/** Wildcard binds cannot be dialled; the in-process route is loopback. */
function dialHost(host) {
  const value = String(host ?? '').trim()
  if (!value || value === '0.0.0.0' || value === '::' || value === '[::]') return '127.0.0.1'
  return value
}

function stateFile() {
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(home, 'trustnet-proxy.json')
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > BODY_LIMIT) {
        reject(new Error('body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function json(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(value))
}

export function apply(ctx, config) {
  const file = stateFile()
  const saved = readState(file)
  const seed = saved?.listeners?.length
    ? saved.listeners
    : normalizeListeners(
      Array.isArray(config?.listeners) && config.listeners.length
        ? config.listeners
        : [{ ip: config?.listenIp, port: config?.listenPort }],
    )

  let listeners = seed
  let proxy = null
  let lastError = ''

  const derivedTarget = () => dialHost(ctx.webServer?.host) + ':' + ctx.webServer?.port
  const deriveLaunchUrl = () => {
    const base = (ctx.webServer?.protocol ?? 'http:') + '//' + dialHost(ctx.webServer?.host) + ':' + ctx.webServer?.port
    return resolveAuthenticatedUrl(ctx, base)
  }
  const tokenReady = () => {
    try {
      return Boolean(deriveLaunchUrl())
    } catch {
      return false
    }
  }

  const snapshot = () => ({
    listeners,
    derived: {
      target: derivedTarget(),
      tokenReady: tokenReady(),
    },
    status: proxy?.status() ?? { listen: { ok: false, address: '', error: lastError, listeners: [] } },
  })

  async function startProxy() {
    if (proxy) {
      await proxy.stop()
      proxy = null
    }
    if (!listeners.length) {
      lastError = '未配置访问地址'
      return
    }
    if (!ctx.webServer?.port) {
      lastError = 'Harness Web 服务尚未就绪'
      return
    }
    const instance = createTrustnetProxy({
      listeners,
      target: () => (config?.target || derivedTarget()),
      launchUrl: () => (config?.launchUrl || deriveLaunchUrl()),
      logger: ctx.logger ?? console,
    })
    const ok = await instance.start()
    proxy = instance
    lastError = ok ? '' : (instance.status().listen.error || '监听失败')
  }

  ctx.effect(() => {
    startProxy().catch((error) => { lastError = String(error?.message ?? error) })
    return () => proxy?.stop()
  }, 'trustnet-proxy listeners')

  ctx.inject(['webServer'], (scoped) => {
    scoped.effect(() => scoped.webServer.register({
      kind: 'exact',
      path: STATE_ROUTE,
      handler: async (req, res) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          res.writeHead(405, { allow: 'GET, HEAD' })
          return res.end()
        }
        try {
          const payload = snapshot()
          if (String(req.url ?? '').includes('probe=1') && proxy) {
            try {
              payload.probe = await proxy.probe()
            } catch (error) {
              payload.probe = { ok: false, error: String(error?.message ?? error), ms: 0 }
            }
          }
          json(res, 200, payload)
        } catch (error) {
          json(res, 500, { error: String(error?.message ?? error) })
        }
      },
    }), 'trustnet: state route')

    scoped.effect(() => scoped.webServer.register({
      kind: 'exact',
      path: CONFIG_ROUTE,
      handler: async (req, res) => {
        if (req.method !== 'POST') {
          res.writeHead(405, { allow: 'POST' })
          return res.end()
        }
        try {
          const body = JSON.parse(await readBody(req) || '{}')
          const next = normalizeListeners(body.listeners)
          if (!next.length) return json(res, 400, { error: '至少需要一个访问地址' })
          writeState(file, { listeners: next })
          listeners = next
          await startProxy()
          json(res, 200, snapshot())
        } catch (error) {
          json(res, 400, { error: String(error?.message ?? error) })
        }
      },
    }), 'trustnet: config route')
  })
}
