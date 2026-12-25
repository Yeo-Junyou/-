import { DatabaseSync } from 'node:sqlite'
import { defaults, shops, keyOf, reminders, mergeOrder, check, InputError, DAY } from './rules.js'
import { parse } from 'csv-parse/sync'

export class Store {
  constructor(path) {
    this.db = new DatabaseSync(path)
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS kv (id TEXT PRIMARY KEY, value TEXT);
      CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, record TEXT);
      CREATE TABLE IF NOT EXISTS dismissed (id TEXT PRIMARY KEY, at INTEGER);
      CREATE TABLE IF NOT EXISTS devices (endpoint TEXT PRIMARY KEY, subscription TEXT);
      CREATE TABLE IF NOT EXISTS receipts (endpoint TEXT, alert TEXT, sent INTEGER, PRIMARY KEY(endpoint,alert));
    `)
  }
  tx(action) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = action()
      this.db.exec('COMMIT')
      return result
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  get(key, fallback = null) {
    const row = this.db.prepare('SELECT value FROM kv WHERE id=?').get(key)
    return row ? JSON.parse(row.value) : fallback
  }
  set(key, value) {
    this.db.prepare('INSERT OR REPLACE INTO kv VALUES(?,?)').run(key, JSON.stringify(value))
  }
  put(order) {
    this.db
      .prepare('INSERT OR REPLACE INTO orders VALUES(?,?)')
      .run(keyOf(order), JSON.stringify(order))
  }
  getOrder(id) {
    const item = this.db.prepare('SELECT record FROM orders WHERE id=?').get(id)
    return item ? JSON.parse(item.record) : null
  }
  save(p, source = 'manual') {
    check(p && typeof p === 'object', '缺少订单')
    const old = this.getOrder(keyOf(p))
    if (source === 'manual')
      check((old?.modified ?? null) === (p.modified ?? null), '订单已存在或已更新，请刷新后再编辑')
    const order = mergeOrder(old, p, source)
    this.put(order)
    return order
  }
  list() {
    return this.db
      .prepare('SELECT record FROM orders')
      .all()
      .map((r) => JSON.parse(r.record))
      .sort((a, b) => b.created - a.created)
  }
  snapshot(now = Date.now()) {
    const pairs = (prefix, def) =>
      Object.fromEntries(Object.keys(shops).map((s) => [s, this.get(prefix + ':' + s, def)]))
    const config = pairs('config', defaults),
      scores = pairs('score', null),
      orders = this.list()
    const done = new Map(
      this.db
        .prepare('SELECT * FROM dismissed')
        .all()
        .map((r) => [r.id, r.at]),
    )
    const alerts = reminders(orders, scores, config, now).map((a) => ({
      ...a,
      done: done.get(a.id) || null,
    }))
    return { config, scores, orders, alerts, now }
  }
  dismiss(id, done) {
    check(
      this.snapshot().alerts.some((a) => a.id === id),
      '提醒已解除，请刷新',
    )
    if (done) this.db.prepare('INSERT OR REPLACE INTO dismissed VALUES(?,?)').run(id, Date.now())
    else this.db.prepare('DELETE FROM dismissed WHERE id=?').run(id)
  }
  devices() {
    return this.db
      .prepare('SELECT * FROM devices')
      .all()
      .map((d) => JSON.parse(d.subscription))
  }
  subscribe(sub) {
    this.db
      .prepare('INSERT OR REPLACE INTO devices VALUES(?,?)')
      .run(sub.endpoint, JSON.stringify(sub))
  }
  forget(endpoint) {
    this.db.prepare('DELETE FROM devices WHERE endpoint=?').run(endpoint)
    this.db.prepare('DELETE FROM receipts WHERE endpoint=?').run(endpoint)
  }
  received(endpoint, id) {
    return !!this.db
      .prepare('SELECT 1 FROM receipts WHERE endpoint=? AND alert=?')
      .get(endpoint, id)
  }
  mark(endpoint, ids) {
    this.tx(() =>
      ids.forEach((id) =>
        this.db
          .prepare('INSERT OR IGNORE INTO receipts VALUES(?,?,?)')
          .run(endpoint, id, Date.now()),
      ),
    )
  }
  prune() {
    this.db
      .prepare(
        "DELETE FROM orders WHERE json_extract(record,'$.status') IN ('delivered','cancelled') AND json_extract(record,'$.modified')<?",
      )
      .run(Date.now() - 90 * DAY)
  }
}

export const columns = [
  'shop',
  'id',
  'title',
  'created',
  'deadline',
  'hdd',
  'pdd',
  'paid',
  'sent',
  'status',
  'tracking',
  'updated',
]
export function importCsv(db, csv) {
  check(typeof csv === 'string', '请选择 CSV 文件')
  let rows
  try {
    rows = parse(csv, {
      bom: true,
      trim: true,
      skip_empty_lines: true,
      columns: (header) => {
        check(
          header.includes('shop') &&
            header.includes('id') &&
            header.every((k) => columns.includes(k)) &&
            new Set(header).size === header.length,
          '表头需与模板一致，至少包含 shop、id',
        )
        return header
      },
    })
  } catch (e) {
    if (e instanceof InputError) throw e
    throw new InputError('请检查 CSV 列数、编码和引号')
  }
  check(rows.length && rows.length <= 2000, '请一次导入 1 到 2000 行')
  return db.tx(() => {
    for (const [i, row] of rows.entries()) {
      const patch = Object.fromEntries(Object.entries(row).filter(([, v]) => v !== ''))
      try {
        if (patch.sent !== undefined) {
          check(['0', '1'].includes(patch.sent), 'sent 请用 0 或 1')
          patch.sent = patch.sent === '1'
        }
        db.save(patch, 'csv')
      } catch (e) {
        if (e instanceof InputError) throw new InputError('第 ' + (i + 2) + ' 行，' + e.message)
        throw e
      }
    }
    return rows.length
  })
}
