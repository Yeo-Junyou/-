export const shops = { kids: '童装店', women: '女装店' }
export const defaults = {
  lead: 6,
  purchase: 24,
  reviewHour: 10,
  target: 4.5,
  review: true,
  newOrders: true,
}
export const HOUR = 3600000
export const DAY = 24 * HOUR
export const myDay = (ms) => new Date(ms + 8 * HOUR).toISOString().slice(0, 10)
export const states = ['pending', 'shipped', 'out', 'failed', 'delivered', 'cancelled']
export class InputError extends Error {}
export function check(ok, msg) {
  if (!ok) throw new InputError(msg)
}
export const keyOf = (o) => o.shop + ':' + o.id
export function validateShop(shop) {
  check(Object.hasOwn(shops, shop) && typeof shop === 'string', '请选择童装店或女装店')
}
const validId = (id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id)
export function time(value) {
  if (typeof value === 'string' && !/^\d+$/.test(value)) {
    let s = value.trim().replace(' ', 'T')
    if (/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/.test(s)) s += '+08:00'
    check(/(Z|[+-]\d\d:\d\d)$/.test(s), '请填写马来西亚时间或带时区的日期')
    value = Date.parse(s)
  }
  const n = Number(value) < 1e11 ? Number(value) * 1000 : Number(value)
  check(Number.isSafeInteger(n) && n > 1.5e12 && n < 5e12, '日期格式错误')
  return n
}
export function settings(p) {
  const out = {}
  for (const [k, min, max, step] of [
    ['lead', 1, 72, 1],
    ['purchase', 1, 168, 1],
    ['reviewHour', 0, 23, 1],
    ['target', 1, 5, 0.01],
  ]) {
    const n = Number(p[k])
    check(
      p[k] !== '' &&
        Number.isFinite(n) &&
        n >= min &&
        n <= max &&
        (step !== 1 || Number.isInteger(n)),
      '请检查提醒时间和目标分数',
    )
    out[k] = n
  }
  for (const k of ['review', 'newOrders']) {
    check(typeof p[k] === 'boolean', '请选择提醒开关')
    out[k] = p[k]
  }
  return out
}

// All platforms use the pair (store, TikTok order) as their join key.
// Omitted fields preserve the other system's data. An older source cannot rewind a shipment.
export function mergeOrder(old, p, source = 'manual', now = Date.now()) {
  validateShop(p.shop)
  check(validId(p.id), '订单号仅支持字母、数字、下划线和短横线，请将长单号保存为文本')
  check(!old || keyOf(old) === keyOf(p), '订单关联不一致')
  const o = old
    ? { ...old }
    : {
        shop: p.shop,
        id: p.id,
        status: 'pending',
        title: '',
        hdd: '',
        pdd: '',
        paid: null,
        sent: false,
        deadline: null,
        failedAt: null,
        tracking: '',
        created: now,
      }
  const manual = source === 'manual'
  const at = p.updated ? time(p.updated) : now
  check(at <= now + 300000, '更新时间不能在未来')
  if (source === 'pdd') check(old && p.pdd && p.pdd === o.pdd, '请先关联正确的拼多多单号')
  if (!manual && o.stamps?.[source] >= at && p.updated) return o
  for (const k of ['hdd', 'pdd', 'tracking']) {
    if (p[k] === undefined) continue
    check(p[k] === '' || validId(p[k]), '关联单号格式错误')
    if (!manual && k !== 'tracking' && o[k] && o[k] !== p[k])
      throw new InputError('关联单号冲突，请手动核对')
    o[k] = p[k]
  }
  if (p.title !== undefined) {
    check(typeof p.title === 'string' && p.title.length <= 240, '商品名最多 240 字')
    o.title = p.title.trim()
  }
  if (p.created != null) o.created = time(p.created)
  check(o.created <= now + 300000, '下单时间不能在未来')
  if (p.deadline !== undefined) o.deadline = p.deadline ? time(p.deadline) : null
  if (p.paid !== undefined) o.paid = p.paid ? time(p.paid) : null
  check(!o.paid || (o.pdd && o.paid <= now + 300000), '请填写拼多多单号，付款时间不能在未来')
  if (p.sent !== undefined) {
    check(typeof p.sent === 'boolean', '采购发货状态错误')
    if (manual || !o.sent) o.sent = p.sent
  }
  check(!o.sent || o.pdd, '请填写已发货的拼多多单号')
  if (p.status !== undefined) {
    check(states.includes(p.status), '无法识别履约状态')
    const terminal = ['cancelled', 'delivered'].includes(o.status)
    if (
      manual ||
      (!terminal &&
        (p.status !== 'pending' || o.status === 'pending') &&
        (!['failed', 'out'].includes(o.status) || p.status !== 'shipped') &&
        at >= (o.statusAt || 0))
    ) {
      if (!old || p.status !== o.status) o.statusAt = at
      o.status = p.status
      if (p.status === 'failed' && !o.failedAt) o.failedAt = p.first ? time(p.first) : at
    }
  }
  o.stamps = { ...o.stamps, [source]: at }
  o.modified = Math.max(now, (old?.modified || 0) + 1)
  return o
}

export function reminders(orders, scores, config, now = Date.now()) {
  const result = []
  for (const o of orders) {
    const c = config[o.shop]
    const add = (kind, when, priority, title, tag = '') =>
      result.push({
        id: [keyOf(o), kind, tag].join(':'),
        shop: o.shop,
        order: keyOf(o),
        kind,
        when,
        priority,
        title,
      })
    if (o.status === 'pending') {
      if (o.deadline && now >= o.deadline) add('late', o.deadline, 0, '发货已逾期', o.deadline)
      else if (o.deadline && o.deadline - now <= c.lead * HOUR)
        add('due', o.deadline, 1, '即将超时', o.deadline)
      else if (!o.deadline) add('missing', o.created, 4, '补录发货时限')
      if (
        c.newOrders &&
        now - o.created < DAY &&
        (o.stamps?.tt || o.stamps?.hdd || o.stamps?.csv || (!o.hdd && !o.pdd))
      )
        add('new', o.created, 3, '新订单')
    }
    if (o.pdd && !o.sent && !['cancelled', 'delivered'].includes(o.status)) {
      if (!o.paid) add('payment', o.created, 4, '补录付款时间', o.pdd)
      else if (now - o.paid >= c.purchase * HOUR)
        add('purchase', o.paid, 2, '采购超时', o.pdd + '-' + o.paid + '-' + c.purchase)
    }
    if (o.status === 'failed') add('failed', o.failedAt, 1, '首派未签收')
  }
  const today = myDay(now)
  for (const shop of Object.keys(shops)) {
    const c = config[shop],
      s = scores[shop]
    const reviewTime = Date.parse(today + 'T00:00:00+08:00') + c.reviewHour * HOUR
    const below = s && s.value < c.target && (myDay(s.at) === today || now >= reviewTime)
    if (c.review && (below || (now >= reviewTime && (!s || myDay(s.at) !== today)))) {
      result.push({
        id: shop + ':score:' + today + ':' + (below ? 'low' : 'check'),
        shop,
        kind: 'score',
        when: below ? s.at : reviewTime,
        priority: below ? 2 : 5,
        title: below ? '评分低于目标' : '复查店铺评分',
      })
    }
  }
  return result.sort(
    (a, b) => a.priority - b.priority || (a.kind === 'new' ? b.when - a.when : a.when - b.when),
  )
}
