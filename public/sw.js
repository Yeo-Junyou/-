self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('push', (e) => {
  const { title, body, tag } = e.data.json()
  e.waitUntil(self.registration.showNotification(title, { body, tag, icon: '/icon-192.png' }))
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  e.waitUntil(
    (async () => {
      const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const t of tabs)
        if ('focus' in t) {
          t.postMessage({ refresh: true })
          return t.focus()
        }
      return self.clients.openWindow('/')
    })(),
  )
})
// Only forward the extracted order number via a local fragment. No shared text reaches the server.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method === 'POST' && url.origin === self.location.origin && url.pathname === '/') {
    e.respondWith(
      (async () => {
        const form = await e.request.formData()
        const id =
          Array.from(form.values())
            .join(' ')
            .match(/\b\d{6}-\d{8,30}\b/)?.[0] || ''
        return Response.redirect(self.location.origin + '/#share=' + id, 303)
      })(),
    )
  }
})
