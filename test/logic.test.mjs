import assert from 'node:assert/strict'
import { evaluate, overall, statusUrl } from '../lib/logic.js'

// Healthy payload with a successful probe.
const healthy = {
  listen: { ok: true, address: '100.64.0.12:1485', error: '' },
  target: { ok: true, address: '127.0.0.1:1484' },
  cookie: { ok: true, error: '' },
  stats: { requests: 4, authenticated: 4, failures: 0 },
  probe: { ok: true, status: 200, ms: 12 },
}
const rowsOk = evaluate(healthy, { listenIp: '100.64.0.12', listenPort: 1485 })
assert.equal(overall(rowsOk), 'ok')
assert.ok(rowsOk.some((r) => r.id === 'harness' && r.level === 'ok'))

// 401 means alive but unauthenticated -> warn, not bad.
const noCookie = { ...healthy, cookie: { ok: false, error: '' }, probe: { ok: true, status: 401, ms: 5 } }
const rowsWarn = evaluate(noCookie, { listenIp: '100.64.0.12', listenPort: 1485 })
assert.equal(overall(rowsWarn), 'warn')
assert.ok(rowsWarn.some((r) => r.id === 'harness' && r.level === 'warn'))

// Unreachable harness -> bad, with a hint.
const dead = { ...healthy, probe: { ok: false, error: 'ECONNREFUSED', ms: 3 } }
const rowsBad = evaluate(dead, { listenIp: '100.64.0.12', listenPort: 1485 })
assert.equal(overall(rowsBad), 'bad')
assert.ok(rowsBad.find((r) => r.id === 'harness').hint.length > 0)

// No payload at all (proxy not reachable).
const rowsNull = evaluate(null, {})
assert.equal(overall(rowsNull), 'bad')
assert.equal(rowsNull[0].id, 'proxy')

// Listen address mismatch is surfaced.
const moved = { ...healthy, listen: { ok: true, address: '0.0.0.0:1485' } }
assert.ok(evaluate(moved, { listenIp: '100.64.0.12', listenPort: 1485 }).some((r) => r.id === 'mismatch'))

// URL builder
assert.equal(statusUrl('100.64.0.12', 1485, false), 'http://100.64.0.12:1485/__status')
assert.equal(statusUrl('', undefined, true), 'http://127.0.0.1:80/__status?probe=1')

console.log('LOGIC CHECKS PASSED')
