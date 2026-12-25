import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseTable, previewTable } from '../src/order-table.js'
import { summaries } from '../src/summaries.js'
import { Store, importCsv } from '../server/store.js'
import { HOUR } from '../server/rules.js'
const now = Date.now()
const dt = (delta) => new Date(now + delta * HOUR).toISOString()
const head =
  '店铺名称,TikTok 订单号,订单时间,发货截止时间,履约状态,拼多多单号,采购付款时间,拼多多发货状态,客户姓名'
const rows = [
  ['A', '9170000000000000001', dt(-1), dt(2), '待发货', '', '', '', 'private-name'],
  [
    'B',
    '9170000000000000001',
    dt(-60),
    dt(-9),
    '首次派送失败',
    'PN-0100',
    dt(-25),
    '未发货',
    'private-name',
  ],
]
const bindings = new Map([
  ['A', 'kids'],
  ['B', 'women'],
])
const table = (rr = rows) => parseTable([head, ...rr.map((v) => v.join(','))].join('\n'))
test('two-store import previews and applies identical alerts without unrelated buyer fields', () => {
  const db = new Store(':memory:')
  const t = table()
  const result = previewTable(t, t.mapping, bindings, db.snapshot())
  assert.equal(db.list().length, 0)
  assert.ok(!result.csv.includes('private-name'))
  assert.deepEqual(result.alerts.map((a) => a.kind).sort(), ['due', 'failed', 'new', 'purchase'])
  assert.equal(importCsv(db, result.csv), 2)
  assert.equal(db.getOrder('kids:9170000000000000001').status, 'pending')
  assert.equal(db.getOrder('women:9170000000000000001').pdd, 'PN-0100')
  const updated = previewTable(t, t.mapping, bindings, db.snapshot())
  assert.equal(updated.existing, 2)
  const seen = new Set()
  const notify = summaries(updated.alerts, seen)
  assert.equal(notify.length, 2)
  assert.ok(!JSON.stringify(notify).includes('9170'))
  assert.equal(summaries(updated.alerts, seen).length, 0)
  const sent = parseTable(
    '订单号\t拼多多单号\t拼多多发货状态\n9170000000000000001\tPN-0100\t已发货',
  )
  importCsv(db, previewTable(sent, sent.mapping, new Map([['', 'women']]), db.snapshot()).csv)
  assert.ok(!db.snapshot().alerts.some((a) => a.kind === 'purchase'))
})
test('invalid batches stop at preview, including wrong shop, unknown state and scientific notation', () => {
  const db = new Store(':memory:')
  const t = table()
  assert.throws(
    () =>
      previewTable(
        t,
        t.mapping,
        new Map([
          ['A', 'kids'],
          ['B', 'kids'],
        ]),
        db.snapshot(),
      ),
    /同一家/,
  )
  for (const [column, value, pattern] of [
    [1, '1.399E+19', /科学/],
    [4, '神秘状态', /识别/],
    [2, '', /下单时间/],
    [4, '', /履约状态/],
    [2, '2024-02-31 03:20', /日期/],
  ]) {
    const bad = table()
    bad.lines[0][column] = value
    assert.throws(() => previewTable(bad, bad.mapping, bindings, db.snapshot()), pattern)
  }
  const duplicate = table([...rows, rows[0]])
  assert.throws(() => previewTable(duplicate, duplicate.mapping, bindings, db.snapshot()), /合并/)
  const unknown = table()
  unknown.lines[1][7] = ''
  assert.throws(() => previewTable(unknown, unknown.mapping, bindings, db.snapshot()), /发货状态/)
  assert.equal(db.list().length, 0)
})
test('TSV, BOM, custom mappings and Malaysian local times are supported', () => {
  const t = parseTable(
    '\uFEFFOrder ID\tCreated Time\tOrder Status\t时间\r\n000123\t2024/2/1 8:05\tAwaiting Shipment\t2024-02-02 19:00',
  )
  const out = previewTable(
    t,
    { ...t.mapping, deadline: 3 },
    new Map([['', 'women']]),
    new Store(':memory:').snapshot(),
  )
  assert.equal(out.orders[0].id, '000123')
  assert.equal(out.orders[0].created, Date.parse('2024-02-01T00:05:00Z'))
  assert.equal(out.alerts[0].kind, 'late')
})
