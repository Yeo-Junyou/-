// Keep identifiers in memory only. A notification contains counts, never order details.
export function summaries(alerts, seen) {
  const groups = new Map()
  for (const { id, shop, title, done } of alerts) {
    if (done || seen.has(id)) continue
    seen.add(id)
    if (!groups.has(shop)) groups.set(shop, new Map())
    const counts = groups.get(shop)
    counts.set(title, (counts.get(title) || 0) + 1)
  }
  return [...groups].map(([shop, counts]) => [
    shop,
    [...counts].map(([title, n]) => title + ' ' + n + ' 条').join(' · '),
  ])
}
