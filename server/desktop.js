import { mkdirSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { openBrowser } from './open-browser.js'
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
  const manual = process.argv.includes('--manual') || process.platform !== 'win32'
  console.log('包裹铃 · 本机服务已启动。请保持这个窗口开启。')
  console.log(
    manual ? '手动模式，请自行打开 Edge 或 Chrome。' : '如果浏览器没有自动打开，请按以下步骤操作。',
  )
  console.log('1. 用鼠标选中下方整行网址，按回车复制。请勿分享网址或截图。')
  console.log('2. 回到同一台电脑的浏览器，按 Ctrl+L、Ctrl+V，再按回车。')
  console.log('3. 只在浏览器的「货叮咚连接检测」窗口粘贴 MCP Key。\n')
  console.log(url)
  if (!manual)
    openBrowser(url, () => console.log('\n自动打开失败，本机服务仍在运行。请按上方步骤手动打开。'))
  setInterval(() => db.prune(), 86400000).unref()
})
