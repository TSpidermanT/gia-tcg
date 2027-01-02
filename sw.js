// Service worker: chạy offline, nhận nội dung "Chia sẻ" từ Facebook và app khác.
const SHELL = 'shell-v4';
const DATA = 'data-v1';
const INBOX = 'share-inbox';
const SHELL_FILES = ['./', './index.html', './style.css', './app.js', './manifest.webmanifest', './icons/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((k) => ![SHELL, DATA, INBOX].includes(k)).map((k) => caches.delete(k))
  )).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method === 'POST' && url.pathname.endsWith('/share-target')) {
    e.respondWith(handleShare(e.request));
    return;
  }
  if (e.request.method !== 'GET') return;
  if (url.origin === location.origin && url.pathname.includes('/data/')) {
    // dữ liệu giá: ưu tiên bản mới nhất, mất mạng thì dùng bản đã lưu
    e.respondWith(fetch(e.request).then((r) => {
      const copy = r.clone();
      caches.open(DATA).then((c) => c.put(e.request, copy));
      return r;
    }).catch(() => caches.match(e.request)));
    return;
  }
  if (url.origin === location.origin) {
    e.respondWith(fetch(e.request).then((r) => {
      const copy = r.clone();
      caches.open(SHELL).then((c) => c.put(e.request, copy));
      return r;
    }).catch(() => caches.match(e.request).then((m) => m || caches.match('./index.html'))));
  }
});

async function handleShare(request) {
  try {
    const form = await request.formData();
    const cache = await caches.open(INBOX);
    const meta = {
      title: form.get('title') || '',
      text: form.get('text') || '',
      url: form.get('url') || '',
      at: Date.now(),
      hasImage: false,
    };
    const file = form.get('image');
    if (file && typeof file !== 'string' && file.size) {
      await cache.put('./inbox-image', new Response(file, { headers: { 'Content-Type': file.type || 'image/jpeg' } }));
      meta.hasImage = true;
    } else {
      await cache.delete('./inbox-image');
    }
    await cache.put('./inbox-meta', new Response(JSON.stringify(meta), { headers: { 'Content-Type': 'application/json' } }));
  } catch (err) {
    // bỏ qua, app sẽ mở màn nhập tay
  }
  return Response.redirect('./#/share?shared=1', 303);
}
