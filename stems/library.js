// 本地音乐库：记住文件夹、读出歌名和歌手、按 Spotify 的歌名找到对应文件。全部在浏览器里完成。
const AUDIO = /\.(mp3|flac|wav|m4a|aac|ogg|opus|aiff?)$/i;
export const isAudio = (name) => AUDIO.test(name);

/* ---------- 读标签和封面（MP3、FLAC、M4A；其他格式用文件名） ---------- */
const text = (b, enc) => new TextDecoder(enc).decode(b).replace(/^\ufeff/, "").split("\0")[0].trim();
function id3Text(b) {
  const raw = b.subarray(1);
  if (b[0] === 1) return text(raw, raw[0] === 0xfe ? "utf-16be" : "utf-16le");
  if (b[0] === 2) return text(raw, "utf-16be");
  if (b[0] === 3) return text(raw, "utf-8");
  // 标着 Latin-1 的老中文歌，实际常是 GBK：高位字节成对出现才这么猜，免得把 Björk 认错
  if (raw.some((x, i) => x > 127 && raw[i + 1] > 127)) for (const enc of ["utf-8", "gb18030"]) {
    try { return new TextDecoder(enc, { fatal: true }).decode(raw).split("\0")[0].trim(); } catch (_) {}
  }
  return text(raw, "latin1");
}
const be = (u, o, n = 4) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + u[o + i]; return v; };
const sync = (u, o) => (u[o] << 21) | (u[o + 1] << 14) | (u[o + 2] << 7) | u[o + 3];
const ascii = (u, o, n) => String.fromCharCode(...u.subarray(o, o + n));
const image = (bytes) => (bytes.length > 100 ? new Blob([bytes], { type: bytes[0] === 0x89 ? "image/png" : "image/jpeg" }) : null);
// MP3 旧标签会在 FF 后面插 00，图片要还原才能显示
function unsync(u) { const out = new Uint8Array(u.length); let n = 0; for (let i = 0; i < u.length; i++) { out[n++] = u[i]; if (u[i] === 0xff && u[i + 1] === 0) i++; } return out.subarray(0, n); }

function id3Tags(u, out) {
  const ver = u[3], end = Math.min(u.length, 10 + sync(u, 6));
  if (ver < 4 && u[5] & 0x80) u = Uint8Array.from([...u.subarray(0, 10), ...unsync(u.subarray(10, end))]);
  let p = 10;
  if (ver > 2 && u[5] & 0x40) p += ver === 4 ? sync(u, 10) : 4 + be(u, 10);
  const [idLen, head] = ver === 2 ? [3, 6] : [4, 10];
  while (p + head < Math.min(end, u.length) && u[p]) {
    const id = ascii(u, p, idLen), size = ver === 2 ? be(u, p + 3, 3) : ver === 4 ? sync(u, p + 4) : be(u, p + 4);
    if (size <= 0) break;
    const at = p + head; p = at + size;
    const key = { TIT2: "title", TT2: "title", TPE1: "artist", TP1: "artist", APIC: "cover", PIC: "cover" }[id];
    if (!key || p > u.length) continue;
    let b = u.subarray(at, p);
    if (ver === 4 && u[at - 1] & 1) b = b.subarray(4);
    if (ver === 4 && u[at - 1] & 2) b = unsync(b);
    if (key !== "cover") { out[key] = id3Text(b); continue; }
    let q = ver === 2 ? 4 : b.indexOf(0, 1) + 1; // 跳过图片格式
    const front = b[q++] === 3;
    if (b[0] === 1 || b[0] === 2) { while (q + 1 < b.length && (b[q] || b[q + 1])) q += 2; q += 2; } else q = b.indexOf(0, q) + 1;
    if (!out.cover || front) out.cover = image(b.subarray(q)) || out.cover; // 有好几张图时用正面封面
  }
}
function flacText(u, out) {
  const le = (o) => u[o] + u[o + 1] * 256 + u[o + 2] * 65536 + u[o + 3] * 16777216;
  let q = 4 + le(0), n = le(q); q += 4;
  for (; n-- > 0 && q + 4 < u.length;) {
    const len = le(q), kv = text(u.subarray(q + 4, q + 4 + Math.min(len, 2000)), "utf-8"), i = kv.indexOf("=");
    const key = { title: "title", artist: "artist" }[kv.slice(0, i).toLowerCase()];
    if (key) out[key] = out[key] ? `${out[key]}, ${kv.slice(i + 1)}` : kv.slice(i + 1);
    q += 4 + len;
  }
}
function mp4Tags(u, out) {
  const walkAtoms = (from, to, fn) => { for (let p = from; p + 8 <= to;) { const size = be(u, p); if (size < 8 || p + size > to) break; fn(ascii(u, p + 4, 4), p + 8, p + size); p += size; } };
  walkAtoms(0, u.length, (a, s, e) => { if (a === "udta") walkAtoms(s, e, (b, s2, e2) => { if (b === "meta") walkAtoms(s2 + 4, e2, (c, s3, e3) => { if (c === "ilst") walkAtoms(s3, e3, (d, s4, e4) => {
    const key = { "\xa9nam": "title", "\xa9ART": "artist", covr: "cover" }[d];
    if (key && !out[key] && ascii(u, s4 + 4, 4) === "data") { const v = u.subarray(s4 + 16, Math.min(e4, s4 + be(u, s4))); out[key] = key === "cover" ? image(v) : text(v, "utf-8"); }
  }); }); }); });
}
// 读一个文件的歌名、歌手；withCover 时连封面图一起读。只读需要的那几块，不读整首歌
export async function readTags(file, withCover = false) {
  const out = {}, read = async (a, b) => new Uint8Array(await file.slice(a, b).arrayBuffer());
  try {
    const h = await read(0, 16), size = file.size;
    if (ascii(h, 0, 3) === "ID3") {
      const len = 10 + sync(h, 6);
      id3Tags(await read(0, withCover ? Math.min(len, 3e7) : Math.min(len, 262144)), out);
      if (!withCover && !out.title && len > 262144) id3Tags(await read(0, Math.min(len, 3e7)), out); // 图片排在歌名前面
    } else if (ascii(h, 0, 4) === "fLaC") {
      for (let p = 4, last = false; !last && p < size;) {
        const b = await read(p, p + 4), len = be(b, 1, 3), type = b[0] & 0x7f;
        last = !!(b[0] & 0x80);
        if (type === 4) flacText(await read(p + 4, p + 4 + len), out);
        if (type === 6 && withCover && !out.cover) {
          const u = await read(p + 4, p + 4 + len), m = be(u, 4), d = be(u, 8 + m), q = 12 + m + d + 16;
          out.cover = image(u.subarray(q + 4, q + 4 + be(u, q)));
        }
        p += 4 + len;
      }
    } else if (ascii(h, 4, 4) === "ftyp") {
      for (let p = 0; p + 8 <= size;) {
        const b = await read(p, p + 16); let len = be(b, 0);
        if (len === 1) len = be(b, 8, 8);
        if (len < 8) break;
        if (ascii(b, 4, 4) === "moov") { mp4Tags(await read(p + 8, p + Math.min(len, 3e7)), out); break; }
        p += len;
      }
    }
  } catch (_) {} // 标签坏了，就用文件名
  if (!withCover) delete out.cover;
  return out;
}

/* ---------- 匹配 ---------- */
const VERSIONS = /\b(remix|live|acoustic|instrumental|karaoke|demo|cover|sped up|slowed|nightcore|bootleg|vip|rework|edit)\b|现场|伴奏|翻唱|纯音乐/gi;
const SAME = /\b(radio|original|extended|album|single) (edit|mix|version)\b/gi; // 这些和原曲算同一首
const plain = (s) => String(s || "").normalize("NFKC").toLowerCase().replace(/['’`]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
export const norm = (s) => plain(String(s || "").normalize("NFKC").toLowerCase()
  .replace(/[([【][^)\]】]*[)\]】]/g, " ")
  .replace(/\s[-–—]\s.*(remaster|version|edit|mix|live|feat).*$/i, " ")
  .replace(/\s(feat|ft|featuring)\b.*$/i, " "));
const versions = (s) => new Set(String(s || "").toLowerCase().replace(SAME, " ").match(VERSIONS) || []);
const has = (hay, needle) => !!needle && (/[^\x00-\x7f]/.test(needle) ? hay.includes(needle) : ` ${hay} `.includes(` ${needle} `));

// 0 到 1：歌名对上 0.6（只是包含 0.42），歌手对上 0.4，版本不同（现场、混音）扣 0.3
export function score(item, title, artist) {
  const want = norm(title) || plain(title), own = norm(item.title) || plain(item.title);
  if (!want) return 0;
  let s = own === want ? 0.6 : has(own, want) || has(plain(item.file), want) ? 0.42 : 0;
  if (!s) return 0;
  const where = `${plain(item.artist)} ${plain(item.path)}`;
  if (String(artist || "").split(/,|&|、|;|\//).map(plain).some((n) => has(where, n))) s += 0.4;
  const a = versions(title), b = versions(`${item.title} ${item.file}`);
  if ([...a].some((v) => !b.has(v)) || [...b].some((v) => !a.has(v))) s -= 0.3;
  return s;
}
export function findMatches(items, title, artist) {
  return items.map((item) => ({ item, s: score(item, title, artist) })).filter((x) => x.s >= 0.3).sort((a, b) => b.s - a.s).slice(0, 8);
}
export function search(items, q) {
  const words = plain(q).split(" ").filter(Boolean);
  return words.length ? items.filter((x) => { const h = plain(`${x.title} ${x.artist} ${x.path}`); return words.every((w) => h.includes(w)); }) : items;
}
// 文件名「歌手 - 歌名」或「01. 歌名」
export function fromName(file) {
  const base = file.replace(/\.[^.]+$/, "").replace(/^\d{1,3}[\s._-]+(?=\D)/, "").replace(/_/g, " ").trim();
  const m = base.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  return m ? { artist: m[1], title: m[2] } : { artist: "", title: base };
}

/* ---------- 存取和扫描 ---------- */
let dbp = null;
const db = () => (dbp ||= new Promise((ok, no) => {
  const r = indexedDB.open("stems-library", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("kv");
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
}));
export async function kvGet(k) {
  try { const d = await db(); return await new Promise((ok, no) => { const r = d.transaction("kv").objectStore("kv").get(k); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); }
  catch (_) { return undefined; }
}
export async function kvSet(k, v) {
  try { const d = await db(); await new Promise((ok, no) => { const t = d.transaction("kv", "readwrite"); t.objectStore("kv").put(v, k); t.oncomplete = ok; t.onerror = () => no(t.error); }); }
  catch (_) {} // 存不下只是下次重新读
}
async function* walk(dir, path = "") {
  for await (const h of dir.values()) {
    if (h.kind === "directory") { try { yield* walk(h, `${path}${h.name}/`); } catch (_) {} } // 没权限的子文件夹跳过
    else if (!h.name.startsWith("._")) yield { path: path + h.name, file: h.name, getFile: () => h.getFile() };
  }
}
export const dirOf = (path) => path.slice(0, path.lastIndexOf("/") + 1); // 带结尾的 /；最外层是空
const COVER = /^(cover|folder|front|album|albumart.*)\.(jpe?g|png|webp)$/i;

// source 是文件夹句柄，或者一组 { path, file, getFile }；prefix 是「文件夹名/」，加在路径前面。读过且没改过的文件直接用上次的结果
export async function scan(source, prefix, onStep) {
  const items = [], covers = new Map();
  for await (const x of Array.isArray(source) ? source : walk(source)) {
    x.path = prefix + x.path;
    if (COVER.test(x.file)) covers.set(dirOf(x.path), x);
    else if (isAudio(x.file)) { items.push(x); if (items.length % 100 === 0) onStep(items.length, 0); }
  }
  const old = (await kvGet("tags2")) || {}, next = {};
  for (const k in old) if (!k.startsWith(prefix)) next[k] = old[k]; // 别的文件夹的结果留着
  let done = 0, at = 0;
  const job = async () => {
    while (at < items.length) {
      const x = items[at++], guess = fromName(x.file);
      let t = {};
      try {
        const f = await x.getFile(), key = `${x.path}|${f.size}|${f.lastModified}`;
        t = next[key] = old[key] || await readTags(f);
      } catch (_) {}
      x.title = t.title || guess.title; x.artist = t.artist || guess.artist; x.folderCover = covers.get(dirOf(x.path));
      if (++done % 50 === 0) onStep(items.length, done);
    }
  };
  await Promise.all(Array.from({ length: 12 }, job));
  await kvSet("tags2", next);
  return items.sort((a, b) => a.title.localeCompare(b.title, "zh"));
}
// 封面：先看歌里自带的，再看文件夹里的 cover.jpg
export async function coverBlob(x) {
  try { const t = await readTags(await x.getFile(), true); if (t.cover) return t.cover; } catch (_) {}
  try { return x.folderCover ? await x.folderCover.getFile() : null; } catch (_) { return null; }
}
// 文件夹树：[{ name, path, count（含子文件夹）, kids }]
export function folderTree(items) {
  const root = { kids: new Map() };
  for (const x of items) {
    let node = root, path = "";
    for (const name of dirOf(x.path).split("/").filter(Boolean)) {
      path += `${name}/`;
      if (!node.kids.has(name)) node.kids.set(name, { name, path, count: 0, kids: new Map() });
      node = node.kids.get(name); node.count++;
    }
  }
  const list = (n) => [...n.kids.values()].map((k) => ({ ...k, kids: list(k) })).sort((a, b) => a.name.localeCompare(b.name, "zh", { numeric: true }));
  return list(root);
}
