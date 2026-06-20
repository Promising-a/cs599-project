/**
 * AIaudio PWA Service Worker
 * 缓存静态资源，支持离线访问
 */

const CACHE_NAME = "aiaudio-v2";
const PRELOAD_URLS = [
  "/",
  "/index.html",
  "/css/app.css",
  "/js/app.js",
  "/js/player.js",
  "/js/chat.js",
  "/js/profile.js",
  "/js/settings.js",
  "/js/websocket.js",
  "/manifest.json",
];

// 安装：预缓存核心资源
self.addEventListener("install", (event) => {
  console.log("[sw] 安装中...");
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      console.log("[sw] 预缓存资源");
      return cache.addAll(PRELOAD_URLS);
    })
  );
  // 立即激活
  self.skipWaiting();
});

// 激活：清理旧缓存
self.addEventListener("activate", (event) => {
  console.log("[sw] 激活");
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

// 请求拦截：缓存优先，网络回退
self.addEventListener("fetch", (event) => {
  const { request } = event;

  // 跳过 API 请求和 WebSocket
  if (
    request.url.includes("/api/") ||
    request.url.includes("/stream") ||
    request.method !== "GET"
  ) {
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) {
        // 后台更新缓存
        fetch(request)
          .then((response) => {
            if (response.ok) {
              caches.open(CACHE_NAME).then((cache) =>
                cache.put(request, response)
              );
            }
          })
          .catch(() => {});
        return cached;
      }

      // 网络请求
      return fetch(request)
        .then((response) => {
          if (response.ok) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) =>
              cache.put(request, clone)
            );
          }
          return response;
        })
        .catch(() => {
          // 离线时返回缓存首页
          if (request.destination === "document") {
            return caches.match("/index.html");
          }
          return new Response("离线状态", { status: 503 });
        });
    })
  );
});
