import test from 'node:test'
import assert from 'node:assert/strict'
import { HOUR, DAY, time, defaults, mergeOrder, reminders } from '../server/rules.js'
import { Store, importCsv } from '../server/store.js'
import { fromTracking, fromTikTok, createSync, mapHdd } from '../server/connectors.js'
import { createPush, validateSubscription } from '../server/notify.js'
import { buildApp } from '../server/app.js'
const now = Date.parse('2026-01-18T09:59:00+08:00')
const base = {
  id: '578692518975891728',
  shop: 'kids',
  created: now - DAY * 2,
  deadline: now + 8 * HOUR,
  pdd: '251011-123456789',
  paid: now - DAY,
  sent: false,
}
const order = (overrides = {}) => mergeOrder(null, { ...base, ...overrides }, 'manual', now)
const config = {
  kids: { ...defaults, review: false },
  women: { ...defaults, review: false, purchase: 36 },
}
const alerts = (o, t = now) => reminders([o], {}, config, t)
const kinds = (o, t) => alerts(o, t).map((a) => a.kind)
test('exact purchase threshold, independent for each shop', () => {
  assert.deepEqual(kinds(order(), now - 1), [])
  assert.deepEqual(kinds(order()), ['purchase'])
  assert.deepEqual(kinds(order({ shop: 'women' })), [])
  assert.deepEqual(kinds(order({ paid: null })), ['payment'])
})
test('supplier dispatch does not count as shop dispatch', () => {
  const o = order({ sent: true })
  assert.deepEqual(kinds(o, now + 2 * HOUR), ['due'])
  assert.deepEqual(kinds(o, now + 8 * HOUR), ['late'])
  assert.deepEqual(kinds({ ...o, status: 'shipped' }, now + 8 * HOUR), [])
  for (const status of ['delivered', 'cancelled']) assert.deepEqual(kinds(order({ status })), [])
})
test('new order, incomplete data and first failure', () => {
  assert.deepEqual(kinds(order({ created: now, deadline: null, pdd: '', paid: null })), [
    'new',
    'missing',
  ])
  const failed = order({ status: 'failed', sent: true })
  const retry = mergeOrder(
    failed,
    { shop: 'kids', id: base.id, status: 'failed' },
    'tracking',
    now + HOUR,
  )
  assert.equal(alerts(failed)[0].id, alerts(retry)[0].id)
  assert.equal(retry.failedAt, now)
  assert.deepEqual(kinds({ ...retry, status: 'delivered' }), [])
})
test('Malaysia day and separate review targets', () => {
  assert.equal(time('2026-01-18 09:59'), now)
  const c = { kids: defaults, women: { ...defaults, target: 4.7 } }
  assert.equal(reminders([], {}, c, now).length, 0)
  assert.equal(reminders([], {}, c, now + 60000).length, 2)
  const scores = { kids: { value: 4.6, at: now }, women: { value: 4.6, at: now } }
  assert.deepEqual(
    reminders([], scores, c, now).map((a) => a.shop),
    ['women'],
  )
  assert.equal(reminders([], scores, c, now + DAY).length, 0)
})
test('CSV is atomic and keeps big order numbers and cross-store identities', () => {
  const store = new Store(':memory:')
  const csv = 'shop,id,hdd\nkids,' + base.id + ',A\nwomen,' + base.id + ',B'
  assert.equal(importCsv(store, csv), 2)
  importCsv(store, csv)
  assert.equal(store.list().length, 2)
  assert.equal(store.getOrder('kids:' + base.id).hdd, 'A')
  assert.throws(() => importCsv(store, 'shop,id,status\nkids,C,pending\nkids,D,unknown'))
  assert.equal(store.list().length, 2)
  assert.throws(() => importCsv(store, 'shop,id,hdd\nwomen,' + base.id + ',C'))
})
test('updates ignore stale delivery status and reject unmatched purchases', () => {
  const shipped = order({ status: 'shipped' })
  assert.equal(
    mergeOrder(shipped, { ...base, status: 'pending' }, 'hdd', now + 1).status,
    'shipped',
  )
  assert.throws(() => mergeOrder(shipped, { ...base, pdd: 'OTHER' }, 'pdd', now))
  assert.throws(() => mergeOrder(null, { ...base, id: Number(base.id) }, 'tt', now))
})
test('tracking picks only explicit failed attempts and respects re-delivery', () => {
  assert.equal(fromTracking([{ description: 'Delayed', update_time: 1 }]), null)
  const events = [
    { description: 'Delivery attempt failed', update_time: 2 },
    { description: 'Failed delivery attempt', update_time: 3 },
  ]
  assert.deepEqual(fromTracking(events), { status: 'failed', updated: 3, first: 2 })
  assert.equal(
    fromTracking([...events, { description: 'Out for delivery', update_time: 4 }]).status,
    'out',
  )
})
test('ERP mapping checks upstream shop and maps per-supplier status', () => {
  const record = {
    list: [{ id: base.id, shopId: 'kidsHQ', supplier: base.pdd, shipment: 1, change: now }],
  }
  const fields = {
    rows: 'list',
    id: 'id',
    store: 'shopId',
    pdd: 'supplier',
    sent: 'shipment',
    sentMap: { 1: true },
    updated: 'change',
  }
  assert.equal(mapHdd(record, { name: 'kids', remote: 'kidsHQ' }, fields)[0].sent, true)
  assert.throws(() => mapHdd(record, { name: 'women', remote: 'dresses' }, fields))
})
test('TikTok poll paginates, merges scoped orders, reports a failed sync and retains cursor', async () => {
  const store = new Store(':memory:')
  const env = { TT_APP_KEY: 'a', TT_APP_SECRET: 'b', KIDS_TT_CIPHER: 'K', KIDS_TT_TOKEN: 'c' }
  const order = {
    id: base.id,
    create_time: now / 1000,
    update_time: now / 1000,
    rts_sla_time: now / 1000 + 3600,
    status: 'AWAITING_SHIPMENT',
  }
  assert.equal(fromTikTok('kids', order).deadline, order.rts_sla_time)
  let calls = 0
  const client = async (url, opt) => {
    assert.equal(opt.headers['x-tts-access-token'], 'c')
    const u = new URL(url)
    assert.equal(u.searchParams.get('shop_cipher'), 'K')
    assert.equal(u.searchParams.get('sign').length, 64)
    calls++
    if (calls === 3) return { ok: false }
    const page = u.searchParams.get('page_token')
    return {
      ok: true,
      json: async () => ({
        code: 0,
        data: {
          orders: [{ ...order, id: page ? 'B' : base.id }],
          next_page_token: page ? '' : 'more',
        },
      }),
    }
  }
  const sync = createSync(store, env, () => {}, client)
  await sync.poll()
  assert.equal(store.list().length, 2)
  const cursor = store.get('ttSince:kids')
  await sync.poll()
  assert.equal(store.get('ttSince:kids'), cursor)
  assert.ok(sync.status()['kids:tt'].failed)
})
test('two devices get a single push per active alert group and retry transient failures', async () => {
  const db = new Store(':memory:')
  db.put(order())
  for (const k of Object.keys(config)) db.set('config:' + k, config[k])
  const result = []
  let retry = true
  for (const n of [1, 2]) db.subscribe({ endpoint: 'device' + n })
  const push = createPush(db, 'mailto:ops@example.org', async (sub, msg) => {
    if (retry && sub.endpoint === 'device1') {
      retry = false
      throw new Error('offline')
    }
    result.push(sub.endpoint)
    assert.ok(!msg.includes(base.id))
  })
  await push.tick()
  await push.tick()
  await push.tick()
  assert.deepEqual(result.sort(), ['device1', 'device2'])
  assert.throws(() => validateSubscription({ endpoint: 'https://example.org/' }))
})
test('private API requires login, isolates webhook scopes and keeps dismissals across clients', async (t) => {
  const db = new Store(':memory:')
  const env = { APP_PASSWORD: 'x'.repeat(28), KIDS_PDD_BRIDGE: 'y'.repeat(40) }
  const { app } = buildApp(db, { env })
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  t.after(() => server.close())
  const url = 'http://127.0.0.1:' + server.address().port + '/api/'
  const post = (path, p, headers = {}) =>
    fetch(url + path, {
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(p),
      method: 'POST',
    })
  assert.equal((await fetch(url + 'state')).status, 401)
  const login = async () => ({
    cookie: (await post('login', { password: env.APP_PASSWORD })).headers
      .get('set-cookie')
      .split(';')[0],
  })
  const a = await login(),
    b = await login()
  assert.ok((await post('order', base, a)).ok)
  assert.equal((await post('order', base, b)).status, 400)
  const state = async (headers) => (await fetch(url + 'state', { headers })).json()
  const alert = (await state(a)).alerts.find((a) => a.kind === 'purchase')
  assert.ok((await post('dismiss', { id: alert.id, done: true }, a)).ok)
  assert.ok((await state(b)).alerts.find((a) => a.id === alert.id).done)
  const payload = { id: base.id, pdd: base.pdd, sent: true, updated: Date.now() }
  const token = { Authorization: 'Bearer ' + env.KIDS_PDD_BRIDGE }
  assert.equal((await post('bridge/pdd/women', payload, token)).status, 401)
  assert.ok((await post('bridge/pdd/kids', payload, token)).ok)
  assert.ok(!(await state(a)).alerts.some((a) => a.kind === 'purchase'))
  assert.ok(!JSON.stringify(await state(a)).includes(env.APP_PASSWORD))
})
