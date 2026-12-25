import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { openBrowser } from '../server/open-browser.js'

const example = 'http://127.0.0.1:1234/#launch=example'

test('a synchronous spawn EPERM falls back to manual instructions', () => {
  let failed = 0
  openBrowser(
    example,
    () => failed++,
    () => {
      throw Object.assign(new Error('spawn EPERM'), { code: 'EPERM' })
    },
  )
  assert.equal(failed, 1)
})

test('a delayed Windows browser error also falls back without logging its arguments', () => {
  const child = new EventEmitter()
  const failures = []
  openBrowser(
    example,
    (...args) => failures.push(args),
    () => child,
  )
  assert.deepEqual(failures, [])
  child.emit('error', new Error('contains ' + example))
  assert.deepEqual(failures, [[]])
})

test(
  'manual mode keeps the local service available for a single-use login',
  { timeout: 15000 },
  async (t) => {
    const cwd = mkdtempSync(join(tmpdir(), 'parcel-bell-'))
    const script = fileURLToPath(new URL('../server/desktop.js', import.meta.url))
    const child = spawn(process.execPath, [script, '--manual'], {
      cwd,
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    const closed = once(child, 'close')
    t.after(async () => {
      child.kill()
      await closed
      rmSync(cwd, { recursive: true, force: true })
    })
    const lines = createInterface({ input: child.stdout })
    let address
    let manual = false
    for await (const line of lines) {
      if (line.includes('手动模式')) manual = true
      if (line.startsWith('http://')) {
        address = new URL(line)
        break
      }
    }
    assert.ok(manual)
    assert.equal(address.hostname, '127.0.0.1')
    const { origin, hash } = address
    assert.ok(/^#launch=[A-Za-z0-9_-]{43}$/.test(hash))
    const login = () =>
      fetch(origin + '/api/login', {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify({ password: hash.slice('#launch='.length) }),
      })
    const first = await login()
    assert.equal(first.status, 200)
    assert.equal((await login()).status, 401)
    const cookie = first.headers.get('set-cookie').split(';')[0]
    const state = await fetch(origin + '/api/state', { headers: { cookie } })
    assert.equal((await state.json()).hddCheck, 'local')
  },
)
