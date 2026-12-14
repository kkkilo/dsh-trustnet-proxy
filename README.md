# dsh-plugin-trustnet-proxy

**Trust a network, not a token.**

Harness normally prints a URL carrying a per-process token, and every new browser session has to be handed that URL again. This plugin lets a private network you already trust reach Harness directly, so access is decided by "which network you are on" instead of "which token you hold".

## How it works

```
device ──▶ <bound address>:<port> (this plugin) ──▶ 127.0.0.1:<live port> (Harness)
```

For every request the plugin:

1. terminates the connection on the address you bound it to;
2. rewrites `Host`, `Origin` and `Referer` to Harness's own authority;
3. attaches a session cookie obtained from Harness automatically;
4. streams the response back, including WebSocket upgrades.

When Harness rejects the cookie, the plugin re-exchanges it once and retries. Both the port and the token are read from the running Host on every use, so a Host restart never leaves it pointing at a stale target.

## Install

1. Add the package in the Plugins page (package name, or a git spec pointing at a tagged commit).
2. Restart Harness once — the server half does not hot-reload.
3. Open Settings → 信任网络代理.

No build step is required: `lib/` is committed and shipped as-is.

## Configure

| Field | Required | Default | Meaning |
| --- | --- | --- | --- |
| 访问地址 | yes | — | An address of this machine on the network you want to expose to |
| 端口 | no | 80 | Port bound on that address |

Use **+ 添加地址** to bind more than one address; each row is an independent listener.

Advanced overrides for the target address and the token exist, but both are derived from the running Host and normally left empty.

Settings are stored in `$DSH_HOME/trustnet-proxy.json` and applied immediately.

## What "trust the network" means here

The plugin binds exactly the address you give it, and nothing else. Whatever can route to that address can use Harness — no second factor, no per-device list.

So the boundary is the network itself:

- if the address is only reachable inside your private network, only that network is exposed;
- if the address is reachable more widely, so is Harness;
- the plugin's configuration endpoint is reachable through the same path and carries no separate authentication.

There is deliberately no allow-list and no fallback mode. If the address is wrong or the port is taken, the listener fails and reports it instead of exposing something you did not ask for.

## Compatibility

The plugin integrates through Host internals rather than a published extension API:

- `webServer.register({ kind, path, handler })`, `webServer.port / host / protocol`
- token entry URL: `connection.authenticatedUrl()` on older releases, or the `webserver/entry-url` event (0.3+)
- client loader registration through `window.__ModuleLoader__.load`
- the `settings.section` slot, `require('react')`

Those are stable enough in practice but not contractual. After a Harness upgrade, the failure modes are quiet:

| Symptom | Likely cause |
| --- | --- |
| Section missing from Settings | client slot or loader contract changed |
| Saving reports 404 | server route registration changed |
| Proxy starts but every page request 403s | header rewrite no longer matches the trust fence |

Tested against the Harness release noted in `engines.dsh`.

## Troubleshooting

| Light | Meaning |
| --- | --- |
| 访问地址 red | bind failed — the address is not on this machine, or the port is in use |
| Harness Web 服务 red | the probe could not reach Harness on the derived port |
| Harness Web Token red | the Host did not yield a token |
| Harness Web 服务 amber | reachable but unauthenticated; the cookie exchange is not completing |

The proxy exposes a read-only diagnostics endpoint on the bound address:

```
GET /__status           health + recent request log
GET /__status?probe=1   the same, plus one live probe of Harness
```

A recent entry with `status: 0` means a request never completed; `502` means Harness was unreachable.

## Development

```sh
npm run build   # optional: rebuild lib/client.js from client/src
npm test        # proxy, upgrade, status, origin rewrite, listeners, state
```
