# dsh-plugin-trustnet-proxy

**信任网络，而不是 Token。/ Trust a network, not a token.**

DeepSeek Harness 默认会打印一条带一次性进程 Token 的地址，每个新浏览器会话都要重新拿到这个地址。  
Harness normally prints a URL carrying a per-process token, and every new browser session has to be handed that URL again.

这个插件让你已经信任的私有网络直接访问 Harness，访问权限由“你在哪个网络里”决定，而不是“你手里拿着哪个 Token”。  
This plugin lets a private network you already trust reach Harness directly, so access is decided by "which network you are on" instead of "which token you hold".

## 工作原理 / How it works

```
设备 ──▶ <绑定的地址>:<端口>（本插件）──▶ 127.0.0.1:<实时端口>（Harness）
device ──▶ <bound address>:<port> (this plugin) ──▶ 127.0.0.1:<live port> (Harness)
```

每个请求会经过以下处理：  
For every request the plugin:

1. 在你绑定的地址上接受连接；  
   accepts the connection on the address you bound it to;
2. 把 `Host`、`Origin`、`Referer` 改写为 Harness 自己的地址；  
   rewrites `Host`, `Origin` and `Referer` to Harness's own authority;
3. 自动获取并附带 Harness 的会话 Cookie；  
   attaches a session cookie obtained from Harness automatically;
4. 把响应流式返回，包括 WebSocket 升级请求。  
   streams the response back, including WebSocket upgrades.

当 Harness 拒绝 Cookie 时，插件会重新换取一次并重试。端口和 Token 每次使用时都会从正在运行的 Host 读取，因此 Host 重启不会让插件继续指向旧目标。  
When Harness rejects the cookie, the plugin re-exchanges it once and retries. Both the port and the token are read from the running Host on every use, so a Host restart never leaves it pointing at a stale target.

## 安装 / Install

### 在 DeepSeek Harness 中安装 / Install in DeepSeek Harness

这个插件还没有发布到 npm，请通过 GitHub 地址安装。  
This plugin is not published to npm yet — install it from GitHub.

1. 打开 DeepSeek Harness → 插件页 → 添加插件。  
   Open DeepSeek Harness → Plugins page → Add plugin.
2. 输入下面的 git 地址（推荐带 tag，避免跟随 main 变动）：  
   Enter the git spec below (pinning a tag is recommended so you do not follow moving main):

   ```
   github:kkkilo/dsh-trustnet-proxy#v0.1.1
   ```

   如果输入框要求完整 URL，也可以填写：  
   If the input expects a full URL, use:

   ```
   https://github.com/kkkilo/dsh-trustnet-proxy
   ```

3. 等安装完成后，重启一次 Harness —— 服务端部分不会热重载。  
   After installation finishes, restart Harness once — the server half does not hot-reload.
4. 打开 设置 → 信任网络代理。  
   Open Settings → 信任网络代理.
5. 在“访问地址”中填写本机在该网络里的 IP（端口留空即 80），点击“保存并检测”。  
   Fill in this machine's IP on that network under "访问地址" (leave the port empty for 80), then click "保存并检测".

安装不需要构建步骤：`lib/` 已经提交并随包发布。  
No build step is required: `lib/` is committed and shipped as-is.

如果你已经有本机源码目录，也可以在“添加插件”里直接填写目录的绝对路径。  
If you already have the local source directory, you can also enter its absolute path in "Add plugin".

## 配置 / Configure

| 字段 / Field | 必填 / Required | 默认 / Default | 说明 / Meaning |
| --- | --- | --- | --- |
| 访问地址 / Access address | 是 / yes | — | 本机在要开放的网络中的地址。 / An address of this machine on the network to expose to |
| 端口 / Port | 否 / no | 80 | 在该地址上绑定的端口。 / Port bound on that address |

使用 **+ 添加地址 / + Add address** 可以绑定多个地址，每一行都是独立监听。  
Use **+ 添加地址 / + Add address** to bind more than one address; each row is an independent listener.

高级设置里可以覆盖目标地址和 Token，但它们默认从正在运行的 Host 推导，通常留空。  
Advanced overrides for the target address and the token exist, but both are derived from the running Host and normally left empty.

配置保存在 `$DSH_HOME/trustnet-proxy.json`，保存后立即生效。  
Settings are stored in `$DSH_HOME/trustnet-proxy.json` and applied immediately.

## “信任网络”在这里的含义 / What "trust the network" means here

插件只绑定你指定的地址，其他地址一概不碰。能路由到这个地址的来源都可以使用 Harness —— 没有第二重验证，也没有按设备维护的白名单。  
The plugin binds exactly the address you give it, and nothing else. Whatever can route to that address can use Harness — no second factor, no per-device list.

所以边界就在网络本身：  
So the boundary is the network itself:

- 如果这个地址只能在私有网络内到达，那么只有那个网络被开放；  
  if the address is only reachable inside your private network, only that network is exposed;
- 如果这个地址能被更广泛地访问，Harness 也会同样被访问；  
  if the address is reachable more widely, so is Harness;
- 插件的配置接口也走同一条路径，没有额外的鉴权。  
  the plugin's configuration endpoint is reachable through the same path and carries no separate authentication.

这里刻意不提供白名单和降级模式。如果地址写错或端口被占用，监听会失败并报告出来，而不会暴露你没想开放的内容。  
There is deliberately no allow-list and no fallback mode. If the address is wrong or the port is taken, the listener fails and reports it instead of exposing something you did not ask for.

## 兼容性 / Compatibility

插件通过 Host 内部接口集成，而不是通过公开发布的扩展 API：  
The plugin integrates through Host internals rather than a published extension API:

- `webServer.register({ kind, path, handler })`、`webServer.port / host / protocol`
- Token 入口地址：旧版使用 `connection.authenticatedUrl()`，0.3+ 通过 `webserver/entry-url` 事件获取  
  token entry URL: `connection.authenticatedUrl()` on older releases, or the `webserver/entry-url` event (0.3+)
- 客户端通过 `window.__ModuleLoader__.load` 注册模块  
  client loader registration through `window.__ModuleLoader__.load`
- `settings.section` 插槽和 `require('react')`  
  the `settings.section` slot, `require('react')`

这些接口在实践中足够稳定，但并非正式契约。Harness 升级后可能安静地失效：  
Those are stable enough in practice but not contractual. After a Harness upgrade, the failure modes are quiet:

| 症状 / Symptom | 可能原因 / Likely cause |
| --- | --- |
| 设置里没有这个分区 / Section missing from Settings | 客户端插槽或加载契约变了 / client slot or loader contract changed |
| 保存报 404 / Saving reports 404 | 服务端路由注册方式变了 / server route registration changed |
| 代理能启动但页面请求全 403 / Proxy starts but every page request 403s | 请求头改写跟信任检查对不上了 / header rewrite no longer matches the trust fence |

已在 `engines.dsh` 标注的 Harness 版本上测试。  
Tested against the Harness release noted in `engines.dsh`.

## 排障 / Troubleshooting

| 状态灯 / Light | 含义 / Meaning |
| --- | --- |
| 访问地址红色 / 访问地址 red | 绑定失败：地址不在本机，或端口被占用。 / bind failed — the address is not on this machine, or the port is in use |
| Harness Web 服务红色 / Harness Web 服务 red | 探测无法通过推导出的端口访问 Harness。 / the probe could not reach Harness on the derived port |
| Harness Web Token 红色 / Harness Web Token red | Host 没有提供 Token。 / the Host did not yield a token |
| Harness Web 服务黄色 / Harness Web 服务 amber | 能访问但未通过认证，Cookie 换取没有完成。 / reachable but unauthenticated; the cookie exchange is not completing |

代理在绑定地址上提供一个只读诊断接口：  
The proxy exposes a read-only diagnostics endpoint on the bound address:

```
GET /__status           健康状态 + 最近请求记录
                        health + recent request log
GET /__status?probe=1   同上，外加一次对 Harness 的实时探测
                        the same, plus one live probe of Harness
```

最近请求记录里的 `status: 0` 表示请求一直没有完成；`502` 表示 Harness 不可达。  
A recent entry with `status: 0` means a request never completed; `502` means Harness was unreachable.

## 开发 / Development

```sh
npm run build   # 可选：从 client/src 重建 lib/client.js
                # optional: rebuild lib/client.js from client/src
npm test        # 代理、升级、状态、Origin 改写、监听、状态存储
                # proxy, upgrade, status, origin rewrite, listeners, state
```