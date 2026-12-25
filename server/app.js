import express from 'express'
import { rateLimit } from 'express-rate-limit'
import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto'
import { columns, importCsv } from './store.js'
import { check, settings, validateShop, InputError } from './rules.js'
import { createSync } from './connectors.js'
import { createPush, validateSubscription } from './notify.js'
import { seed } from './demo.js'
import { createOrderMonitor } from './hdd-orders.js'
import { inspectHdd, inspectOrderFields, getDesktopPages } from './hdd-mcp.js'

function equal(a, b) {
  return (
    typeof a === 'string' &&
    typeof b === 'string' &&
    Buffer.byteLength(a) === Buffer.byteLength(b) &&
    timingSafeEqual(Buffer.from(a), Buffer.from(b))
  )
}
export function buildApp(
  db,
  { demo = false, desktop = false, env = process.env, client, send } = {},
) {
  const app = express()
  if (demo) {
    env = {}
    if (!db.get('seeded')) {
      seed(db)
      db.set('seeded', true)
    }
  }
  let password = env.APP_PASSWORD
  check(!desktop || (!demo && env.ALLOW_HTTP_LOCAL === '1'), '桌面模式只能在本机运行')
  check(
    demo || password?.length >= 16,
    '请在 .env 设置至少 16 位随机 APP_PASSWORD，试用请运行 npm run demo',
  )
  const push = createPush(db, env.PUSH_SUBJECT, send)
  const changed = () => push.tick().catch(() => console.warn('提醒检查失败'))
  const sync = createSync(db, env, changed, client)
  const monitor = desktop
    ? createOrderMonitor(db, (params) => getDesktopPages(params, client), changed)
    : null
  const secure = env.ALLOW_HTTP_LOCAL !== '1'
  const sessionSecret = randomBytes(32)
  const sign = (ts) => createHmac('sha256', sessionSecret).update(ts).digest('hex')
  const cookie = (val, age) =>
    'parcel_session=' +
    val +
    '; Max-Age=' +
    age +
    '; Path=/; HttpOnly; SameSite=Strict' +
    (secure ? '; Secure' : '')
  app.disable('x-powered-by')
  app.use((req, res, next) => {
    if (desktop) {
      const host = '127.0.0.1:' + req.socket.localPort
      if (
        req.socket.remoteAddress !== '127.0.0.1' ||
        req.headers.host !== host ||
        (req.method === 'POST' && req.headers.origin !== 'http://' + host)
      ) {
        return res.status(403).json({ error: '请在本机启动的页面操作' })
      }
      res.set('X-Frame-Options', 'DENY')
    }
    res.set({
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy':
        "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'",
    })
    if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store')
    if (req.method === 'POST' && !req.is('application/json'))
      return res.status(415).json({ error: '需要 JSON' })
    next()
  })
  app.use(express.json({ limit: '1mb' }))
  app.get('/health', (_, res) => res.json({ ok: true }))
  app.post(
    '/api/login',
    rateLimit({
      limit: 12,
      windowMs: 60000,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: '请稍后重试' },
    }),
    (req, res) => {
      if (!demo && !equal(req.body?.password, password))
        return res.status(401).json({ error: '访问密码有误' })
      if (desktop) password = undefined
      const ts = String(Date.now() + 30 * 86400000)
      res.set('Set-Cookie', cookie(ts + '.' + sign(ts), 30 * 86400)).json({ ok: true })
    },
  )
  // For a trusted, owner-operated adapter. This is not a raw platform webhook.
  app.post('/api/bridge/:source/:shop', (req, res) => {
    const { shop, source } = req.params
    validateShop(shop)
    check(['hdd', 'pdd', 'tt', 'tracking'].includes(source), '未知数据源')
    const token = env[shop.toUpperCase() + '_' + source.toUpperCase() + '_BRIDGE']
    if (!token || token.length < 32 || !equal(req.headers.authorization, 'Bearer ' + token))
      return res.status(401).json({ error: '未授权' })
    const { id, pdd, paid, sent, status, updated } = req.body
    check(updated, '需要更新时间')
    let p = { ...req.body, shop }
    if (source === 'pdd') p = { shop, id, pdd, paid, sent, updated }
    if (source === 'tracking') {
      check(
        ['failed', 'out', 'delivered'].includes(status) && db.getOrder(shop + ':' + id),
        '请先关联订单并确认物流状态',
      )
      p = { shop, id, status, updated }
    }
    db.save(p, source)
    db.set('bridge:' + shop + ':' + source, Date.now())
    changed()
    res.json({ ok: true })
  })
  app.use('/api', (req, res, next) => {
    if (demo) return next()
    const [ts, sig] = (
      req.headers.cookie?.match(/(?:^|; *)parcel_session=([^;]+)/)?.[1] || ''
    ).split('.')
    if (!sig || Number(ts) <= Date.now() || !equal(sig, sign(ts)))
      return res.status(401).json({ error: '请登录' })
    next()
  })
  app.get('/api/state', (_, res) => {
    const bridge = Object.fromEntries(
      db.db
        .prepare("SELECT id,value FROM kv WHERE id LIKE 'bridge:%'")
        .all()
        .map((r) => [r.id.slice(7), Number(r.value)]),
    )
    const current = monitor?.status()
    const syncState = sync.status()
    for (const { shop } of current?.stores || [])
      syncState[shop + ':hdd'] = { success: current.last, busy: current.busy }
    res.json({
      ...db.snapshot(),
      demo,
      desktop,
      hddCheck: demo ? null : desktop ? 'local' : env.HDD_MCP_KEY ? 'server' : null,
      bridge,
      sync: syncState,
      monitor: current,
      pushKey: push.publicKey,
      devices: db.devices().length,
      lastPushFailure: db.get('pushError'),
    })
  })
  app.post(
    '/api/hdd/inspect',
    rateLimit({
      limit: 6,
      windowMs: 60000,
      legacyHeaders: false,
      message: { error: '检测过于频繁，请稍后再试。' },
    }),
    async (req, res) => {
      check(!demo, '演示版不接收密钥')
      if (!desktop) check(!Object.hasOwn(req.body || {}, 'key'), '请在服务器配置密钥')
      const key = desktop ? req.body?.key : env.HDD_MCP_KEY
      if (desktop && req.body) delete req.body.key
      res.json(await inspectHdd(key, client))
    },
  )
  if (desktop)
    app.post(
      '/api/hdd/sample',
      rateLimit({
        limit: 4,
        windowMs: 60000,
        legacyHeaders: false,
        message: { error: '请稍后再试。' },
      }),
      async (req, res) => {
        check(req.body?.confirm === true, '请先确认查询范围。')
        const { key, shop } = req.body
        delete req.body.key
        res.json(await inspectOrderFields(key, shop, client))
      },
    )
  if (monitor) {
    const limit = rateLimit({
      windowMs: 60000,
      limit: 6,
      legacyHeaders: false,
      message: { error: '短时间核对次数过多，请稍后再试。' },
    })
    app.post('/api/hdd/orders/preview', limit, async (req, res) => {
      const body = { ...req.body }
      if (req.body) delete req.body.key
      res.json(await monitor.preview(body))
    })
    app.post('/api/hdd/orders/start', limit, async (req, res) =>
      res.json(await monitor.start(req.body || {})),
    )
    app.post('/api/hdd/orders/stop', (_, res) => {
      monitor.stop()
      res.json(monitor.status())
    })
  }
  app.post('/api/logout', (req, res) => {
    monitor?.stop()
    if (req.body?.endpoint) db.forget(req.body.endpoint)
    res.set('Set-Cookie', cookie('', 0)).json({ ok: true })
  })
  app.post('/api/order', (req, res) => {
    const { shop, id, title, created, deadline, hdd, pdd, paid, sent, tracking, status, modified } =
      req.body
    db.save({
      shop,
      id,
      title,
      created,
      deadline,
      hdd,
      pdd,
      paid,
      sent,
      tracking,
      status,
      modified,
    })
    changed()
    res.json({ ok: true })
  })
  app.post('/api/dismiss', (req, res) => {
    db.dismiss(req.body.id, !!req.body.done)
    res.json({ ok: true })
  })
  app.post('/api/config', (req, res) => {
    validateShop(req.body.shop)
    db.set('config:' + req.body.shop, settings(req.body))
    changed()
    res.json({ ok: true })
  })
  app.post('/api/score', (req, res) => {
    const { shop, value } = req.body
    validateShop(shop)
    check(typeof value === 'number' && value >= 0 && value <= 5, '请输入 0 到 5 的评分')
    db.set('score:' + shop, { value, at: Date.now() })
    changed()
    res.json({ ok: true })
  })
  app.get('/api/template.csv', (_, res) =>
    res
      .attachment('template.csv')
      .type('text/csv')
      .send('\ufeff' + columns.join(',') + '\r\n'),
  )
  app.post('/api/import', (req, res) => {
    const count = importCsv(db, req.body.csv)
    changed()
    res.json({ count })
  })
  app.post('/api/subscribe', (req, res) => {
    check(push.publicKey, '未配置推送服务')
    validateSubscription(req.body)
    db.subscribe(req.body)
    changed()
    res.json({ ok: true })
  })
  app.post('/api/unsubscribe', (req, res) => {
    db.forget(req.body.endpoint)
    res.json({ ok: true })
  })
  app.post('/api/test', async (req, res) => {
    await push.test(req.body.endpoint)
    res.json({ ok: true })
  })
  app.use('/api', (_, res) => res.status(404).json({ error: '路径不存在' }))
  app.use(express.static('dist'))
  app.use((err, req, res, next) => {
    const bad = err instanceof InputError || err.status === 400 || err.status === 413
    res.status(bad ? 400 : 500).json({
      error:
        err instanceof InputError
          ? err.message
          : bad
            ? '请求格式不正确或数据过大'
            : '操作失败，请检查服务器配置',
    })
  })
  return { app, sync, changed }
}
