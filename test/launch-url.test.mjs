import assert from 'node:assert/strict'
import { resolveAuthenticatedUrl } from '../lib/launch-url.js'

const base = 'http://127.0.0.1:1234'

// Old DSH: connection.authenticatedUrl exists.
{
  const ctx = { connection: { authenticatedUrl: (u) => u + '?token=old' }, webServer: {} }
  assert.equal(resolveAuthenticatedUrl(ctx, base), 'http://127.0.0.1:1234?token=old')
}

// New DSH 0.3: no connection.authenticatedUrl; collect signed entry via event.
{
  let seen = null
  const ctx = {
    connection: {},
    webServer: { marker: true },
    emit(target, event, baseUrl, entries) {
      seen = { target, event, baseUrl }
      entries.push({ label: 'dsh web', url: baseUrl + '/?token=new-token', open: true })
    },
  }
  assert.equal(resolveAuthenticatedUrl(ctx, base), 'http://127.0.0.1:1234/?token=new-token')
  assert.equal(seen.event, 'webserver/entry-url')
  assert.equal(seen.target, ctx.webServer)
}

// Entries from unrelated authorities must be ignored.
{
  const ctx = {
    connection: {},
    webServer: {},
    emit(target, event, baseUrl, entries) {
      entries.push({ url: 'http://localhost:9999/?token=wrong' })
      entries.push({ url: base + '/path/?token=wrong' })
    },
  }
  assert.throws(() => resolveAuthenticatedUrl(ctx, base), /did not provide a token entry URL/)
}

// No entry at all still throws a clear error.
assert.throws(() => resolveAuthenticatedUrl({ connection: {}, webServer: {}, emit() {} }, base), /did not provide/)

console.log('LAUNCH-URL CHECKS PASSED')
