/* ============================================================
   Serena 的工作台 — Service Worker
   静态资源缓存，保证弱网/离线也能快速打开；
   跨域请求（云同步）一律不拦截，始终走网络。
   v33: 导航改为「版本校验 + 网络优先」，避免旧缓存锁死导致 PWA 停在旧版。
   ============================================================ */
const VERSION = "20270102s33";
const CACHE = "wb-shell-" + VERSION;
const CORE = [
  "./index.html",
  "./app.js?v=" + VERSION,
  "./styles.css?v=" + VERSION,
  "./manifest.json?v=" + VERSION,
  "./app-icon-192.png?v=" + VERSION,
  "./app-icon-180.png?v=" + VERSION,
  "./app-icon-512.png?v=" + VERSION,
  "./icon.svg"
];

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // 单个资源失败不影响安装；整体最多等待 8 秒，避免弱网下 SW 一直不激活
    await Promise.race([
      Promise.all(CORE.map(u => cache.add(u).catch(() => {}))),
      new Promise(r => setTimeout(r, 8000))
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
    // 主动通知所有已打开的页面：有新版本，请自动刷新
    const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of clients) {
      try { c.postMessage({ type: "WB_NEW_VERSION", version: VERSION }); } catch (err) {}
    }
  })());
});

// 缓存中的 index.html 是否为当前版本（通过 app.js?v= 指纹判断）
async function cachedIndexIsFresh(cache) {
  try {
    const c = await cache.match("./index.html");
    if (!c) return false;
    const txt = await c.text();
    return txt.indexOf("app.js?v=" + VERSION) >= 0;
  } catch (err) { return false; }
}

// 导航：网络优先（缓存已是新版则 3 秒超时回退，旧缓存则最长等 12 秒且绝不回退旧版）
async function navStrategy(req) {
  const cache = await caches.open(CACHE);
  const fresh = await cachedIndexIsFresh(cache);
  const cached = fresh ? await cache.match("./index.html") : null;
  // 绕过 HTTP 缓存，确保拿到最新的线上 index.html
  const netPromise = fetch(req, { cache: "no-cache" }).then(res => {
    if (res && res.ok) cache.put("./index.html", res.clone());
    return res;
  }).catch(() => null);
  try {
    const net = await Promise.race([
      netPromise,
      new Promise((_, rej) => setTimeout(() => rej(new Error("slow network")), fresh ? 3000 : 12000))
    ]);
    if (net) return net;
  } catch (err) { /* 网络慢 */ }
  // 仅当缓存确实是当前版本时才回退；旧缓存绝不返回，避免锁死旧版
  if (cached) return cached;
  const late = await netPromise;
  if (late) return late;
  return new Response(
    "<!doctype html><meta charset='utf-8'><title>Serena的工作台</title>" +
    "<p style='font:16px -apple-system,sans-serif;padding:28px;color:#555'>正在获取最新版本，请检查网络后重新打开本应用。</p>",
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

// 收到页面「立即检查更新」消息时主动拉取最新 sw.js
self.addEventListener("message", (e) => {
  if (e && e.data && e.data.type === "WB_CHECK_UPDATE") {
    self.registration.update().catch(() => {});
  }
});
