// Service worker: gắn token đăng nhập vào yêu cầu ảnh/video để trình duyệt
// phát được trực tiếp từ Drive (hỗ trợ tua video mà không cần tải hết file).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin === location.origin && url.pathname.includes("/drive-media/")) {
    e.respondWith(media(e, url));
  }
});

async function getToken(clientId) {
  const client = (clientId && (await self.clients.get(clientId))) ||
    (await self.clients.matchAll({ type: "window" }))[0];
  if (!client) return null;
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    const timer = setTimeout(() => resolve(null), 3000);
    ch.port1.onmessage = (m) => { clearTimeout(timer); resolve(m.data); };
    client.postMessage("need-token", [ch.port2]);
  });
}

async function media(e, url) {
  const token = await getToken(e.clientId);
  if (!token) return new Response("Chưa đăng nhập", { status: 401 });
  const id = url.pathname.split("/drive-media/")[1];
  const size = Number(url.searchParams.get("size"));
  const range = e.request.headers.get("Range");
  const headers = { Authorization: "Bearer " + token };
  let start = 0, end = size - 1;
  const m = range && /bytes=(\d*)-(\d*)/.exec(range);
  if (m && size) {
    if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(Number(m[2]), size - 1); }
    else start = Math.max(size - Number(m[2]), 0);
    headers.Range = `bytes=${start}-${end}`;
  }
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`,
    { headers, signal: e.request.signal });
  if (!res.ok) return new Response("Lỗi Drive", { status: res.status });
  const out = new Headers({
    "Content-Type": url.searchParams.get("type") || "application/octet-stream",
    "Accept-Ranges": "bytes",
  });
  if (size) out.set("Content-Length", res.status === 206 ? end - start + 1 : size);
  if (res.status === 206) out.set("Content-Range", `bytes ${start}-${end}/${size}`);
  const name = url.searchParams.get("download");
  if (name) out.set("Content-Disposition", "attachment; filename*=UTF-8''" + encodeURIComponent(name));
  return new Response(res.body, { status: res.status, headers: out });
}
