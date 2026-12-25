import { sendNotification, generateVAPIDKeys } from 'web-push'
import { shops, check } from './rules.js'

export function validateSubscription(sub) {
  let u
  try {
    u = new URL(sub.endpoint)
  } catch {}
  const allowed = [
    'fcm.googleapis.com',
    'updates.push.services.mozilla.com',
    'web.push.apple.com',
    'push.services.mozilla.com',
  ]
  check(
    u &&
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      (allowed.includes(u.hostname) ||
        u.hostname.endsWith('.push.apple.com') ||
        u.hostname.endsWith('.notify.windows.com')),
    '不支持此设备的推送服务',
  )
  for (const [key, len] of [
    ['p256dh', 65],
    ['auth', 16],
  ]) {
    const s = sub.keys?.[key]
    check(typeof s === 'string' && Buffer.from(s, 'base64url').length === len, '订阅信息不完整')
  }
}

export function createPush(db, subject, send = sendNotification) {
  let keys = db.get('vapid')
  if (!keys) {
    keys = generateVAPIDKeys()
    db.set('vapid', keys)
  }
  const options = { TTL: 3600, urgency: 'high', timeout: 9000, vapidDetails: { ...keys, subject } }
  let running = false
  async function deliver(sub, alerts) {
    const fresh = alerts.filter((a) => !a.done && !db.received(sub.endpoint, a.id))
    if (!fresh.length) return
    const first = fresh[0]
    const title =
      shops[first.shop] +
      ' · ' +
      first.title +
      (fresh.length > 1 ? ' 等 ' + fresh.length + ' 条' : '')
    const payload = {
      title,
      body: '打开包裹铃查看详情',
      tag: 'pb-' + first.kind + '-' + first.shop + '-' + Date.now(),
    }
    try {
      await send(sub, JSON.stringify(payload), options)
      db.mark(
        sub.endpoint,
        fresh.map((a) => a.id),
      )
    } catch (e) {
      if ([404, 410].includes(e.statusCode)) db.forget(sub.endpoint)
      else db.set('pushError', Date.now())
    }
  }
  return {
    publicKey: subject ? keys.publicKey : null,
    async test(endpoint) {
      const sub = db.devices().find((s) => s.endpoint === endpoint)
      check(subject && sub, '请先开启本机通知')
      try {
        await send(
          sub,
          JSON.stringify({ title: '包裹铃 · 测试通知', body: '本机可以接收提醒', tag: 'test' }),
          options,
        )
      } catch {
        check(false, '推送服务未接受请求，请检查配置和网络')
      }
    },
    async tick() {
      if (running || !subject) return
      running = true
      try {
        const devices = db.devices()
        if (devices.length) {
          const { alerts } = db.snapshot()
          await Promise.all(devices.map((s) => deliver(s, alerts)))
        }
      } finally {
        running = false
      }
    },
  }
}
