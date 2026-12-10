import { useCallback, useEffect, useMemo, useState } from 'react'
import { evaluate, overall, statusUrl } from './logic.js'

const LEVEL_COLOR = { ok: '#22c55e', warn: '#f59e0b', bad: '#ef4444' }

function Light({ level }) {
  return (
    <span
      aria-hidden="true"
      style={{
        display: 'inline-block', width: 10, height: 10, borderRadius: '50%',
        background: LEVEL_COLOR[level] ?? '#9ca3af', flex: '0 0 auto',
      }}
    />
  )
}

/**
 * Settings panel: two fields up front, one in advanced, plus a status board.
 * @param {{ config: any, onChange: (patch: any) => void }} props
 */
export default function TrustnetPanel({ config = {}, onChange }) {
  const [form, setForm] = useState({
    listenIp: config.listenIp ?? '',
    listenPort: config.listenPort ?? 80,
    launchUrl: config.launchUrl ?? '',
    target: config.target ?? '127.0.0.1:1484',
  })
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [rows, setRows] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const patch = useCallback((next) => {
    setForm((prev) => ({ ...prev, ...next }))
    onChange?.(next)
  }, [onChange])

  const refresh = useCallback(async (withProbe) => {
    setBusy(true); setError('')
    try {
      const res = await fetch(statusUrl(form.listenIp, form.listenPort, withProbe), { cache: 'no-store' })
      setRows(evaluate(await res.json(), form))
    } catch (e) {
      setRows(evaluate(null, form))
      setError(String(e?.message ?? e))
    } finally {
      setBusy(false)
    }
  }, [form.listenIp, form.listenPort, form.target])

  useEffect(() => { refresh(false) }, [])

  const level = useMemo(() => overall(rows), [rows])

  const field = (label, key, extra = {}) => (
    <label style={{ display: 'block', marginBottom: 12 }}>
      <span style={{ display: 'block', fontSize: 12, opacity: 0.7, marginBottom: 4 }}>{label}</span>
      <input
        value={form[key]}
        onChange={(e) => patch({ [key]: e.target.value })}
        style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid rgba(127,127,127,.4)' }}
        {...extra}
      />
    </label>
  )

  return (
    <div style={{ padding: 16, maxWidth: 560 }}>
      <h3 style={{ margin: '0 0 12px', display: 'flex', alignItems: 'center', gap: 8 }}>
        <Light level={level} /> 信任网络代理
      </h3>

      {field('监听 IP（本机的私有网络地址）', 'listenIp', { placeholder: '100.x.y.z' })}
      <div style={{ display: 'flex', gap: 12 }}>
        <label style={{ flex: '0 0 120px', marginBottom: 12 }}>
          <span style={{ display: 'block', fontSize: 12, opacity: 0.7, marginBottom: 4 }}>端口</span>
          <input
            value={form.listenPort}
            onChange={(e) => patch({ listenPort: Number(e.target.value) || 80 })}
            style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid rgba(127,127,127,.4)' }}
          />
        </label>
      </div>
      {field('Token 链接（粘贴一次即可）', 'launchUrl', { placeholder: 'http://127.0.0.1:1484/?token=…' })}

      <button onClick={() => setShowAdvanced((v) => !v)} style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', opacity: 0.7 }}>
        {showAdvanced ? '收起高级设置' : '高级设置'}
      </button>
      {showAdvanced && (
        <div style={{ marginTop: 12 }}>
          {field('目标地址（Harness 所在处）', 'target', { placeholder: '127.0.0.1:1484' })}
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, margin: '16px 0' }}>
        <button onClick={() => refresh(false)} disabled={busy}>刷新状态</button>
        <button onClick={() => refresh(true)} disabled={busy}>检测连通性</button>
      </div>

      {error && <div style={{ color: '#ef4444', fontSize: 12, marginBottom: 8 }}>{error}</div>}

      <ul style={{ listStyle: 'none', padding: 0, margin: 0, fontSize: 13 }}>
        {rows.map((row) => (
          <li key={row.id} style={{ display: 'flex', gap: 8, padding: '6px 0', alignItems: 'flex-start' }}>
            <span style={{ paddingTop: 4 }}><Light level={row.level} /></span>
            <span>
              <strong>{row.label}</strong>：{row.detail}
              {row.hint ? <div style={{ opacity: 0.65, fontSize: 12 }}>{row.hint}</div> : null}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export const name = 'trustnet-proxy-ui'
export const inject = ['slots']
export function apply(ctx) {
  ctx.effect(() => ctx.slots.register(
    { name: 'settings.section', key: 'trustnet-proxy', priority: 100 },
    TrustnetPanel,
  ))
}
