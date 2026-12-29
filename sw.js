// 仅用于满足 PWA 可安装条件；不缓存数据，保证云同步与每日新闻始终最新
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {
  // 全部请求走网络，不做拦截缓存
});
