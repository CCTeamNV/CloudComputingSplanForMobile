// Push messages (ADR 0014); imported by the generated service worker (vite.config.ts).
self.addEventListener('push', (event) => {
  const { title, body, day, tag } = event.data.json()
  event.waitUntil(
    self.registration.showNotification(title, { body, tag, data: { day }, icon: '/icon-192-v2.png', lang: 'de' }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = `/?day=${event.notification.data.day}`
  event.waitUntil(
    (async () => {
      const [open] = await self.clients.matchAll({ type: 'window' })
      try {
        await (await open.focus()).navigate(url)
      } catch {
        await self.clients.openWindow(url) // app not open, or a tab this worker does not control
      }
    })(),
  )
})
