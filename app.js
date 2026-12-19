/*
 * Kho ảnh & video — web tĩnh lưu ảnh/video trên Google Drive (không cần máy chủ).
 *
 * Bản đồ file này (tìm theo tiêu đề "// ----------"):
 *   Đăng nhập ............ Google Identity Services, nhớ email, tự gia hạn token
 *   Hộp thoại, thông báo . modal(), confirmBox(), toast()
 *   Album ................ tạo / đổi tên / xoá album (thư mục con trên Drive)
 *   Cây thư mục, thanh bên  refreshTree(), renderSidebar(), pickAlbum(), moveFiles()
 *   Dung lượng ........... quota()
 *   Danh sách ............ load(), tile(), tìm kiếm, sắp xếp, lọc
 *   Chọn nhiều ........... xoá / chuyển / tải hàng loạt
 *   Xem ảnh / video ...... khung xem, trình chiếu, vuốt, đổi tên, xoá
 *   Tải lên .............. chia phần 8MB, thử lại khi mất mạng, kéo thả
 *   Gắn sự kiện .......... nối nút bấm với hàm ở trên
 *
 * Cấu hình (Client ID, tên thư mục, dung lượng tối đa) nằm ở config.js.
 * Phát video/ảnh gốc từ Drive đi qua sw.js (service worker gắn token).
 */
const C = window.CONFIG;
const API = "https://www.googleapis.com/drive/v3/files";
// Quyền "drive": cần để đổi tên/xoá/chuyển cả file bạn tự kéo vào thư mục.
const SCOPE = "https://www.googleapis.com/auth/drive";
const CHUNK = 8 * 1024 * 1024;
const FOLDER = "application/vnd.google-apps.folder";
const ROOT_NAME = "Kho ảnh";
const $ = (id) => document.getElementById(id);

let token = null, rootId = null, path = [], nextPage = null, filter = "all", items = [];
let tokenClient, listRun = 0, treeRun = 0, tree = { folders: [], size: 0, count: 0 };
let selecting = false; const selected = new Set();
let viewList = [], cur = -1, sliding = false, slideTimer;

const status = (t, empty = false) => {
  // Khi chưa đăng nhập, thông báo hiện ngay trên thẻ đăng nhập.
  const el = $("app").hidden ? $("loginstatus") : $("status");
  el.textContent = t;
  el.classList.toggle("empty", empty && el === $("status"));
};
const curDir = () => path[path.length - 1].id;
const isFolder = (f) => f.mimeType === FOLDER;
const isVideo = (f) => f.mimeType.startsWith("video/");
const fmt = (b) =>
  b >= 1e9 ? (b / 1e9).toFixed(2) + " GB" :
  b >= 1e6 ? (b / 1e6).toFixed(b < 1e7 ? 1 : 0) + " MB" :
  b >= 1e3 ? Math.round(b / 1e3) + " KB" : b + " B";
const q$ = (s) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

// ---------- Đăng nhập ----------
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};
let hint = store.get("hint"), refreshTimer;

function saved() {
  const s = store.get("auth3");
  return s && s.expires > Date.now() ? s : null;
}

navigator.serviceWorker.addEventListener("message", (e) => {
  if (e.data === "need-token") e.ports[0].postMessage(token);
});

function loginLabel() {
  $("signin").textContent = hint ? "Tiếp tục với " + hint : "Đăng nhập Google";
  $("who").textContent = hint || "";
}

async function init() {
  loginLabel();
  if (saved()) $("login").hidden = true; // đã có phiên: khỏi chớp màn hình đăng nhập
  if (matchMedia("(pointer:coarse)").matches) $("camBtn").hidden = false;
  await navigator.serviceWorker.register("sw.js");
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) {
    await new Promise((r) => navigator.serviceWorker.addEventListener("controllerchange", r, { once: true }));
  }
  const s = saved();
  if (s) { token = s.token; schedule(s.expires); start(); }
  else if (hint) {
    for (let i = 0; i < 30 && !window.google; i++) await new Promise((r) => setTimeout(r, 100));
    requestToken(true);
  }
}

function schedule(expires) {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => requestToken(true), Math.max(expires - Date.now() - 3 * 60 * 1000, 5000));
}

function requestToken(silent) {
  if (C.CLIENT_ID.startsWith("DAN_")) return status("Chưa điền CLIENT_ID trong file config.js (xem README.md).");
  if (!window.google) return status("Thư viện đăng nhập Google chưa tải xong, hãy thử lại.");
  tokenClient ||= google.accounts.oauth2.initTokenClient({
    client_id: C.CLIENT_ID,
    scope: SCOPE,
    callback: (r) => {
      if (r.error) return tokenClient.silent ? 0 : status("Đăng nhập thất bại: " + r.error);
      if (!google.accounts.oauth2.hasGrantedAllScopes(r, ...SCOPE.split(" "))) {
        return status("Bạn cần tích chọn quyền Google Drive khi đăng nhập.");
      }
      const first = !rootId;
      token = r.access_token;
      const expires = Date.now() + (r.expires_in - 60) * 1000;
      store.set("auth3", { token, expires });
      schedule(expires);
      if (first) start();
    },
    error_callback: () => { if (!rootId) status(hint ? "Bấm nút để tiếp tục đăng nhập." : ""); },
  });
  tokenClient.silent = silent;
  tokenClient.requestAccessToken({ prompt: hint ? "" : undefined, login_hint: hint || undefined });
}

async function rememberAccount() {
  try {
    const u = (await (await api("https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)")).json()).user;
    if (u?.emailAddress) { hint = u.emailAddress; store.set("hint", hint); loginLabel(); }
  } catch {}
}

function signOut(message = "", forget = false) {
  token = null; rootId = null; path = []; items = []; nextPage = null; listRun++; treeRun++;
  clearTimeout(refreshTimer);
  stopSlide(); setSelecting(false);
  if ($("viewer").open) $("viewer").close();
  store.del("auth3");
  if (forget) { hint = null; store.del("hint"); }
  loginLabel();
  $("grid").replaceChildren();
  $("app").hidden = true;
  $("more").hidden = $("quota").hidden = true;
  closeNav();
  $("login").hidden = false;
  status(message);
}

async function api(url, options = {}) {
  const res = await fetch(url, { ...options, headers: { Authorization: "Bearer " + token, ...options.headers } });
  if (res.status === 401) {
    signOut("Phiên đăng nhập đã hết hạn, hãy đăng nhập lại.");
    throw new Error("Hết phiên đăng nhập");
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error?.message || "Lỗi " + res.status);
  }
  return res;
}
const json = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

// ---------- Hộp thoại và thông báo ----------
function modal({ title, message = "", input = false, value = "", ok = "OK", cancel = "Huỷ", danger = false }) {
  return new Promise((resolve) => {
    const d = $("modal"), inp = $("minput");
    $("mtitle").textContent = title;
    $("mmsg").textContent = message;
    $("mmsg").hidden = !message;
    inp.hidden = !input;
    inp.value = value;
    $("mok").textContent = ok;
    $("mok").className = danger ? "danger solid" : "primary";
    $("mcancel").textContent = cancel || "";
    $("mcancel").hidden = !cancel;
    let result = null;
    $("mform").onsubmit = (e) => {
      if (input && !inp.value.trim()) { e.preventDefault(); inp.focus(); return; }
      result = input ? inp.value.trim() : true;
    };
    $("mcancel").onclick = () => d.close();
    d.onclose = () => resolve(result);
    d.showModal();
    setTimeout(() => (input ? (inp.focus(), inp.select()) : (danger ? $("mcancel") : $("mok")).focus()), 30);
  });
}
const confirmBox = async (o) => !!(await modal(o));

function toast(msg, kind = "info", ms = 4200) {
  const box = $("toasts"), t = document.createElement("div");
  t.className = "toast " + kind;
  t.textContent = msg;
  box.append(t);
  try { if (box.matches(":popover-open")) box.hidePopover(); box.showPopover(); } catch {} // đưa lên lớp trên cùng, nổi trên cả hộp thoại
  setTimeout(() => {
    t.classList.add("out");
    setTimeout(() => { t.remove(); if (!box.children.length) try { box.hidePopover(); } catch {} }, 250);
  }, ms);
}
const fail = (what, e) => toast(`${what}. ${e.message}`, "error", 6000);

// ---------- Thư mục gốc, album ----------
async function findFolder() {
  const q = "appProperties has { key='khoMedia' and value='1' } and trashed=false";
  const found = await (await api(`${API}?q=${encodeURIComponent(q)}&orderBy=createdTime&fields=files(id)`)).json();
  if (found.files.length) return found.files[0].id;
  const res = await api(API + "?fields=id", json("POST", { name: C.FOLDER_NAME, mimeType: FOLDER, appProperties: { khoMedia: "1" } }));
  return (await res.json()).id;
}

async function start() {
  $("login").hidden = true;
  $("app").hidden = false;
  try {
    status("Đang mở thư mục…");
    rootId = await findFolder();
    path = [{ id: rootId, name: ROOT_NAME }];
    renderCrumbs();
    quota();
    refreshTree();
    if (!hint) rememberAccount();
    await load(true);
  } catch (err) { if (token) status("Lỗi: " + err.message); }
}

function renderCrumbs() {
  const box = $("crumbs");
  box.replaceChildren();
  path.forEach((p, i) => {
    if (i) { const s = document.createElement("span"); s.className = "sep"; s.textContent = "›"; box.append(s); }
    const b = document.createElement("button");
    b.textContent = (i === 0 ? "🏠 " : "") + p.name;
    b.onclick = () => { if (i < path.length - 1) { path.length = i + 1; changedDir(); } };
    box.append(b);
  });
  $("albumact").hidden = path.length < 2;
}

function changedDir() {
  setSelecting(false);
  $("search").value = "";
  renderCrumbs();
  renderSidebar();
  closeNav();
  load(true).catch((e) => status("Lỗi: " + e.message));
}

function enter(f) { path.push({ id: f.id, name: f.name }); changedDir(); }

async function newAlbum() {
  const name = await modal({ title: "Tạo album mới", input: true, ok: "Tạo album" });
  if (!name) return;
  try {
    await api(API + "?fields=id", json("POST", { name, mimeType: FOLDER, parents: [curDir()] }));
    toast(`Đã tạo album “${name}”`, "ok");
    refreshTree();
    load(true);
  } catch (e) { fail("Không thể tạo album", e); }
}

async function renameAlbum() {
  const p = path[path.length - 1];
  const name = await modal({ title: "Đổi tên album", input: true, value: p.name, ok: "Lưu" });
  if (!name || name === p.name) return;
  try {
    await api(`${API}/${p.id}?fields=id`, json("PATCH", { name }));
    p.name = name;
    renderCrumbs();
    refreshTree();
    toast("Đã đổi tên album", "ok");
  } catch (e) { fail("Không thể đổi tên album", e); }
}

async function deleteAlbum() {
  const p = path[path.length - 1];
  try {
    const q = encodeURIComponent(`'${p.id}' in parents and trashed=false`);
    const kids = await (await api(`${API}?q=${q}&pageSize=1&fields=files(id)`)).json();
    if (kids.files.length) {
      return modal({ title: "Chưa thể xoá album", message: "Album vẫn còn ảnh, video hoặc album con. Hãy chuyển hoặc xoá chúng trước.", ok: "Đã hiểu", cancel: null });
    }
    if (!(await confirmBox({ title: "Xoá album?", message: `Album “${p.name}” đang trống và sẽ bị xoá.`, ok: "Xoá album", danger: true }))) return;
    await api(`${API}/${p.id}`, { method: "DELETE" });
    path.pop();
    refreshTree();
    changedDir();
    toast("Đã xoá album", "ok");
  } catch (e) { fail("Không thể xoá album", e); }
}

// ---------- Cây thư mục, thanh bên, chọn album ----------
// Duyệt toàn bộ cây thư mục: để tính dung lượng riêng của kho và liệt kê album.
async function refreshTree() {
  const run = ++treeRun;
  try {
    const folders = [{ id: rootId, name: ROOT_NAME, parent: null, n: 0 }];
    let size = 0, count = 0, nImg = 0, nVid = 0;
    for (let i = 0; i < folders.length; i++) {
      let pt = null;
      do {
        const p = new URLSearchParams({
          q: `'${folders[i].id}' in parents and trashed=false`, pageSize: "1000",
          fields: "nextPageToken,files(id,name,mimeType,size)",
        });
        if (pt) p.set("pageToken", pt);
        const d = await (await api(`${API}?${p}`)).json();
        for (const f of d.files) {
          if (isFolder(f)) { folders.push({ id: f.id, name: f.name, parent: folders[i].id, n: 0 }); folders[i].n++; }
          else if (/^(image|video)\//.test(f.mimeType)) {
            size += Number(f.size || 0); count++; folders[i].n++;
            f.mimeType.startsWith("image/") ? nImg++ : nVid++;
          }
        }
        pt = d.nextPageToken;
      } while (pt);
      if (run !== treeRun) return;
    }
    tree = { folders, size, count, nImg, nVid };
    $("qfolder").textContent = `Kho ảnh này: ${count} file · ${fmt(size)}`;
    $("cAll").textContent = count; $("cImg").textContent = nImg; $("cVid").textContent = nVid;
    renderSidebar();
    document.querySelectorAll(".tile.folder small").forEach((s) => { s.textContent = folderCount(s.parentNode.dataset.id); });
  } catch {}
}

const folderCount = (id) => { const n = tree.folders.find((x) => x.id === id)?.n; return n == null ? "" : `${n} mục`; };

function renderSidebar() {
  const box = $("albums");
  box.replaceChildren();
  const depth = (f) => { let d = 0; for (let p = f; p.parent; p = tree.folders.find((x) => x.id === p.parent)) d++; return d; };
  // Sắp theo cây: cha trước, con ngay sau cha.
  const order = [];
  const walk = (pid) => tree.folders.filter((f) => f.parent === pid).sort((x, y) => x.name.localeCompare(y.name, "vi")).forEach((f) => { order.push(f); walk(f.id); });
  const roots = tree.folders.length ? [tree.folders[0]] : [];
  roots.forEach((r) => { order.push(r); walk(r.id); });
  for (const f of order) {
    const b = document.createElement("button");
    const nm = document.createElement("span"), n = document.createElement("b");
    nm.textContent = (f.id === rootId ? "🏠 " : "📁 ") + f.name;
    n.textContent = f.n || "";
    b.style.paddingLeft = 12 + depth(f) * 14 + "px";
    b.classList.toggle("on", f.id === curDir());
    b.onclick = () => goAlbum(f.id);
    b.append(nm, n);
    box.append(b);
  }
}

function goAlbum(id) {
  const chain = [];
  for (let f = tree.folders.find((x) => x.id === id); f; f = tree.folders.find((x) => x.id === f.parent)) chain.unshift({ id: f.id, name: f.name });
  if (!chain.length || id === curDir()) return closeNav();
  path = chain;
  changedDir();
}

function openNav() { document.body.classList.add("nav-open"); }
function closeNav() { document.body.classList.remove("nav-open"); }

function albumPath(id) {
  const names = [];
  for (let f = tree.folders.find((x) => x.id === id); f; f = tree.folders.find((x) => x.id === f.parent)) names.unshift(f.name);
  return names.join(" › ");
}

function pickAlbum() {
  return new Promise((resolve) => {
    const list = $("plist");
    list.replaceChildren();
    if (!tree.folders.length) list.textContent = "Đang tải danh sách album, hãy thử lại sau giây lát…";
    for (const fo of tree.folders) {
      const b = document.createElement("button");
      b.textContent = (fo.id === rootId ? "🏠 " : "📁 ") + albumPath(fo.id);
      b.disabled = fo.id === curDir();
      b.onclick = () => { $("picker").close(); resolve(fo.id); };
      list.append(b);
    }
    $("picker").onclose = () => resolve(null);
    $("picker").showModal();
  });
}

async function moveFiles(files, dest) {
  const done = [];
  for (let i = 0; i < files.length; i++) {
    status(`Đang chuyển ${i + 1}/${files.length}…`);
    try {
      await api(`${API}/${files[i].id}?addParents=${dest}&removeParents=${curDir()}&fields=id`, { method: "PATCH" });
      done.push(files[i]);
    } catch (e) { if (!token) return done; }
  }
  status("");
  if (done.length) toast(`Đã chuyển ${done.length} file vào “${albumPath(dest)}”`, "ok");
  if (done.length < files.length) toast(`Không chuyển được ${files.length - done.length} file`, "error", 6000);
  return done;
}

function dropItems(files) {
  const ids = new Set(files.map((f) => f.id));
  items = items.filter((f) => !ids.has(f.id));
  viewList = viewList.filter((f) => !ids.has(f.id));
  ids.forEach((id) => selected.delete(id));
  refreshTiles();
  quota(); refreshTree();
}

// ---------- Dung lượng ----------
async function quota() {
  try {
    const q = (await (await api("https://www.googleapis.com/drive/v3/about?fields=storageQuota")).json()).storageQuota;
    const used = Number(q.usage);
    if (!q.limit) { $("qtext").textContent = `Đã dùng ${fmt(used)} (dung lượng không giới hạn)`; $("qfill").style.width = "0"; }
    else {
      const lim = Number(q.limit), left = Math.max(lim - used, 0), pct = Math.min(used / lim * 100, 100);
      $("qtext").textContent = `Còn trống ${fmt(left)} (${left / 1e6 | 0} MB)\nĐã dùng ${fmt(used)} / ${fmt(lim)}`;
      $("qfill").style.width = pct + "%";
      $("qfill").classList.toggle("warn", pct > 90);
    }
    $("quota").hidden = false;
  } catch {}
}

// ---------- Danh sách ----------
async function load(reset) {
  if (!rootId) return;
  const run = ++listRun;
  status("");
  if (reset) {
    $("grid").replaceChildren(...Array.from({ length: 12 }, () => Object.assign(document.createElement("div"), { className: "tile skel" })));
    $("more").hidden = true;
  }
  const kinds = filter === "all" ? ["image/", "video/"] : [filter + "/"];
  const cond = kinds.map((k) => `mimeType contains '${k}'`);
  cond.push(`mimeType='${FOLDER}'`);
  let q = `'${curDir()}' in parents and trashed=false and (${cond.join(" or ")})`;
  const term = $("search").value.trim();
  if (term) q += ` and name contains '${q$(term)}'`;
  const params = new URLSearchParams({
    q, orderBy: "folder," + $("sort").value, pageSize: "60",
    fields: "nextPageToken,files(id,name,mimeType,size,thumbnailLink,createdTime)",
  });
  if (!reset && nextPage) params.set("pageToken", nextPage);
  const data = await (await api(`${API}?${params}`)).json();
  if (run !== listRun) return;
  if (reset) { items = []; $("grid").replaceChildren(); }
  nextPage = data.nextPageToken || null;
  items.push(...data.files);
  data.files.forEach((f) => $("grid").append(tile(f)));
  $("more").hidden = !nextPage;
  emptyMsg();
}

function emptyMsg() {
  const none = $("search").value.trim() ? "Không tìm thấy kết quả nào." : "Chưa có gì ở đây. Kéo ảnh/video vào trang hoặc bấm dấu ＋ để thêm.";
  status(items.length ? "" : none, !items.length);
}

function refreshTiles() {
  $("grid").replaceChildren(...items.map(tile));
  emptyMsg();
  updateSel();
}

function mediaUrl(f, download) {
  const p = new URLSearchParams({ size: f.size || 0, type: f.mimeType });
  if (download) p.set("download", f.name);
  return `drive-media/${f.id}?${p}`;
}

function tile(f) {
  const el = document.createElement("button");
  el.className = "tile" + (isFolder(f) ? " folder" : "") + (selected.has(f.id) ? " sel" : "");
  el.dataset.id = f.id;
  el.title = f.name;
  if (isFolder(f)) {
    const i = document.createElement("span"), n = document.createElement("span");
    i.className = "ico"; i.textContent = "📁";
    n.className = "nm"; n.textContent = f.name;
    const c = document.createElement("small");
    c.textContent = folderCount(f.id);
    el.append(i, n, c);
    el.onclick = () => enter(f);
    return el;
  }
  const video = isVideo(f);
  const placeholder = () => {
    const s = document.createElement("span");
    s.className = "ph";
    s.textContent = f.name;
    return s;
  };
  const img = document.createElement("img");
  img.alt = f.name;
  img.loading = "lazy";
  img.referrerPolicy = "no-referrer";
  img.onload = () => img.classList.add("ld");
  let triedOriginal = false;
  img.onerror = () => {
    if (!video && !triedOriginal) { triedOriginal = true; img.src = mediaUrl(f); }
    else img.replaceWith(placeholder());
  };
  if (f.thumbnailLink) img.src = f.thumbnailLink.replace(/=s\d+$/, "=s400");
  else if (!video) img.src = mediaUrl(f);
  el.append(img.src ? img : placeholder());
  if (video) {
    const badge = document.createElement("span");
    badge.className = "play";
    badge.textContent = "▶ Video";
    el.append(badge);
  }
  const cap = document.createElement("span");
  cap.className = "cap";
  const cn = document.createElement("span"), cs = document.createElement("em");
  cn.textContent = f.name;
  cs.textContent = f.size ? fmt(Number(f.size)) : "";
  cap.append(cn, cs);
  el.append(cap);
  const chk = document.createElement("span");
  chk.className = "check";
  chk.textContent = "✓";
  el.append(chk);
  el.onclick = () => (selecting ? toggleSel(f.id) : view(f));
  return el;
}

// ---------- Chọn nhiều ----------
function setSelecting(on) {
  selecting = on;
  selected.clear();
  document.body.classList.toggle("selecting", on);
  $("selbar").hidden = !on;
  $("selmode").textContent = on ? "Thoát chọn" : "Chọn";
  document.querySelectorAll(".tile.sel").forEach((t) => t.classList.remove("sel"));
  updateSel();
}

function toggleSel(id) {
  selected.has(id) ? selected.delete(id) : selected.add(id);
  document.querySelector(`.tile[data-id="${id}"]`)?.classList.toggle("sel", selected.has(id));
  updateSel();
}

function updateSel() {
  const n = selected.size;
  $("selcount").textContent = `Đã chọn ${n}`;
  for (const id of ["seldl", "selmove", "seldel"]) $(id).disabled = !n;
}

const chosen = () => items.filter((f) => selected.has(f.id));

async function bulkDelete() {
  const fs = chosen();
  const ok = await confirmBox({
    title: `Xoá vĩnh viễn ${fs.length} file?`,
    message: "Các file sẽ bị xoá hẳn khỏi Google Drive và không thể khôi phục. Dung lượng trống sẽ tăng lại.",
    ok: "Xoá", danger: true,
  });
  if (!ok) return;
  const done = [];
  for (let i = 0; i < fs.length; i++) {
    status(`Đang xoá ${i + 1}/${fs.length}…`);
    try { await api(`${API}/${fs[i].id}`, { method: "DELETE" }); done.push(fs[i]); } catch { if (!token) return; }
  }
  if (done.length) toast(`Đã xoá ${done.length} file`, "ok");
  if (done.length < fs.length) toast(`Không xoá được ${fs.length - done.length} file`, "error", 6000);
  dropItems(done);
}

async function bulkMove() {
  const fs = chosen();
  const dest = await pickAlbum();
  if (!dest) return;
  const done = await moveFiles(fs, dest);
  dropItems(done);
}

function bulkDownload() {
  chosen().forEach((f, i) => setTimeout(() => {
    const a = document.createElement("a");
    a.href = mediaUrl(f, true);
    a.click();
  }, i * 600));
}

// ---------- Xem ảnh / video ----------
function view(f) {
  viewList = items.filter((x) => !isFolder(x));
  show(viewList.indexOf(f));
  if (!$("viewer").open) $("viewer").showModal();
}

function show(i) {
  if (i < 0 || i >= viewList.length) return;
  cur = i;
  const f = viewList[i];
  const video = isVideo(f);
  const m = document.createElement(video ? "video" : "img");
  if (video) {
    m.controls = true; m.autoplay = true; m.playsInline = true;
    m.onended = () => { if (sliding) go(1, true); };
  } else {
    m.alt = f.name;
    m.title = "Bấm để phóng to / thu nhỏ";
    m.onclick = () => m.classList.toggle("full");
  }
  m.onerror = () => {
    const p = document.createElement("p");
    p.className = "center";
    p.textContent = "Trình duyệt không hiển thị được định dạng này. Hãy bấm “Tải về”.";
    $("vbody").replaceChildren(p);
  };
  m.src = mediaUrl(f);
  $("vname").textContent = f.name;
  $("vinfo").textContent = `${i + 1}/${viewList.length} · ${fmt(Number(f.size || 0))}` + (f.createdTime ? " · " + new Date(f.createdTime).toLocaleString("vi-VN") : "");
  $("download").href = mediaUrl(f, true);
  $("vbody").replaceChildren(m);
  $("prev").disabled = i === 0;
  $("next").disabled = i === viewList.length - 1;
  armSlide();
}

function go(d, loop) {
  let i = cur + d;
  if (loop) i = (i + viewList.length) % viewList.length;
  if (i < 0 || i >= viewList.length) return;
  show(i);
}

function armSlide() {
  clearTimeout(slideTimer);
  if (!sliding || !viewList[cur]) return;
  if (viewList.length < 2) return stopSlide();
  if (!isVideo(viewList[cur])) slideTimer = setTimeout(() => go(1, true), 4000);
}
function startSlide() { sliding = true; $("slide").textContent = "⏸ Dừng"; armSlide(); }
function stopSlide() { sliding = false; clearTimeout(slideTimer); $("slide").textContent = "▶ Trình chiếu"; }

async function renameCur() {
  const f = viewList[cur];
  const name = await modal({ title: "Đổi tên", input: true, value: f.name, ok: "Lưu" });
  if (!name || name === f.name) return;
  try {
    await api(`${API}/${f.id}?fields=id`, json("PATCH", { name }));
    f.name = name;
    $("vname").textContent = name;
    refreshTiles();
    toast("Đã đổi tên", "ok");
  } catch (e) { fail("Không thể đổi tên", e); }
}

async function deleteCur() {
  const f = viewList[cur];
  const ok = await confirmBox({
    title: "Xoá vĩnh viễn?",
    message: `“${f.name}” sẽ bị xoá hẳn khỏi Google Drive và không thể khôi phục. Dung lượng trống sẽ tăng lại.`,
    ok: "Xoá", danger: true,
  });
  if (!ok) return;
  try {
    await api(`${API}/${f.id}`, { method: "DELETE" });
    afterRemoved(f);
    toast("Đã xoá 1 file", "ok");
  } catch (e) { fail("Không thể xoá", e); }
}

async function moveCur() {
  const f = viewList[cur];
  const dest = await pickAlbum();
  if (!dest) return;
  if ((await moveFiles([f], dest)).length) afterRemoved(f);
  else emptyMsg();
}

function afterRemoved(f) {
  const at = Math.min(cur, viewList.length - 2);
  dropItems([f]);
  if (!viewList.length) $("viewer").close();
  else show(at);
}

// ---------- Tải lên ----------
const EXT = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", heic: "image/heic", heif: "image/heif",
  mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", mkv: "video/x-matroska", avi: "video/x-msvideo", "3gp": "video/3gpp" };
const mimeOf = (file) => file.type || EXT[file.name.split(".").pop().toLowerCase()] || "";

function putChunk(url, blob, start, total, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("PUT", url);
    x.setRequestHeader("Content-Range", `bytes ${start}-${start + blob.size - 1}/${total}`);
    x.upload.onprogress = (e) => onProgress(start + e.loaded);
    x.onload = () => resolve(x);
    x.onerror = () => reject(new Error("Mất kết nối"));
    x.send(blob);
  });
}

async function uploadFile(file, parent) {
  const li = document.createElement("li");
  const label = document.createElement("div");
  const bar = document.createElement("progress");
  bar.max = file.size;
  bar.value = 0;
  label.textContent = file.name;
  li.append(label, bar);
  $("uploads").append(li);
  const fail = (why) => { label.textContent = `${file.name}: ${why}`; bar.remove(); li.onclick = () => li.remove(); };

  const type = mimeOf(file);
  if (!/^(image|video)\//.test(type)) return fail("không phải ảnh hoặc video");
  if (!file.size) return fail("file rỗng");
  if (file.size > C.MAX_MB * 1024 * 1024) return fail(`lớn hơn ${C.MAX_MB}MB`);

  try {
    const init = await api("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": type },
      body: JSON.stringify({ name: file.name, parents: [parent] }),
    });
    const session = init.headers.get("Location");
    let offset = 0, errors = 0;
    while (true) {
      try {
        const x = await putChunk(session, file.slice(offset, offset + CHUNK), offset, file.size, (n) => { bar.value = n; });
        if (x.status === 200 || x.status === 201) break;
        if (x.status !== 308) throw new Error("Lỗi " + x.status);
        const got = /-(\d+)$/.exec(x.getAllResponseHeaders().match(/^range:\s*(.*)$/im)?.[1].trim() || "");
        offset = got ? Number(got[1]) + 1 : Math.min(offset + CHUNK, file.size);
        errors = 0;
      } catch (err) {
        if (++errors > 4) throw err;
        await new Promise((r) => setTimeout(r, 1000 * 2 ** errors));
      }
    }
    label.textContent = `${file.name}: đã lưu vào Drive ✓`;
    bar.remove();
    setTimeout(() => li.remove(), 4000);
    return true;
  } catch (err) { fail("tải lên thất bại (" + err.message + ")"); }
}

async function uploadMany(files) {
  if (!rootId) return;
  const parent = curDir();
  let ok = false;
  for (const f of files) ok = (await uploadFile(f, parent)) || ok;
  if (ok) {
    quota(); refreshTree();
    if (rootId && curDir() === parent) load(true).catch((err) => status("Lỗi: " + err.message));
  }
}

// ---------- Gắn sự kiện ----------
const report = (e) => token && toast("Có lỗi xảy ra. " + e.message, "error", 6000);
$("signin").onclick = () => requestToken(false);
$("logout").onclick = () => signOut("", true);
$("refresh").onclick = () => { load(true).catch(report); quota(); refreshTree(); };
$("more").onclick = async () => {
  $("more").disabled = true;
  try { await load(false); } catch (e) { report(e); }
  $("more").disabled = false;
};
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-f]");
  if (!b || !rootId) return;
  filter = b.dataset.f;
  document.querySelectorAll("[data-f]").forEach((c) => c.classList.toggle("on", c.dataset.f === filter));
  closeNav();
  load(true).catch(report);
});
$("menu").onclick = openNav;
$("scrim").onclick = closeNav;
$("sort").onchange = () => load(true).catch(report);
let searchTimer;
$("search").oninput = () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => load(true).catch(report), 350); };
$("newalbum").onclick = newAlbum;
$("renalbum").onclick = renameAlbum;
$("delalbum").onclick = deleteAlbum;

$("selmode").onclick = () => setSelecting(!selecting);
$("selcancel").onclick = () => setSelecting(false);
$("selall").onclick = () => {
  const all = items.filter((f) => !isFolder(f));
  const every = all.every((f) => selected.has(f.id));
  selected.clear();
  if (!every) all.forEach((f) => selected.add(f.id));
  document.querySelectorAll(".tile:not(.folder)").forEach((t) => t.classList.toggle("sel", selected.has(t.dataset.id)));
  updateSel();
};
$("seldel").onclick = bulkDelete;
$("selmove").onclick = bulkMove;
$("seldl").onclick = bulkDownload;
$("pcancel").onclick = () => $("picker").close();

for (const id of ["file", "cam"]) {
  $(id).onchange = (e) => {
    const files = [...e.target.files];
    e.target.value = "";
    if (!rootId) return status("Thư mục chưa sẵn sàng, hãy thử lại.");
    uploadMany(files);
  };
}

// Kéo thả file vào trang
let dragDepth = 0;
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
window.addEventListener("dragenter", (e) => { if (hasFiles(e) && rootId) { dragDepth++; $("drop").hidden = false; } });
window.addEventListener("dragleave", (e) => { if (hasFiles(e) && --dragDepth <= 0) { dragDepth = 0; $("drop").hidden = true; } });
window.addEventListener("dragover", (e) => { if (hasFiles(e)) e.preventDefault(); });
window.addEventListener("drop", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0; $("drop").hidden = true;
  if (rootId) uploadMany([...e.dataTransfer.files]);
});

$("close").onclick = () => $("viewer").close();
$("prev").onclick = () => go(-1);
$("next").onclick = () => go(1);
$("rename").onclick = renameCur;
$("delete").onclick = deleteCur;
$("vmove").onclick = moveCur;
$("slide").onclick = () => (sliding ? stopSlide() : startSlide());
$("fs").onclick = () => (document.fullscreenElement ? document.exitFullscreen() : $("viewer").requestFullscreen?.());
let tx = null;
$("vbody").addEventListener("touchstart", (e) => { tx = e.touches.length === 1 ? e.touches[0].clientX : null; }, { passive: true });
$("vbody").addEventListener("touchend", (e) => {
  if (tx == null) return;
  const dx = e.changedTouches[0].clientX - tx;
  tx = null;
  const img = $("vbody").querySelector("img.full");
  if (Math.abs(dx) > 60 && !img) go(dx < 0 ? 1 : -1);
}, { passive: true });
$("viewer").addEventListener("keydown", (e) => {
  if (e.key === "ArrowLeft") go(-1);
  else if (e.key === "ArrowRight") go(1);
});
$("viewer").onclose = () => {
  stopSlide();
  $("vbody").replaceChildren();
  if (document.fullscreenElement) document.exitFullscreen();
};
window.addEventListener("beforeunload", (e) => {
  if ($("uploads").querySelector("progress")) e.preventDefault();
});

init().catch((e) => status("Trình duyệt không hỗ trợ (cần HTTPS, không dùng chế độ ẩn danh): " + e.message));
