import { HOUR, mergeOrder } from './rules.js'
export function seed(db, now = Date.now()) {
  const data = [
    ['kids', '583102', '小熊印花纯棉短袖', -49, -1.4, -46, true],
    ['women', '583126', '法式碎花连衣裙', -45, 1.8, -42, true],
    ['kids', '582991', '条纹背带套装', -158, -110, -154, true, 'failed'],
    ['women', '583134', '针织短袖上衣', -29, 20, -26.6, false],
    ['kids', '583151', '樱桃刺绣连衣裙', -26, 24, -24.7, false],
    ['women', '583202', '高腰阔腿牛仔裤', -0.12, 49],
    ['kids', '583198', '彩虹拼色卫衣', -0.31, 47],
    ['women', '583195', '蝴蝶结衬衫', -0.56, 46],
    ['kids', '582914', '海军蓝条纹 T 恤', -120, -78, -119, true, 'out'],
    ['women', '582851', '圆领针织开衫', -193, -150, -190, true, 'delivered'],
  ]
  for (const [shop, id, title, created, deadline, paid, sent, status = 'pending'] of data) {
    const record = {
      shop,
      id: '576482' + id,
      title,
      created: now + created * HOUR,
      deadline: now + deadline * HOUR,
      status,
      updated: status === 'failed' ? now - 2.5 * HOUR : now,
    }
    if (paid)
      Object.assign(record, {
        hdd: 'HDD' + id,
        pdd: '261202-827' + id,
        paid: now + paid * HOUR,
        sent,
        tracking: status === 'pending' ? '' : 'MY' + id + 'EX',
      })
    db.put(mergeOrder(null, record, 'demo', now))
  }
  for (const [shop, value] of [
    ['kids', 4.82],
    ['women', 4.68],
  ])
    db.set('score:' + shop, { at: now, value })
}
