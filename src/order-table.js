import { parse } from 'csv-parse/browser/esm/sync'
import { check, time, keyOf, mergeOrder, reminders } from '../server/rules.js'

// Column names are suggestions. The owner confirms every mapping before import.
export const fields = {
  shop: ['店铺', '店铺名称', '店铺ID', '平台店铺ID', 'shop', 'shop name', 'platform_shop_id'],
  id: [
    'TikTok 订单号',
    '平台订单号',
    '平台订单编号',
    '订单号',
    '订单编号',
    'order_sn',
    'order id',
    'platform_order_id',
    'platform_order_sn',
    'id',
  ],
  created: [
    '下单时间',
    '订单时间',
    '订单创建时间',
    'created time',
    'create_time',
    'created_at',
    'created',
    'order_time',
  ],
  status: [
    '履约状态',
    '订单状态',
    '订单线上状态',
    'order status',
    'status',
    'platform_order_status',
  ],
  deadline: [
    '发货截止时间',
    '最迟发货时间',
    '发货时限',
    'ship by time',
    'deadline',
    'rts_sla_time',
  ],
  hdd: ['货叮咚单号', '货叮咚订单号', 'ERP单号', 'hdd'],
  pdd: ['拼多多订单号', '拼多多单号', '拼多多采购单号', 'pdd_order_sn', 'pdd_order_id', 'pdd'],
  paid: ['拼多多付款时间', '采购付款时间', 'pdd_paid_at', 'paid'],
  sent: ['拼多多发货状态', '采购发货状态', 'pdd_shipping_status', 'sent'],
  tracking: ['末端运单号', '物流单号', '快递单号', '运单号', 'tracking number', 'tracking'],
  updated: ['更新时间', '订单更新时间', 'update_time', 'updated_at', 'updated'],
}
const normalize = (value) => String(value).trim().toLowerCase().replace(/[ _-]/g, '')
const statusMap = {
  pending: [
    '待发货',
    '待处理',
    '待打单发货',
    'awaiting shipment',
    'awaiting collection',
    'to ship',
    '待出货',
    '待揽收',
    '待取件',
  ],
  shipped: ['已发货', '运输中', 'in transit', 'shipped'],
  delivered: ['已签收', '已送达', '已完成', 'completed'],
  cancelled: ['已取消', '已取消订单', 'canceled'],
  out: ['派送中', 'out for delivery'],
  failed: [
    '首次派送失败',
    '首派未签收',
    '派送失败',
    'delivery attempt failed',
    'unsuccessful delivery attempt',
  ],
}
function lookup(value, dictionary, error) {
  for (const [key, options] of Object.entries(dictionary))
    if ([key, ...options].some((v) => normalize(v) === normalize(value))) return key
  throw Error(error)
}
export function parseTable(text) {
  check(typeof text === 'string' && text.trim(), '请选择 CSV 文件或粘贴含表头的表格。')
  check(new TextEncoder().encode(text).length <= 4500000, '请拆分到 4.5 MB 以内。')
  check(!text.includes('\uFFFD'), '文字编码异常，请另存为 UTF-8 CSV 或从 Excel 复制。')
  let lines
  try {
    const head = text.split(/\r?\n/, 1)[0]
    lines = parse(text, {
      bom: true,
      skip_empty_lines: true,
      delimiter: head.includes('\t') ? '\t' : ',',
      max_record_size: 100000,
      to: 2002,
    })
  } catch {
    throw Error('列数或引号不一致。请复制含表头的完整区域。')
  }
  const head = lines.shift()?.map((v) => v.trim()) || []
  check(
    head.length >= 2 && head.length <= 300 && lines.length >= 1 && lines.length <= 2000,
    '请包含表头、至少两列和 1 至 2,000 行订单。',
  )
  const mapping = {}
  for (const [key, names] of Object.entries(fields)) {
    const matches = head.flatMap((v, i) =>
      names.some((n) => normalize(n) === normalize(v)) ? [i] : [],
    )
    if (matches.length === 1) mapping[key] = matches[0]
  }
  return { head, mapping, lines }
}
const get = (row, i) => (i == null ? '' : row[i].trim())
export function shopNames(table, mapping) {
  if (mapping.shop == null) return ['']
  return [...new Set(table.lines.map((row) => get(row, mapping.shop)))]
}
function dateValue(value) {
  const m = value.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[ T](\d{1,2}):(\d\d)(?::(\d\d))?$/)
  if (m) {
    const parts = m.slice(1).map((s) => (s || '0').padStart(2, '0'))
    const iso = parts.slice(0, 3).join('-') + 'T' + parts.slice(3).join(':')
    const n = time(iso)
    check(new Date(n + 28800000).toISOString().slice(0, 19) === iso, '请核对日期和时间。')
    return n
  }
  return time(value)
}
function code(value) {
  const v = value.replace(/^'/, '')
  check(
    /^[a-z0-9_-]{1,80}$/i.test(v) && !/^\d+(?:\.\d+)?e[+\-]?\d+$/i.test(v),
    '单号不正确或已被转成科学计数法。请从原表按文本复制。',
  )
  return v
}
export function previewTable(table, mapping, bindings, data) {
  const names = shopNames(table, mapping)
  check(names.length <= 2, '发现两家以上店铺，请按店筛选后重试。')
  check(mapping.shop == null || !names.includes(''), '店铺列含空值，请先补齐。')
  check(
    names.every((n) => ['kids', 'women'].includes(bindings.get(n))) &&
      new Set(bindings.values()).size === names.length,
    '请分别指定童装店和女装店，不能选成同一家。',
  )
  const selected = Object.keys(fields).filter((k) => mapping[k] != null)
  check(selected.includes('id'), '请选择 TikTok 订单号列。')
  check(
    new Set(selected.map((k) => mapping[k])).size === selected.length,
    '同一列不能用于多个字段。',
  )
  const known = new Map(data.orders.map((o) => [keyOf(o), o]))
  const seen = new Set(),
    orders = [],
    patches = []
  let existing = 0
  for (const [i, row] of table.lines.entries()) {
    try {
      const p = { shop: bindings.get(get(row, mapping.shop)) }
      for (const k of selected) {
        if (k === 'shop') continue
        const v = get(row, mapping[k])
        if (!v) continue
        if (['created', 'deadline', 'paid', 'updated'].includes(k)) p[k] = dateValue(v)
        else if (k === 'status')
          p.status = lookup(
            v,
            statusMap,
            '无法识别履约状态，请核实后改成待发货、已发货、派送中、首次派送失败、已签收或已取消。',
          )
        else if (k === 'sent')
          p.sent =
            lookup(
              v,
              {
                1: ['已发货', '已出货', '是', 'true', 'shipped'],
                0: ['未发货', '待发货', '未出货', '否', 'false', 'unshipped'],
              },
              '请将拼多多发货状态填为已发货或未发货。',
            ) === '1'
        else p[k] = code(v)
      }
      check(p.id, '缺少 TikTok 订单号。')
      const id = keyOf(p)
      check(!seen.has(id), '该店的此订单有多行，请先合并同一订单。')
      seen.add(id)
      const old = known.get(id)
      if (old) existing++
      check(
        old || (p.created && p.status),
        '新增订单请同时提供下单时间和履约状态，防止把历史订单当成新单。',
      )
      check(!p.deadline || p.deadline >= (p.created || old?.created), '发货截止时间早于下单时间。')
      check((p.paid == null && p.sent == null) || p.pdd, '更新采购进度需要同时提供拼多多订单号。')
      check(
        !p.pdd || p.pdd === old?.pdd || p.sent != null,
        '新增拼多多订单需要明确填写商家发货状态。',
      )
      const order = mergeOrder(old, p, 'csv')
      check(
        !(old && order === old && p.updated < old.stamps.csv),
        '更新时间早于本地记录，请核对后重试。',
      )
      orders.push(order)
      patches.push(p)
    } catch (e) {
      throw Error('第 ' + (i + 2) + ' 行 · ' + e.message)
    }
  }
  const columns = ['shop', ...selected.filter((k) => k !== 'shop')]
  // All values are now validated IDs, integers or canonical state names.
  const csv = [
    columns.join(','),
    ...patches.map((p) =>
      columns.map((k) => (typeof p[k] === 'boolean' ? Number(p[k]) : (p[k] ?? ''))).join(','),
    ),
  ].join('\n')
  check(csv.length < 900000, '请拆分至 900 KB 以内。')
  const done = new Set(data.alerts.filter((b) => b.done).map((b) => b.id))
  const alerts = reminders(orders, data.scores, data.config, Date.now()).filter(
    (a) => a.order && !done.has(a.id),
  )
  return { orders, existing, csv, alerts }
}
