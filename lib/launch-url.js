/**
 * Resolve a Harness URL carrying the per-process launch token.
 *
 * Older releases expose connection.authenticatedUrl(baseUrl). Newer releases
 * moved token handling to @deepseek-ai/dsh-host-authentication-token and
 * publish signed entry URLs through the webserver/entry-url event.
 */
export function resolveAuthenticatedUrl(ctx, baseUrl) {
  if (typeof ctx?.connection?.authenticatedUrl === 'function') {
    return ctx.connection.authenticatedUrl(baseUrl)
  }

  const entries = []
  if (typeof ctx?.emit === 'function') {
    ctx.emit(ctx.webServer, 'webserver/entry-url', baseUrl, entries)
  }

  const root = new URL(baseUrl)
  for (const entry of entries) {
    try {
      const url = new URL(entry?.url)
      if (
        url.origin === root.origin
        && url.pathname === root.pathname
        && url.searchParams.getAll('token').length === 1
        && Boolean(url.searchParams.get('token'))
      ) {
        return url.href
      }
    } catch {
      // ignore malformed entry
    }
  }

  throw new Error('Harness did not provide a token entry URL')
}
