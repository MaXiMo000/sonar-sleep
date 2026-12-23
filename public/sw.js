// Offline support: caches the app shell and the build assets the current page
// uses, drops assets from older builds, and handles push notifications.
const CACHE = 'sonar-v2'
const SHELL = ['/', '/sonar-worklet.js', '/manifest.webmanifest', '/favicon.svg', '/icons/icon-192.png']
const ASSET_RE = /\/assets\/[\w.-]+\.(?:js|css)/g

/** Caches the scripts and styles a page references and deletes ones from older builds. */
async function syncAssets(html) {
  const cache = await caches.open(CACHE)
  const current = new Set(html.match(ASSET_RE) ?? [])
  for (const req of await cache.keys()) {
    const path = new URL(req.url).pathname
    if (/^\/assets\/.+\.(js|css)$/.test(path) && !current.has(path)) await cache.delete(req)
  }
  await Promise.all([...current].map((p) => cache.match(p).then((hit) => hit || cache.add(p))))
}

self.addEventListener('install', (e) => {
  e.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE)
      await cache.addAll(SHELL)
      // The first visit loads before this worker exists, so fetch its assets now.
      const index = await cache.match('/')
      if (index) await syncAssets(await index.text())
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return

  if (e.request.mode === 'navigate') {
    // Network first so a new build shows up at once, but only for 2 s: a sleeping free server
    // takes ~15 s to answer, so after that the cached shell opens and the new one is saved for next time.
    const network = fetch(e.request).then((res) => {
      if (res.ok) {
        const copy = res.clone()
        e.waitUntil(caches.open(CACHE).then((c) => c.put('/', copy.clone())).then(() => copy.text()).then(syncAssets))
      }
      return res
    })
    e.waitUntil(network.catch(() => {}))
    e.respondWith(
      caches.match('/').then((cached) =>
        cached
          ? Promise.race([network, new Promise((resolve) => setTimeout(() => resolve(cached), 2000))]).catch(() => cached)
          : network.catch(() => Response.error()),
      ),
    )
    return
  }

  // Hashed build assets never change, so cache first; other files network first.
  const immutable = url.pathname.startsWith('/assets/')
  e.respondWith(
    (immutable ? caches.match(e.request) : Promise.resolve(undefined)).then(
      (hit) =>
        hit ||
        fetch(e.request)
          .then((res) => {
            if (res.ok && (immutable || SHELL.includes(url.pathname))) {
              const copy = res.clone()
              e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy)))
            }
            return res
          })
          .catch(() => caches.match(e.request).then((cached) => cached || Response.error())),
    ),
  )
})

self.addEventListener('push', (e) => {
  let data = {}
  try {
    data = e.data ? e.data.json() : {}
  } catch {}
  const title = typeof data.title === 'string' ? data.title : 'Sonar Sleep'
  e.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === 'string' ? data.body : '',
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      tag: 'reminder',
      data: { url: typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/' },
    }),
  )
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const target = new URL(e.notification.data?.url || '/', location.origin)
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      const win = wins.find((w) => new URL(w.url).origin === location.origin)
      // An open window may be mid-night: change its route in place instead of reloading it.
      if (win) return win.focus().then(() => win.postMessage({ hash: target.hash }))
      return self.clients.openWindow(target.href)
    }),
  )
})
