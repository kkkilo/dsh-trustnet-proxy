/**
 * Pure presentation logic for the status panel.
 * Kept free of React so it can be unit-tested without a browser.
 */

/** @typedef {'ok'|'warn'|'bad'} Level */

/**
 * Turn a /__status payload into ordered, human-readable rows.
 * @param {any} payload - parsed /__status response, or null when unreachable.
 * @param {{listenIp?: string, listenPort?: number}} expected
 */
export function evaluate(payload, expected = {}) {
  if (!payload) {
    return [{
      id: 'proxy',
      level: 'bad',
      label: '代理',
      detail: '连不上本插件的状态接口',
      hint: '检查“监听 IP/端口”是否与手机访问的一致，以及 Tailscale 是否在线。',
    }]
  }

  const rows = []
  const addr = expected.listenIp ? expected.listenIp + ':' + (expected.listenPort ?? 80) : ''

  rows.push(payload.listen?.ok
    ? { id: 'listen', level: 'ok', label: '监听', detail: '已在 ' + payload.listen.address + ' 上等待连接', hint: '' }
    : { id: 'listen', level: 'bad', label: '监听', detail: payload.listen?.error || '未能绑定端口', hint: '端口被占用，或该 IP 不在本机网卡上。' })

  rows.push(payload.target?.ok
    ? { id: 'target', level: 'ok', label: '目标', detail: '转发到 ' + payload.target.address, hint: '' }
    : { id: 'target', level: 'bad', label: '目标', detail: '目标地址无效', hint: '检查“目标地址”是否为 host:port。' })

  if (payload.probe) {
    const p = payload.probe
    if (p.ok && p.status === 401) {
      rows.push({ id: 'harness', level: 'warn', label: 'Harness', detail: '端口通，但未通过认证（' + p.ms + 'ms）', hint: '粘贴一条新的 Token 链接，或等它自动换取。' })
    } else if (p.ok) {
      rows.push({ id: 'harness', level: 'ok', label: 'Harness', detail: '可达（HTTP ' + p.status + '，' + p.ms + 'ms）', hint: '' })
    } else {
      rows.push({ id: 'harness', level: 'bad', label: 'Harness', detail: '连不上（' + (p.error || '未知错误') + '）', hint: '确认 DeepSeek Harness 正在运行，且目标端口正确。' })
    }
  }

  rows.push(payload.cookie?.ok
    ? { id: 'cookie', level: 'ok', label: '登录态', detail: '已取得有效 Cookie', hint: '' }
    : { id: 'cookie', level: 'warn', label: '登录态', detail: payload.cookie?.error || '尚未取得 Cookie', hint: '把 dsh web 打印的 ?token= 链接粘贴到“Token 链接”。' })

  if (payload.stats && payload.stats.requests > 0) {
    rows.push({
      id: 'traffic',
      level: payload.stats.failures > 0 ? 'warn' : 'ok',
      label: '流量',
      detail: '请求 ' + payload.stats.requests + ' / 成功 ' + payload.stats.authenticated + ' / 失败 ' + payload.stats.failures,
      hint: payload.stats.failures > 0 ? '有请求失败，先用“检测”定位是目标还是登录态。' : '',
    })
  }

  if (addr && payload.listen?.address && payload.listen.address !== addr) {
    rows.push({ id: 'mismatch', level: 'warn', label: '地址不一致', detail: '实际监听 ' + payload.listen.address + '，配置为 ' + addr, hint: '重启后才会按新配置绑定。' })
  }

  return rows
}

/** Overall light: worst row wins. */
export function overall(rows) {
  if (rows.some((r) => r.level === 'bad')) return 'bad'
  if (rows.some((r) => r.level === 'warn')) return 'warn'
  return 'ok'
}

/** Build the status URL for a given listen address. */
export function statusUrl(listenIp, listenPort, withProbe) {
  const host = listenIp || '127.0.0.1'
  const port = listenPort ?? 80
  return 'http://' + host + ':' + port + '/__status' + (withProbe ? '?probe=1' : '')
}
