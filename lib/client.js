// Client half. Loaded as a classic script that registers a lazy factory.
window.__ModuleLoader__.load({
  id: 'dsh-plugin-trustnet-proxy',
  factory: function (require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useState } = React

    const COLORS = { ok: '#22c55e', warn: '#f59e0b', bad: '#ef4444' }
    const STATE_URL = '/_trustnet/state'
    const CONFIG_URL = '/_trustnet/config'

    const rowStyle = { display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }
    const caption = { fontSize: 12, opacity: 0.62, marginBottom: 4, display: 'block' }
    const input = {
      padding: '6px 8px', borderRadius: 6, border: '1px solid rgba(127,127,127,.35)',
      background: 'transparent', color: 'inherit', fontSize: 13,
    }
    const fieldError = { color: '#ef4444', fontSize: 12, marginLeft: 8 }
    const section = { padding: '14px 0', borderTop: '1px solid rgba(127,127,127,.18)' }

    function Dot(props) {
      return h('span', {
        style: {
          display: 'inline-block', width: 8, height: 8, borderRadius: '50%',
          background: COLORS[props.level] || '#9ca3af', flex: '0 0 auto',
        },
      })
    }

    function rows(snapshot) {
      const out = []
      const status = (snapshot && snapshot.status) || {}
      const listeners = (status.listen && status.listen.listeners) || []

      if (!listeners.length) {
        out.push({ id: 'listen', level: 'bad', label: '访问地址', detail: (status.listen && status.listen.error) || '尚未配置' })
      }
      for (const item of listeners) {
        out.push({
          id: 'listen:' + item.ip + ':' + item.port,
          level: item.ok ? 'ok' : 'bad',
          label: '访问地址',
          detail: item.ip + ':' + item.port + (item.ok ? ' 已就绪' : ' 未能监听：' + (item.error || '未知原因')),
        })
      }
      if (snapshot && snapshot.probe) {
        const p = snapshot.probe
        out.push({
          id: 'harness',
          level: p.ok ? (p.status === 401 ? 'warn' : 'ok') : 'bad',
          label: 'Harness Web 服务',
          detail: p.ok
            ? (p.status === 401 ? '可达，但需要 Token（' + p.ms + 'ms）' : '可达（HTTP ' + p.status + '，' + p.ms + 'ms）')
            : '不可达：' + (p.error || '未知错误'),
        })
      }
      const tokenReady = snapshot && snapshot.derived && snapshot.derived.tokenReady
      out.push({
        id: 'token', level: tokenReady ? 'ok' : 'bad',
        label: 'Harness Web Token',
        detail: tokenReady ? '已自动获取' : '未能取得',
      })
      return out
    }

    function overall(list) {
      if (list.some((r) => r.level === 'bad')) return 'bad'
      if (list.some((r) => r.level === 'warn')) return 'warn'
      return 'ok'
    }

    async function readJson(res, action) {
      const text = await res.text()
      let data
      try {
        data = text ? JSON.parse(text) : null
      } catch {
        throw new Error(action + '失败：服务返回了无效响应（HTTP ' + res.status + '）')
      }
      if (!res.ok) {
        throw new Error((data && data.error) || (action + '失败（HTTP ' + res.status + '）'))
      }
      if (!data || typeof data !== 'object') {
        throw new Error(action + '失败：服务返回了空响应（HTTP ' + res.status + '）')
      }
      return data
    }

    function Panel() {
      const [addresses, setAddresses] = useState([{ ip: '', port: 80 }])
      const [snapshot, setSnapshot] = useState(null)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const [advanced, setAdvanced] = useState(false)

      const load = useCallback(async (withProbe) => {
        setError('')
        try {
          const res = await fetch(STATE_URL + (withProbe ? '?probe=1' : ''), { cache: 'no-store' })
          const data = await readJson(res, '读取状态')
          setSnapshot(data)
          if (Array.isArray(data.listeners) && data.listeners.length) setAddresses(data.listeners)
        } catch (e) {
          setError(String((e && e.message) || e))
        }
      }, [])

      useEffect(() => { load(false) }, [])

      const update = (index, patch) => {
        setAddresses((prev) => prev.map((row, i) => (i === index ? Object.assign({}, row, patch) : row)))
      }

      const save = async () => {
        setBusy(true)
        setError('')
        try {
          const payload = addresses
            .map((row) => ({ ip: String(row.ip || '').trim(), port: Number(row.port) || 80 }))
            .filter((row) => row.ip)
          if (!payload.length) {
            setError('请至少填写一个访问地址')
            return
          }
          const res = await fetch(CONFIG_URL, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ listeners: payload }),
          })
          const data = await readJson(res, '保存')
          setSnapshot(data)
          await load(true)
        } catch (e) {
          setError(String((e && e.message) || e))
        } finally {
          setBusy(false)
        }
      }

      const list = rows(snapshot)
      const level = overall(list)
      const target = snapshot && snapshot.derived && snapshot.derived.target

      return h('div', { style: { padding: '16px 20px', maxWidth: 620 } },
        h('h3', { style: { margin: '0 0 4px', display: 'flex', alignItems: 'center', gap: 8 } },
          h(Dot, { level }), '信任网络代理'),
        h('div', { style: { fontSize: 12, opacity: 0.62, marginBottom: 12 } },
          '让这个私有网络里的设备直接访问 Harness，不必每次粘贴 Token。'),

        h('div', null,
          h('span', { style: caption }, '访问地址'),
          addresses.map((row, index) => h('div', { key: index, style: rowStyle },
            h('input', {
              value: row.ip,
              placeholder: '192.168.1.10',
              onChange: (e) => update(index, { ip: e.target.value }),
              style: Object.assign({}, input, { flex: 1 }),
            }),
            h('input', {
              value: row.port,
              placeholder: '80',
              onChange: (e) => update(index, { port: Number(e.target.value) || 80 }),
              style: Object.assign({}, input, { width: 72 }),
            }),
            h('button', {
              onClick: () => setAddresses((prev) => prev.filter((_, i) => i !== index)),
              disabled: addresses.length === 1,
              title: '删除',
            }, '×'),
          )),
          h('button', {
            onClick: () => setAddresses((prev) => prev.concat([{ ip: '', port: 80 }])),
            style: { fontSize: 12 },
          }, '+ 添加地址'),
          h('div', { style: caption }, '端口留空即使用 80，直接访问 http://地址 即可。'),
        ),

        error ? h('div', { style: fieldError }, error) : null,

        h('div', { style: section },
          h('div', { style: Object.assign({}, caption, { marginBottom: 6 }) }, '自动获取'),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 } },
            h(Dot, { level: snapshot && snapshot.derived && snapshot.derived.tokenReady ? 'ok' : 'bad' }),
            'Harness Web 服务：', h('code', null, target || '未就绪'),
          ),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, marginTop: 6 } },
            h(Dot, { level: snapshot && snapshot.derived && snapshot.derived.tokenReady ? 'ok' : 'bad' }),
            'Harness Web Token：', h('span', null, snapshot && snapshot.derived && snapshot.derived.tokenReady ? '已自动获取（不显示值）' : '未能取得'),
          ),
        ),

        h('div', { style: section },
          h('button', {
            onClick: () => setAdvanced((v) => !v),
            style: { background: 'none', border: 0, padding: 0, cursor: 'pointer', color: 'inherit', fontSize: 13, opacity: 0.8 },
          }, (advanced ? '▾ ' : '▸ ') + '高级设置'),
          advanced ? h('div', { style: { marginTop: 10, paddingLeft: 14, borderLeft: '2px solid rgba(127,127,127,.2)' } },
            h('div', { style: caption }, '目标地址覆盖（留空即自动）'),
            h('div', { style: rowStyle },
              h('input', {
                value: (snapshot && snapshot.config && snapshot.config.target) || '',
                placeholder: target || '自动',
                style: Object.assign({}, input, { flex: 1 }),
                disabled: true,
              }),
              h('span', { style: caption }, '自动推导，无需填写'),
            ),
            h('div', { style: caption }, '监听端口若被占用，会在这里显示具体错误。'),
          ) : null,
        ),

        h('div', { style: section },
          h('button', { onClick: save, disabled: busy }, busy ? '保存中…' : '保存并检测'),
        ),

        h('div', { style: { marginTop: 4 } },
          list.map((row) => h('div', {
            key: row.id,
            style: { display: 'flex', gap: 8, alignItems: 'flex-start', padding: '5px 0', fontSize: 13 },
          },
            h('span', { style: { paddingTop: 5 } }, h(Dot, { level: row.level })),
            h('span', null, h('strong', null, row.label), '：', row.detail),
          )),
        ),
      )
    }

    function apply(ctx) {
      ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: 'trustnet-proxy',
        order: 90,
        label: () => '信任网络代理',
      }, Panel))
    }

    return { name: 'trustnet-proxy-ui', inject: ['slots'], apply: apply }
  },
})
