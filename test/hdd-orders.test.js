import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createOrderMonitor, shopConfig, readPages } from '../server/hdd-orders.js'
import { getDesktopPages, endpoint } from '../server/hdd-mcp.js'
import { Store } from '../server/store.js'
import { buildApp } from '../server/app.js'
import { DAY, myDay } from '../server/rules.js'
const key = 'simulated-readonly-account'
const inputs = {
  platform: 'string',
  platform_shop_id: 'string',
  page: 'integer',
  page_size: 'integer',
  start_date: 'string',
  end_date: 'string',
}
const object = (properties) => ({ type: 'object', properties })
const fields = ['order_sn', 'order_id', 'order_time', 'platform', 'platform_shop_id', 'status']
const tool = {
  name: 'hdd_order_search',
  inputSchema: {
    ...object(Object.fromEntries(Object.entries(inputs).map(([k, type]) => [k, { type }]))),
    required: ['platform'],
  },
  outputSchema: object({
    data: object({
      items: {
        type: 'array',
        items: object(Object.fromEntries(fields.map((k) => [k, { type: 'string' }]))),
      },
      pagination: object({ page: { type: 'integer' }, has_more: { type: 'boolean' } }),
    }),
  }),
}
const opts = {
  key,
  confirm: true,
  restricted: true,
  verified: true,
  platform: 'tiktok',
  kids: 'store-A',
  women: 'store-B',
}
const SN = '12345678901234567890'
const cfg = shopConfig(opts)
const ts = Date.now() - 60000
const row = (args, sn = SN) => ({
  platform_shop_id: args.platform_shop_id,
  platform: 'TikTok',
  order_sn: sn,
  order_id: 'ALT' + sn,
  status: 'AWAITING_SHIPMENT',
  order_time: new Date(ts).toISOString(),
  receiver: 'private-text',
})
const response = (args, items = [row(args)], more = false) => ({
  error: null,
  meta: { complete: true, warnings: [] },
  data: { items, pagination: { page: args.page, page_size: args.page_size, has_more: more } },
})
const read = (opts = {}) =>
  readPages({
    tools: [tool],
    key,
    config: cfg,
    alive: () => true,
    preview: true,
    call: (args) => response(args),
    ...opts,
  })
const start = (m, sample, identifier = 'order_sn') =>
  m.start({ confirm: true, ticket: sample.ticket, identifier })
test('the dedicated local workflow requires independent confirmation and strictly matches live tools', async () => {
  for (const invalid of [
    { restricted: false },
    { confirm: false },
    { women: 'store-A' },
    { kids: '0' },
    { kids: 'all' },
    { kids: '', women: '' },
    { platform: 'shopee' },
  ])
    assert.throws(() => shopConfig({ ...opts, ...invalid }))
  let calls = 0
  const call = () => {
    calls++
    throw Error('unexpected')
  }
  for (const tools of [
    [],
    [tool, tool],
    [{ ...tool, name: 'different' }],
    [{ ...tool, annotations: { readOnlyHint: false } }],
    [{ ...tool, annotations: { readOnlyHint: true, destructiveHint: true } }],
    [{ ...tool, outputSchema: object({}) }],
    [{ ...tool, inputSchema: { ...tool.inputSchema, required: ['extra'] } }],
  ])
    await assert.rejects(read({ tools, call }))
  await assert.rejects(read({ config: { ...cfg, verified: false }, call }), /确认/)
  assert.equal(calls, 0)
  assert.equal(
    (
      await read({
        tools: [{ ...tool, annotations: { readOnlyHint: true } }],
        config: { ...cfg, verified: false },
      })
    ).length,
    2,
  )
})
test('single-page preview is scoped, optional columns stay private and unknown statuses are skipped', async () => {
  const argsSeen = []
  const got = await read({
    call: (a) => {
      argsSeen.push(a)
      const r = row(a)
      return response(a, [
        r,
        { ...r, order_sn: 's2', status: 'unknown' },
        { ...r, order_sn: 's3', order_time: null },
        { ...r, order_sn: 's4', fulfillment_orders: [{}, {}] },
        { ...r, order_sn: 's5', platform_aftersale: true },
      ])
    },
  })
  assert.equal(argsSeen.length, 2)
  assert.deepEqual(argsSeen[0], {
    platform: 'tiktok',
    platform_shop_id: 'store-A',
    start_date: myDay(Date.now() - 6 * DAY),
    end_date: myDay(Date.now()),
    page: 1,
    page_size: 5,
  })
  assert.equal(got[1].shop, 'women')
  assert.equal(got[1].skipped, 4)
  assert.equal(got[1].valid[0].order_sn, SN.slice(-6))
  for (const secret of [key, 'private-text', 'store-A', 'store-B', SN])
    assert.ok(!JSON.stringify(got).includes(secret))
})
test('incomplete responses, mismatched shops and duplicate, wrong or endless pages are rejected', async () => {
  for (const mutate of [
    (r) => (r.error = { code: 'bad' }),
    (r) => (r.meta.complete = false),
    (r) => (r.meta.warnings = ['warning']),
    (r) => (r.data.items[0].platform = 'other'),
    (r) => (r.data.items[0].platform_shop_id = '10000'),
    (r) => (r.data.pagination.page = 3),
    (r) => (r.data.pagination.total = 3),
    (r) => (r.data.pagination.has_more = '0'),
    (r) => r.data.items.push(r.data.items[0]),
    (r) => (r.data.pagination.has_more = true),
  ])
    await assert.rejects(
      read({
        preview: false,
        call: (a) => {
          const r = response(a)
          mutate(r)
          return r
        },
      }),
    )
  let count = 0
  await assert.rejects(
    read({
      preview: false,
      call: (a) => {
        count++
        return response(a, [row(a, 's' + a.page)], true)
      },
    }),
    /20 页/,
  )
  assert.equal(count, 20)
})
test('first delivery failure requires an explicit first attempt, not just a generic failure', async () => {
  const result = await read({
    call: (a) =>
      response(
        a,
        ['派送失败', '首次派送失败', '已签收'].map((text, i) => ({
          ...row(a, 'r' + i),
          status: 'IN_TRANSIT',
          fulfillment_orders: [{ delivery_status_name: text }],
        })),
      ),
  })
  assert.deepEqual(
    result[0].valid.map((v) => v.status),
    ['shipped', 'failed', 'delivered'],
  )
})
test('two-phase approval, atomic pagination, scoped identity, preserving manual fields, no repeated writes', async (t) => {
  const db = new Store(':memory:')
  let rejectSecond = false
  let calls = 0
  const m = createOrderMonitor(
    db,
    (params) =>
      read({
        ...params,
        call: (a) => {
          calls++
          const item = row(a, a.page === 1 ? SN : 'SECOND')
          if (rejectSecond && a.page === 2 && a.platform_shop_id === 'store-B')
            item.platform_shop_id = 'store-A'
          return response(a, [item], a.page === 1)
        },
      }),
    () => {},
  )
  t.after(() => m.stop())
  const sample = await m.preview(opts)
  assert.equal(calls, 2)
  assert.equal(db.list().length, 0)
  await assert.rejects(m.start({ confirm: false, ticket: sample.ticket, identifier: 'order_sn' }))
  await assert.rejects(m.start({ confirm: true, ticket: 'invalid', identifier: 'order_sn' }))
  rejectSecond = true
  await assert.rejects(start(m, sample), /不一致/)
  assert.equal(db.list().length, 0)
  assert.equal(m.status().active, false)
  rejectSecond = false
  const again = await m.preview(opts)
  const result = await start(m, again)
  assert.equal(result.active, true)
  assert.equal(db.list().length, 4)
  assert.equal(db.snapshot().alerts.filter((a) => a.kind === 'new').length, 4)
  const prior = db.getOrder('kids:' + SN)
  db.save({ ...prior, pdd: 'P-1', paid: Date.now() - 2 * DAY, deadline: Date.now() + 60000 })
  const before = db.list()
  await m.poll()
  assert.deepEqual(db.list(), before)
  assert.equal(m.status().stores[0].updates, 0)
  assert.ok(
    !JSON.stringify([db.list(), db.db.prepare('SELECT * FROM kv').all(), m.status()]).includes(key),
  )
  m.stop()
  const n = calls
  await m.poll()
  assert.equal(calls, n)
  await assert.rejects(start(m, again))
})
test('stop clears preview, halts a pending read, and prevent late database writes', async (t) => {
  const db = new Store(':memory:')
  let unblock
  const m = createOrderMonitor(
    db,
    async (params) => {
      const batch = await read(params)
      if (!params.preview)
        await new Promise((resolve) => {
          unblock = resolve
        })
      return batch
    },
    () => {},
  )
  t.after(() => m.stop())
  const sample = await m.preview(opts)
  const ongoing = start(m, sample)
  await new Promise((r) => setImmediate(r))
  m.stop()
  unblock()
  await assert.rejects(ongoing)
  assert.equal(db.list().length, 0)
  assert.equal(m.status().active, false)
})
test('full MCP route is desktop-only, requires local session, previews and starts using only hdd_order_search', async (t) => {
  const calls = []
  const http = async (url, init) => {
    assert.equal(url, endpoint)
    assert.equal(init.headers.get('X-Mcp-Key'), key)
    if (init.method === 'GET') return new Response(null, { status: 405 })
    if (init.method === 'DELETE') return new Response(null, { status: 204 })
    const { method, params, id } = JSON.parse(init.body)
    let result
    if (method === 'initialize')
      result = {
        protocolVersion: params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: 'mock', version: '1' },
      }
    else if (method === 'notifications/initialized') return new Response(null, { status: 202 })
    else if (method === 'tools/list') result = { tools: [tool] }
    else if (method === 'tools/call') {
      calls.push(params.name)
      result = { content: [], structuredContent: response(params.arguments) }
    } else throw Error('invalid')
    return Response.json({ jsonrpc: '2.0', id, result })
  }
  const db = new Store(':memory:')
  const password = 'fixture-long-password'
  const { app } = buildApp(db, {
    desktop: true,
    client: http,
    env: { APP_PASSWORD: password, ALLOW_HTTP_LOCAL: '1' },
  })
  const s = app.listen(0, '127.0.0.1')
  await new Promise((r) => s.once('listening', r))
  t.after(() => s.close())
  const origin = 'http://127.0.0.1:' + s.address().port
  let cookie = ''
  const send = (path, body) =>
    fetch(origin + '/api/' + path, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { origin, cookie, 'content-type': 'application/json' },
    })
  const api = 'hdd/orders/'
  assert.equal((await send(api + 'preview', opts)).status, 401)
  cookie = (await send('login', { password })).headers.get('set-cookie').split(';')[0]
  const rejected = await send(api + 'preview', { ...opts, verified: false })
  assert.equal(rejected.status, 400)
  assert.equal(calls.length, 0)
  const preview = await (await send(api + 'preview', opts)).json()
  assert.ok(preview.ready, JSON.stringify(preview))
  assert.equal(db.list().length, 0)
  const status = await (
    await send(api + 'start', { ticket: preview.ticket, identifier: 'order_id', confirm: true })
  ).json()
  assert.ok(status.active, JSON.stringify(status))
  assert.deepEqual(calls, Array(4).fill('hdd_order_search'))
  assert.equal(db.list().length, 2)
  assert.ok(db.getOrder('kids:ALT' + SN))
  assert.equal((await (await send(api + 'stop', {})).json()).active, false)
})
test('five-minute clock expires unapproved previews and stops scheduled reads on revoked permission', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const db = new Store(':memory:')
  let allowed = true,
    calls = 0
  const m = createOrderMonitor(
    db,
    (params) =>
      read({
        ...params,
        tools: [allowed ? tool : { ...tool, annotations: { readOnlyHint: false } }],
        call: (a) => {
          calls++
          return response(a)
        },
      }),
    () => {},
  )
  t.after(() => m.stop())
  const sample = await m.preview(opts)
  t.mock.timers.tick(300000)
  await assert.rejects(start(m, sample), /失效/)
  assert.equal(db.list().length, 0)
  await start(m, await m.preview(opts))
  const before = calls
  t.mock.timers.tick(299999)
  assert.equal(calls, before)
  t.mock.timers.tick(1)
  await new Promise((r) => setImmediate(r))
  assert.equal(calls, before + 2)
  allowed = false
  t.mock.timers.tick(300000)
  await new Promise((r) => setImmediate(r))
  assert.equal(calls, before + 2)
  assert.equal(m.status().active, false)
  assert.match(m.status().error, /阻止/)
})
