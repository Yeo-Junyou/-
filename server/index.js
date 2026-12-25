import { mkdirSync } from 'node:fs'
import { Store } from './store.js'
import { buildApp } from './app.js'
process.umask(0o077)
const demo = process.argv.includes('--demo')
mkdirSync('data', { recursive: true })
const db = new Store(demo ? 'data/demo.sqlite' : 'data/private.sqlite')
const { app, sync, changed } = buildApp(db, { demo })
const host =
  demo && process.argv.includes('--preview')
    ? '0.0.0.0'
    : process.env.ALLOW_HTTP_LOCAL === '1'
      ? '127.0.0.1'
      : process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT || 3000)
app.listen(port, host, () => {
  console.log('包裹铃 ' + (demo ? '演示' : '个人') + ' http://' + host + ':' + port)
  sync.poll()
  changed()
  setInterval(changed, 20000)
  setInterval(() => sync.poll(), Math.max(30, Number(process.env.POLL_SECONDS) || 60) * 1000)
  setInterval(() => db.prune(), 86400000)
})
