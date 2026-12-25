// Dedicated, fixed-purpose order reader. Never accepts a tool name, endpoint,
// arbitrary arguments, a raw order or a field path from the browser.
import { check, InputError, DAY, myDay, time } from './rules.js'
import { access, orderSearch, orderCapability } from './hdd-schema.js'
import { randomUUID } from 'node:crypto'

const platformName = /^(?:tik[_ -]?tok(?:[_ -]?shop)?|tk)$/i
const id = (value) =>
  typeof value === 'string' &&
  /^[a-zA-Z0-9_-]{1,80}$/.test(value) &&
  !/^(?:all|none|false|-1|0+|null|undefined)$/i.test(value)
const identifiers = ['order_sn', 'order_id']
const scopeError = '平台或店铺 ID 不一致，已停止读取。请核对两家店的平台 ID。'
const unsupported = '当前订单工具与预期的单店查询结构不一致，已停止。'
const incomplete = '返回数据不完整、含警告或分页异常，本批次未写入。'
const ask = '请先确认订单查询范围与子账号的只读权限。'
const period = 5 * 60 * 1000

export function shopConfig({ kids, women, platform, restricted, verified, confirm }) {
  check(restricted === true && confirm === true, ask)
  const pairs = Object.entries({ kids, women }).filter(([, v]) => v !== '' && v != null)
  check(pairs.length && pairs.every(([, v]) => id(v)), '请至少填写一家店的平台店铺 ID。')
  check(
    new Set(pairs.map(([, v]) => v.toLowerCase())).size === pairs.length,
    '两家店的 ID 不能相同。',
  )
  check(typeof platform === 'string' && platformName.test(platform), '仅支持 TikTok 店铺。')
  return { pairs, platform, verified: verified === true }
}

// For an unannotated listing require independent provider confirmation AND a
// restricted account. A negative or destructive hint can never be overridden.
function checkCatalog(tools, key, cfg) {
  const matches = tools.filter((t) => t.name === orderSearch)
  check(matches.length === 1, unsupported)
  const t = matches[0]
  const hint = access(t)
  check(
    hint === 'readOnly' || (hint === 'unknown' && cfg.verified === true),
    hint === 'unknown'
      ? '货叮咚没有声明只读。请先向官方确认该接口仅查询订单，确认前请用表格导入。'
      : '订单工具标注为非只读或可能修改数据，已阻止。',
  )
  const required = {
    platform: 'string',
    platform_shop_id: 'string',
    page: 'integer',
    page_size: 'integer',
    start_date: 'string',
    end_date: 'string',
  }
  const props = t.inputSchema?.properties
  check(
    Object.entries(required).every(([k, type]) => props?.[k]?.type === type) &&
      (t.inputSchema.required || []).every((k) => Object.hasOwn(required, k)),
    unsupported,
  )
  const fields = new Set(orderCapability(tools, key).fields.map((f) => f.path))
  for (const f of [
    'data.items[].order_sn',
    'data.items[].order_id',
    'data.items[].platform',
    'data.items[].platform_shop_id',
    'data.items[].order_time',
    'data.items[].status',
    'data.pagination.page',
    'data.pagination.has_more',
  ])
    check(fields.has(f), unsupported)
  const variants = props.platform.enum || [props.platform.const ?? cfg.platform]
  check(Array.isArray(variants), unsupported)
  const platform = variants.find((v) => typeof v === 'string' && platformName.test(v))
  check(
    platform && (props.platform.const === undefined || props.platform.const === platform),
    '工具未提供 TikTok 平台，请核对货叮咚授权。',
  )
  return { platform, props }
}
const normalized = (v) =>
  typeof v === 'string' ? v.trim().toLowerCase().replace(/[ _-]/g, '') : ''
const contains = (v, arr) => arr.includes(normalized(v))
const cancelled = ['已取消', '取消', 'cancelled', 'canceled']
const delivered = ['已签收', '已送达', '已完成', 'delivered', 'completed']
const awaiting = [
  '待发货',
  '待打单发货',
  '待出货',
  '待揽收',
  '未出货',
  '未发货',
  '待取件',
  'awaitingshipment',
  'awaitingcollection',
  'toship',
  'pendingshipment',
  'awaitingshipping',
  '待出库',
]
const shipped = ['已发货', '运输中', 'intransit', 'shipped']
const out = ['派送中', 'outfordelivery', 'sedangdihantar']
// A generic failed/delayed delivery gives no attempt count.
const first = [
  '首次派送失败',
  '首派未签收',
  '首次投递失败',
  'firstdeliveryattemptfailed',
  'firstdeliveryattemptunsuccessful',
]
function statusOf(o) {
  const list = o.fulfillment_orders ?? []
  if (!Array.isArray(list) || list.length > 1 || o.platform_aftersale === true) return
  const top = o.status,
    f = list[0] || {}
  const delivery = [f.delivery_status_name, f.delivery_status, top]
  if (contains(top, cancelled)) return 'cancelled'
  if (contains(top, ['unpaid', '待付款', '未付款', 'onhold', '暂挂'])) return
  if (delivery.some((v) => contains(v, delivered))) return 'delivered'
  if (delivery.some((v) => contains(v, first))) return 'failed'
  if (delivery.some((v) => contains(v, out))) return 'out'
  const movement = [top, f.shipping_status_name, f.shipping_status]
  if (movement.some((v) => contains(v, shipped))) return 'shipped'
  if (
    [...movement, f.processing_status_name, f.processing_status].some((v) => contains(v, awaiting))
  )
    return 'pending'
}
function convert(item, now, from) {
  const status = statusOf(item)
  if (!status || !item.order_time) return
  let created
  try {
    if (!['number', 'string'].includes(typeof item.order_time)) return
    created = time(item.order_time)
  } catch {
    return
  }
  if (created > now + 300000 || myDay(created) < from) return
  return { status, created }
}
function validatePage(response, page, limit) {
  const { meta, error, data } = response || {}
  check(
    !error &&
      meta?.complete === true &&
      (!meta.warnings || (Array.isArray(meta.warnings) && !meta.warnings.length)),
    incomplete,
  )
  const p = data?.pagination
  check(
    p?.page === page &&
      typeof p.has_more === 'boolean' &&
      Array.isArray(data.items) &&
      data.items.length <= limit &&
      (!p.has_more || data.items.length > 0) &&
      (p.page_size == null || p.page_size === limit),
    incomplete,
  )
  if (p.total != null) check(Number.isSafeInteger(p.total) && p.total >= 0, incomplete)
  return { items: data.items, p }
}

export async function readPages({ tools, key, config, preview, call, alive, now = Date.now() }) {
  const { platform, props } = checkCatalog(tools, key, config)
  const from = myDay(now - 6 * DAY),
    to = myDay(now)
  const limit = preview ? 5 : 20
  check(
    !(props.page_size.minimum > limit || props.page_size.maximum < limit),
    '接口不支持本次的分页大小。',
  )
  const batches = []
  for (const [shop, remote] of config.pairs) {
    const valid = [],
      seen = new Set()
    let skipped = 0,
      total,
      count = 0
    for (let page = 1; ; page++) {
      check(page <= 20 && alive(), '查询已停止或单店超过 20 页。')
      const response = await call({
        platform,
        platform_shop_id: remote,
        start_date: from,
        end_date: to,
        page,
        page_size: limit,
      })
      check(alive(), '查询已停止。')
      const { items, p } = validatePage(response, page, limit)
      if (page === 1) total = p.total
      check(total === p.total, incomplete)
      for (const item of items) {
        check(
          typeof item?.platform === 'string' &&
            platformName.test(item.platform) &&
            item.platform_shop_id === remote,
          scopeError,
        )
        const marker = item[config.identifier || 'order_sn']
        check(item.order_id !== key && item.order_sn !== key, incomplete)
        if (id(marker)) {
          check(!seen.has(marker), '出现重复订单号或拆包，已停止本批次，请用表格核对。')
          seen.add(marker)
        }
        const order = convert(item, now, from)
        if (!order || !id(marker)) {
          skipped++
          continue
        }
        if (preview) {
          valid.push({
            ...order,
            order_sn: item.order_sn.slice(-6),
            order_id: id(item.order_id) ? item.order_id.slice(-6) : '',
          })
        } else valid.push({ ...order, shop, id: marker })
      }
      count += items.length
      if (total != null) check(p.has_more ? count < total : count === total, incomplete)
      if (preview || !p.has_more) break
    }
    batches.push({ shop, valid, skipped, count })
  }
  return batches
}

// The local process owns the short-lived preview and the active session.
// Nothing in status(), preview responses or SQLite contains the key.
export function createOrderMonitor(db, fetchPages, changed) {
  let job = null,
    timer = null,
    lastError = ''
  const status = () => ({
    active: job?.stage === 'active',
    busy: !!job?.busy,
    stores: job?.stage === 'active' ? job.summary : [],
    last: job?.last || null,
    error: lastError,
  })
  function stop(message = '') {
    clearTimeout(timer)
    if (job) {
      job.abort.abort()
      job.key = ''
    }
    job = null
    lastError = message
  }
  const read = (j, preview) =>
    fetchPages({
      key: j.key,
      config: j.config,
      preview,
      alive: () => job === j,
      signal: j.abort.signal,
    })
  async function preview(body) {
    check(!job || (!job.busy && job.stage === 'waiting'), '请先停止上次查询。')
    const config = shopConfig(body)
    stop()
    const j = { key: body.key, config, stage: 'preview', busy: true, abort: new AbortController() }
    job = j
    try {
      const batches = await read(j, true)
      check(j === job, '核对已停止。')
      const ready = batches.every((s) => s.valid.length)
      const result = {
        stores: batches,
        ready,
        canUseId: batches.every((s) => s.valid.every((v) => v.order_id)),
      }
      if (!ready) {
        stop()
        return result
      }
      j.stage = 'waiting'
      j.busy = false
      j.ticket = randomUUID()
      j.expires = Date.now() + period
      j.canUseId = result.canUseId
      timer = setTimeout(() => {
        if (job === j) stop()
      }, period)
      timer.unref()
      return { ...result, ticket: j.ticket }
    } catch (e) {
      if (job === j) stop()
      throw e
    }
  }
  async function poll() {
    const j = job
    if (j?.stage !== 'active' || j.busy) return
    clearTimeout(timer)
    j.busy = true
    try {
      const batches = await read(j, false)
      check(job === j, '已停止。')
      const summary = []
      db.tx(() => {
        for (const { shop, valid, skipped, count } of batches) {
          let updates = 0
          for (const order of valid) {
            const prior = db.getOrder(shop + ':' + order.id)
            if (prior) {
              if (
                prior.status === order.status ||
                ['cancelled', 'delivered'].includes(prior.status)
              )
                continue
              if (prior.status !== 'pending' && order.status === 'pending') continue
              if (['out', 'failed'].includes(prior.status) && order.status === 'shipped') continue
            }
            db.save(prior ? { shop, id: order.id, status: order.status } : order, 'hdd')
            updates++
          }
          summary.push({ shop, count, skipped, updates })
        }
      })
      j.summary = summary
      j.last = Date.now()
      j.busy = false
      changed()
      timer = setTimeout(() => {
        if (job === j) void poll().catch(() => {})
      }, period)
      timer.unref()
    } catch (e) {
      if (job === j) stop(e instanceof InputError ? e.message : '订单查询失败，请重新核对。')
      throw e
    }
  }
  async function start({ ticket, identifier, confirm }) {
    const j = job
    check(
      j?.stage === 'waiting' && j.ticket === ticket && Date.now() < j.expires,
      '预览失效，请重新核对。',
    )
    check(
      confirm === true &&
        identifiers.includes(identifier) &&
        (identifier === 'order_sn' || j.canUseId),
      '请先核对订单尾号、店铺和时间。',
    )
    clearTimeout(timer)
    j.stage = 'active'
    j.config.identifier = identifier
    j.summary = []
    await poll()
    check(job === j, '读取已停止。')
    return status()
  }
  return { status, preview, start, stop, poll }
}
