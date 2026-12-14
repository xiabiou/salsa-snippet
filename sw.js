// Service worker: offline app shell + Android share-target inbox.
const VERSION = 'salsa-v1.0.0';
const SHELL = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest',
  'js/app.js', 'js/db.js', 'js/files.js', 'js/media.js', 'js/player.js', 'js/ui.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION && k !== 'share-inbox') await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method === 'POST' && url.pathname.endsWith('/share-target')) {
    e.respondWith(handleShare(e.request));
    return;
  }
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(staleWhileRevalidate(e));
});

async function staleWhileRevalidate(e) {
  const req = e.request;
  const cache = await caches.open(VERSION);
  const cached = await cache.match(req, { ignoreSearch: true });
  const network = fetch(req).then(res => {
    if (res.ok && res.type === 'basic' && !new URL(req.url).search) cache.put(req, res.clone());
    return res;
  }).catch(() => null);
  if (cached) { e.waitUntil(network); return cached; }
  const res = await network;
  if (res) return res;
  if (req.mode === 'navigate') return (await cache.match('./')) || Response.error();
  return Response.error();
}

async function handleShare(request) {
  const form = await request.formData();
  const cache = await caches.open('share-inbox');
  for (const k of await cache.keys()) await cache.delete(k);
  const base = self.registration.scope;
  const files = form.getAll('video').filter(f => f && typeof f !== 'string' && f.size);
  let i = 0;
  for (const f of files) {
    await cache.put(new URL(`__share/${i++}`, base).href, new Response(f, {
      headers: { 'content-type': f.type || 'video/mp4', 'x-file-name': encodeURIComponent(f.name || 'shared.mp4') },
    }));
  }
  const meta = { title: form.get('title') || '', text: form.get('text') || '', url: form.get('url') || '', count: i };
  await cache.put(new URL('__share/meta', base).href, new Response(JSON.stringify(meta), { headers: { 'content-type': 'application/json' } }));
  return Response.redirect(new URL('./?share=1', base).href, 303);
}
