// 本地音乐库：记住文件夹、读出歌名和歌手、按 Spotify 的歌名找到对应文件。全部在浏览器里完成。
const AUDIO = /\.(mp3|flac|wav|m4a|aac|ogg|opus|aiff?)$/i;
export const isAudio = (name) => AUDIO.test(name);

/* ---------- 读标签（MP3 的 ID3v2、FLAC；其他格式用文件名） ---------- */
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
export function readTags(u8) {
  const str = (o, n) => String.fromCharCode(...u8.subarray(o, o + n)), out = {};
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const sync = (o) => (u8[o] << 21) | (u8[o + 1] << 14) | (u8[o + 2] << 7) | u8[o + 3];
  try {
    if (str(0, 3) === "ID3") {
      const ver = u8[3], end = Math.min(u8.length, 10 + sync(6));
      let p = 10;
      if (ver > 2 && u8[5] & 0x40) p += ver === 4 ? sync(10) : 4 + dv.getUint32(10);
      const [idLen, head] = ver === 2 ? [3, 6] : [4, 10];
      while (p + head < end && u8[p]) {
        const id = str(p, idLen);
        const size = ver === 2 ? (u8[p + 3] << 16) | (u8[p + 4] << 8) | u8[p + 5] : ver === 4 ? sync(p + 4) : dv.getUint32(p + 4);
        const key = { TIT2: "title", TT2: "title", TPE1: "artist", TP1: "artist" }[id];
        if (size <= 0) break;
        if (key && p + head + size <= u8.length) out[key] = id3Text(u8.subarray(p + head, p + head + size));
        p += head + size;
      }
    } else if (str(0, 4) === "fLaC") {
      let p = 4, last = false;
      while (!last && p + 4 < u8.length) {
        last = !!(u8[p] & 0x80);
        const type = u8[p] & 0x7f, size = (u8[p + 1] << 16) | (u8[p + 2] << 8) | u8[p + 3];
        if (type === 4) {
          let q = p + 4; q += 4 + dv.getUint32(q, true);
          let n = dv.getUint32(q, true); q += 4;
          for (; n-- > 0 && q + 4 < u8.length;) {
            const len = dv.getUint32(q, true), kv = text(u8.subarray(q + 4, q + 4 + len), "utf-8"), i = kv.indexOf("=");
            const key = { title: "title", artist: "artist" }[kv.slice(0, i).toLowerCase()];
            if (key) out[key] = out[key] ? `${out[key]}, ${kv.slice(i + 1)}` : kv.slice(i + 1);
            q += 4 + len;
          }
          break;
        }
        p += 4 + size;
      }
    }
  } catch (_) {} // 标签坏了或没读全，就用文件名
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
    else if (isAudio(h.name) && !h.name.startsWith("._")) yield { path: path + h.name, file: h.name, getFile: () => h.getFile() };
  }
}
// source 是文件夹句柄，或者一组 { path, file, getFile }。读过且没改过的文件直接用上次的结果
export async function scan(source, onStep) {
  const items = [];
  if (Array.isArray(source)) items.push(...source);
  else for await (const x of walk(source)) { items.push(x); if (items.length % 100 === 0) onStep(items.length, 0); }
  const old = (await kvGet("tags")) || {}, next = {};
  let done = 0, at = 0;
  const job = async () => {
    while (at < items.length) {
      const x = items[at++], guess = fromName(x.file);
      let t = {};
      try {
        const f = await x.getFile(), key = `${x.path}|${f.size}|${f.lastModified}`;
        t = old[key] || (/\.(mp3|flac)$/i.test(x.file) ? readTags(new Uint8Array(await f.slice(0, 262144).arrayBuffer())) : {});
        next[key] = t;
      } catch (_) {}
      x.title = t.title || guess.title; x.artist = t.artist || guess.artist;
      if (++done % 50 === 0) onStep(items.length, done);
    }
  };
  await Promise.all(Array.from({ length: 12 }, job));
  await kvSet("tags", next);
  return items.sort((a, b) => a.title.localeCompare(b.title, "zh"));
}
