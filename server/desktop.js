import { mkdirSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { Store } from './store.js'
import { buildApp } from './app.js'

// Standalone mode uses a one-use launch credential, never an ERP credential.
// It is intentionally separate from the public demo and hosted service.
process.umask(0o077)
mkdirSync('data', { recursive: true })
const db = new Store('data/desktop.sqlite')
const env = { ALLOW_HTTP_LOCAL: '1', APP_PASSWORD: randomBytes(32).toString('base64url') }
const { app } = buildApp(db, { desktop: true, env })
const server = app.listen(0, '127.0.0.1', () => {
  const url = 'http://127.0.0.1:' + server.address().port + '/#launch=' + env.APP_PASSWORD
  delete env.APP_PASSWORD
  console.log(
    '包裹铃 · Windows 本机版\n请保持这个窗口开启。关闭窗口将停止本机服务。\n若浏览器没有打开，请复制下方一次性地址到本机浏览器。不要分享此地址。\n' +
      url,
  )
  if (process.platform === 'win32') {
    const child = spawn('explorer.exe', [url], { stdio: 'ignore', windowsHide: true })
    child.on('error', () => console.log('请手动打开上方地址。'))
  }
  setInterval(() => db.prune(), 86400000).unref()
})
