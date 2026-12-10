import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { normalizeRow, normalizeListeners, readState, writeState } from '../lib/state.js'

assert.deepEqual(normalizeRow({ ip: ' 100.64.0.12 ' }), { ip: '100.64.0.12', port: 80 })
assert.deepEqual(normalizeRow({ ip: '100.64.0.12', port: 8080 }), { ip: '100.64.0.12', port: 8080 })
assert.deepEqual(normalizeRow({ ip: '100.64.0.12', port: 70000 }), { ip: '100.64.0.12', port: 80 })
assert.deepEqual(normalizeRow({ ip: '' }), { ip: '', port: 80 })

assert.deepEqual(
  normalizeListeners([{ ip: 'a' }, { ip: 'a', port: 80 }, { ip: 'a', port: 8080 }, { ip: '' }]),
  [{ ip: 'a', port: 80 }, { ip: 'a', port: 8080 }],
)

const dir = mkdtempSync(join(tmpdir(), 'trustnet-'))
const file = join(dir, 'nested', 'state.json')
assert.equal(readState(file), null, 'missing file reads as null')
writeState(file, { listeners: [{ ip: '100.64.0.12' }] })
assert.deepEqual(readState(file), { listeners: [{ ip: '100.64.0.12', port: 80 }] })
rmSync(dir, { recursive: true, force: true })

console.log('STATE CHECKS PASSED')
