import { createHmac } from 'node:crypto'
import { check, DAY, shops, keyOf } from './rules.js'
import { orderArgs, queryHdd } from './hdd-mcp.js'

// TikTok Shop Open Platform v202309. Use the same bytes for signing and POST.
export function signedRequest(path, params, payload, appKey, secret, token, now = Date.now()) {
  const query = { ...params, app_key: appKey, timestamp: String(Math.floor(now / 1000)) }
  const body = payload === undefined ? '' : JSON.stringify(payload)
  const message =
    path +
    Object.keys(query)
      .sort()
      .map((k) => k + query[k])
      .join('') +
    body
  query.sign = createHmac('sha256', secret)
    .update(secret + message + secret)
    .digest('hex')
  return [
    'https://open-api.tiktokglobalshop.com' + path + '?' + new URLSearchParams(query),
    {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', 'x-tts-access-token': token },
      ...(body ? { body } : {}),
    },
  ]
}
async function request(url, opts, client) {
  const res = await client(url, { ...opts, redirect: 'error', signal: AbortSignal.timeout(15000) })
  if (!res.ok) throw Error('remote')
  return await res.json()
}
const statusMap = {
  UNPAID: 'pending',
  ON_HOLD: 'pending',
  AWAITING_SHIPMENT: 'pending',
  AWAITING_COLLECTION: 'pending',
  PARTIALLY_SHIPPING: 'pending',
  IN_TRANSIT: 'shipped',
  DELIVERED: 'delivered',
  COMPLETED: 'delivered',
  CANCELLED: 'cancelled',
}
export function fromTikTok(shop, o) {
  const status = statusMap[o.status]
  check(typeof status === 'string' && o.create_time && o.update_time, '请核对 TikTok 状态字段')
  const line = o.line_items?.[0]
  return {
    shop,
    id: o.id,
    created: o.create_time,
    updated: o.update_time,
    status,
    ...(line?.product_name ? { title: line.product_name.slice(0, 240) } : {}),
    ...(o.rts_sla_time || o.ship_by_time ? { deadline: o.rts_sla_time || o.ship_by_time } : {}),
    ...(o.tracking_number ? { tracking: o.tracking_number } : {}),
  }
}
// Only precise failed-attempt events count. A generic delay is insufficient.
export function fromTracking(events) {
  check(Array.isArray(events), '缺少轨迹')
  const sorted = events.filter((e) => e.update_time).sort((a, b) => a.update_time - b.update_time)
  let first = null,
    last = null
  for (const e of sorted) {
    const text = (e.description || '').trim()
    if (
      /delivery attempt (?:was )?(?:unsuccessful|failed)|unsuccessful delivery attempt|failed delivery attempt|delivery unsuccessful|首次派送失败|派送未成功|percubaan penghantaran gagal/i.test(
        text,
      )
    ) {
      first ??= e.update_time
      last = { status: 'failed', updated: e.update_time }
    } else if (/out for delivery|派送中|sedang dihantar/i.test(text))
      last = { status: 'out', updated: e.update_time }
  }
  return last && { ...last, first }
}
const atPath = (data, path) =>
  String(path)
    .split('.')
    .reduce((obj, k) => (obj && Object.hasOwn(obj, k) ? obj[k] : undefined), data)

// API response fields depend on the account's approved ERP integration.
export function mapHdd(data, shop, fields) {
  const rows = atPath(data, fields.rows)
  check(
    Array.isArray(rows) && fields.id && fields.store && fields.updated,
    '需要配置货叮咚返回字段',
  )
  return rows.map((row) => {
    check(String(atPath(row, fields.store)) === shop.remote, '货叮咚店铺不匹配')
    const p = { shop: shop.name }
    for (const field of [
      'id',
      'title',
      'created',
      'deadline',
      'hdd',
      'pdd',
      'paid',
      'tracking',
      'updated',
    ]) {
      const v = fields[field] && atPath(row, fields[field])
      if (v != null && v !== '') p[field] = v
    }
    check(p.updated && p.id, '货叮咚订单缺少关键字段')
    for (const field of ['sent', 'status']) {
      const v = fields[field] && atPath(row, fields[field])
      if (v == null || v === '') continue
      const map = fields[field + 'Map']
      check(map && Object.hasOwn(map, v), '未映射的货叮咚状态')
      p[field] = map[v]
    }
    return p
  })
}
export function createSync(db, env, changed, client = fetch) {
  const jobs = {}
  const { TT_APP_KEY: appKey, TT_APP_SECRET: secret } = env
  const codes = new Set()
  for (const shop of Object.keys(shops)) {
    const prefix = shop.toUpperCase() + '_'
    const cipher = env[prefix + 'TT_CIPHER'],
      token = env[prefix + 'TT_TOKEN']
    const remote = env[prefix + 'HDD_SHOP'],
      hddToken = env[prefix + 'HDD_TOKEN']
    if (cipher && token && appKey && secret) {
      check(!codes.has('tt' + cipher), '两店不能使用同一个 shop_cipher')
      codes.add('tt' + cipher)
      const call = async (path, params, payload) => {
        const [url, options] = signedRequest(
          path,
          { ...params, shop_cipher: cipher },
          payload,
          appKey,
          secret,
          token,
        )
        const value = await request(url, options, client)
        check(value.code === 0 && value.data, 'TikTok 授权或接口请求失败')
        return value.data
      }
      jobs[shop + ':tt'] = async () => {
        const end = Math.floor(Date.now() / 1000)
        const cursor = 'ttSince:' + shop
        const start = db.get(cursor, end - (7 * DAY) / 1000)
        let page = '',
          i = 0
        do {
          const data = await call(
            '/order/202309/orders/search',
            { page_size: '100', ...(page ? { page_token: page } : {}) },
            { update_time_ge: start - 120, update_time_lt: end },
          )
          check(Array.isArray(data.orders), '缺少订单列表')
          db.tx(() => {
            for (const o of data.orders) {
              if (['UNPAID', 'ON_HOLD'].includes(o.status)) continue
              const p = fromTikTok(shop, o)
              const prior = db.getOrder(keyOf(p))
              if (prior?.stamps?.tt >= Number(o.update_time) * 1000) continue
              db.save(p, 'tt')
            }
          })
          page = data.next_page_token
          check(++i < 100 || !page, '请分段同步')
        } while (page)
        db.set(cursor, end)
      }
      if (env.TT_TRACKING === '1')
        jobs[shop + ':tracking'] = async () => {
          const active = db
            .list()
            .filter((o) => o.shop === shop && ['shipped', 'out', 'failed'].includes(o.status))
          const cursor = 'trackIndex:' + shop
          const offset = db.get(cursor, 0)
          let errors = 0
          for (let j = 0; j < Math.min(active.length, 10); j++) {
            const o = active[(offset + j) % active.length]
            try {
              const data = await call(
                '/logistics/202309/orders/' + encodeURIComponent(o.id) + '/tracking',
                {},
              )
              const event = fromTracking(data.tracking)
              if (event) db.save({ id: o.id, shop, ...event }, 'tracking')
            } catch {
              errors++
            }
          }
          db.set(cursor, active.length ? (offset + 10) % active.length : 0)
          check(!errors, '部分轨迹读取失败')
        }
    }
    const key = env[prefix + 'HDD_MCP_KEY'] || env.HDD_MCP_KEY
    const useMcp = key && env.HDD_MCP_TOOL && env.HDD_MCP_ARGS
    const useGet = hddToken && env.HDD_URL
    if (remote && env.HDD_MAP && (useMcp || useGet)) {
      check(!(useMcp && useGet), '同一店铺请只配置一种货叮咚查询方式')
      check(!codes.has('hdd' + remote), '两店不能使用同一个货叮咚店铺 ID')
      codes.add('hdd' + remote)
      jobs[shop + ':hdd'] = async () => {
        const start = Date.now()
        const cursor = ['hddSince', shop, remote, useMcp ? env.HDD_MCP_TOOL : 'get'].join(':')
        const since = Math.floor(db.get(cursor, start - 7 * DAY) / 1000) - 120
        let res
        if (useMcp) {
          res = await queryHdd(
            key,
            env.HDD_MCP_TOOL,
            orderArgs(env.HDD_MCP_ARGS, remote, since),
            client,
          )
        } else {
          const url = new URL(
            env.HDD_URL.replaceAll('{shop}', encodeURIComponent(remote)).replaceAll(
              '{since}',
              String(since),
            ),
          )
          check(url.protocol === 'https:', '需要 HTTPS')
          res = await request(url, { headers: { Authorization: 'Bearer ' + hddToken } }, client)
        }
        const fields = JSON.parse(env.HDD_MAP)
        if (fields.more) check(!atPath(res, fields.more), '请先汇总所有分页')
        const rows = mapHdd(res, { name: shop, remote }, fields)
        db.tx(() => {
          for (const row of rows) db.save(row, 'hdd')
          db.set(cursor, start)
        })
      }
    }
  }
  const running = new Set()
  function status() {
    return Object.fromEntries(
      Object.keys(jobs).map((k) => [k, { ...db.get('sync:' + k, {}), busy: running.has(k) }]),
    )
  }
  async function poll() {
    await Promise.all(
      Object.entries(jobs).map(async ([key, fn]) => {
        if (running.has(key)) return
        running.add(key)
        try {
          await fn()
          db.set('sync:' + key, { success: Date.now() })
          changed()
        } catch {
          db.set('sync:' + key, { ...db.get('sync:' + key, {}), failed: Date.now() })
        } finally {
          running.delete(key)
        }
      }),
    )
  }
  return { poll, status }
}
