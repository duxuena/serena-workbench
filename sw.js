/* ============================================================
   Serena 的工作台 — Service Worker
   静态资源缓存，保证弱网/离线也能快速打开；
   跨域请求（Supabase 云同步）一律不拦截，始终走网络。
   ============================================================ */
const CACHE = "wb-shell-20261229s16";
const CORE = [
  "./index.html",
  "./app.js?v=20261229s16",
  "./styles.css?v=20261229s16",
  "./manifest.json?v=20261229s16",
  "./app-icon-192.png?v=20261229s16",
  "./app-icon-180.png?v=20261229s16",
  "./app-icon-512.png?v=20261229s16",
  "./icon.svg"
];

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // 单个资源失败不影响安装；整体最多等待 6 秒，避免弱网下 SW 一直不激活
    await Promise.race([
      Promise.all(CORE.map(u => cache.add(u).catch(() => {}))),
      new Promise(r => setTimeout(r, 6000))
    ]);
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.indexOf("wb-shell-") === 0 && k !== CACHE)
      .map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

// 导航：网络优先（2.5 秒超时回退缓存），后台成功时顺手更新缓存
async function navStrategy(req) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match("./index.html");
  const netPromise = fetch(req).then(res => {
    if (res && res.ok) cache.put("./index.html", res.clone());
    return res;
  }).catch(() => null);
  try {
    const net = await Promise.race([
      netPromise,
      new Promise((_, rej) => setTimeout(() => rej(new Error("slow network")), 2500))
    ]);
    if (net) return net;
  } catch (err) { /* 网络慢，改用缓存 */ }
  if (cached) return cached;
  const late = await netPromise;
  if (late) return late;
  return new Response(
    "<!doctype html><meta charset='utf-8'><title>Serena的工作台</title>" +
    "<p style='font:16px -apple-system,sans-serif;padding:28px;color:#555'>页面暂时无法加载，请检查网络后刷新重试。</p>",
    { headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}

// 带版本号 / 静态扩展名的资源：缓存优先 + 后台更新
async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(req);
  const updating = fetch(req).then(res => {
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  }).catch(() => null);
  if (cached) return cached;
  const net = await updating;
  return net || new Response("", { status: 503 });
}

// 新闻数据：网络优先，失败回退缓存
async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    return (await cache.match(req)) || new Response("", { status: 503 });
  }
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;   // 云同步 / 跨域不拦截

  if (req.mode === "navigate" || url.pathname.endsWith("/") || url.pathname.endsWith("/index.html")) {
    e.respondWith(navStrategy(req));
  } else if (url.pathname.endsWith("/news-feed.json")) {
    e.respondWith(networkFirst(req));
  } else if (url.searchParams.has("v") || /\.(png|svg|css|js|json)$/.test(url.pathname)) {
    e.respondWith(cacheFirst(req));
  }
});
