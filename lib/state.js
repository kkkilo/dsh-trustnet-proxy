import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

/** Normalize one address row: ip is required, port defaults to 80. */
export function normalizeRow(row) {
  const ip = String(row?.ip ?? '').trim()
  const rawPort = Number(row?.port)
  const port = Number.isInteger(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : 80
  return { ip, port }
}

/** Keep only rows that carry an address; dedupe by ip:port. */
export function normalizeListeners(rows) {
  const seen = new Set()
  const out = []
  for (const row of Array.isArray(rows) ? rows : []) {
    const { ip, port } = normalizeRow(row)
    if (!ip) continue
    const key = ip + ':' + port
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ ip, port })
  }
  return out
}

/** Read the plugin's own state file; missing or malformed means "no saved state". */
export function readState(file) {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    return { listeners: normalizeListeners(parsed.listeners) }
  } catch {
    return null
  }
}

/** Persist state atomically enough for a single writer. */
export function writeState(file, state) {
  mkdirSync(dirname(file), { recursive: true })
  const payload = { listeners: normalizeListeners(state.listeners) }
  writeFileSync(file, JSON.stringify(payload, null, 2) + '\n', 'utf8')
  return payload
}
