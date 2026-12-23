// GitHub Pages 不能设响应头，这里补上，浏览器才允许多线程（没有显卡加速时快好几倍）。
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const r = e.request;
  if (new URL(r.url).origin !== location.origin || (r.cache === "only-if-cached" && r.mode !== "same-origin")) return;
  e.respondWith(fetch(r).then((res) => {
    if (!res.status) return res;
    const h = new Headers(res.headers);
    h.set("Cross-Origin-Opener-Policy", "same-origin");
    h.set("Cross-Origin-Embedder-Policy", "credentialless");
    return new Response([204, 304].includes(res.status) ? null : res.body, { status: res.status, statusText: res.statusText, headers: h });
  }));
});
