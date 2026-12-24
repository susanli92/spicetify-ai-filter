// 音色本：收藏的音色存在这个浏览器里（IndexedDB），每条带那几秒的声音：单独的（solo）和原曲里的（full）
import { SR, encodeWav, loudestWindow, peaks, sampleQuery } from "./dsp.js";

export const MAX_CLIP = 16; // 秒
// 拆出来的整轨没有 AI 写的英文名，去素材站搜时用这些
const TRACK_Q = { drums: "drum loop", kick: "kick", snare: "snare", toms: "tom", cym: "hi hat", hatShort: "closed hi hat", hatLong: "open hi hat", vocals: "vocal", lead: "vocal", back: "vocal harmony", bass: "bass", guitar: "guitar", piano: "piano", other: "synth" };

export const bookCat = (group, name) => (["lead", "chord", "rest"].includes(group) && /pluck|拨奏/i.test(name) ? "pluck" : group);
// 截哪几秒：太长就取里面最响的 8 秒
export function clipRange(L, R, span, rate = SR) {
  const total = L.length / rate, s = Math.max(0, Math.min(span[0], total)), e = Math.min(total, span[1]);
  if (e - s <= MAX_CLIP) return [s, e];
  const a = Math.floor(s * rate), [x, y] = loudestWindow(L.subarray(a, Math.floor(e * rate)), R.subarray(a, Math.floor(e * rate)), 8, rate);
  return [s + x, s + y];
}
export function cut(L, R, [s, e], rate = SR) { // 首尾各淡 5 毫秒，循环时不会有啪的一声
  const a = Math.floor(s * rate), b = Math.floor(e * rate), f = Math.round(rate * 0.005);
  return [L, R].map((x) => { const y = x.slice(a, b), n = y.length; for (let i = 0; i < f && i < n; i++) { y[i] *= i / f; y[n - 1 - i] *= i / f; } return y; });
}
export function makeSound({ src, name, cat, note, song, at, track, solo, full }) {
  const wav = (x) => new Blob([encodeWav(x, SR)], { type: "audio/wav" });
  return { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, src, name, cat, note: note || "", q: sampleQuery(name) || TRACK_Q[track] || "", song, at, track, added: Date.now(), solo: wav(solo), full: wav(full), pk: peaks(...solo, 300) };
}
export function filterBook(list, cat, q) {
  const words = String(q || "").toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter((r) => (!cat || r.cat === cat) && words.every((w) => `${r.name} ${r.note} ${r.song} ${r.q}`.toLowerCase().includes(w)));
}

let dbp = null;
const db = () => (dbp ||= new Promise((ok, no) => {
  const r = indexedDB.open("stems-book", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("sounds", { keyPath: "id" });
  r.onsuccess = () => ok(r.result); r.onerror = () => { dbp = null; no(r.error); };
}));
async function tx(mode, fn) {
  const d = await db();
  return new Promise((ok, no) => { const t = d.transaction("sounds", mode), r = fn(t.objectStore("sounds")); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error); });
}
export const Store = { all: () => tx("readonly", (s) => s.getAll()), put: (r) => tx("readwrite", (s) => s.put(r)), del: (id) => tx("readwrite", (s) => s.delete(id)) };

/* ---------- 页面 ---------- */
// cats: [id, 名字, 颜色]；其余是 app.js 里现成的工具
export function createBook({ $, el, fmt, wave, cats, getCtx, splice, toast, changed }) {
  let list = [], cat = "", editing = "", vol = 0.64;
  let now = null; // 正在放的：{ r, full, src, gain, t0, from, len, tour }
  let ticket = 0;
  const rows = new Map(), color = (id) => (cats.find((c) => c[0] === id) || cats.at(-1))[2];
  const shown = () => { const f = filterBook(list, cat, $("bkQ").value); return cats.flatMap(([id]) => f.filter((r) => r.cat === id)); };
  const sort = () => list.sort((a, b) => b.added - a.added);
  const sync = () => { $("tabBook").textContent = list.length ? `音色本（${list.length}）` : "音色本"; changed(); };

  function stop() {
    ticket++;
    if (now) { now.src.onended = null; try { now.src.stop(); } catch (_) {} now.src.disconnect(); now.gain.disconnect(); }
    now = null; marks();
  }
  const where = () => (now ? (now.from + Math.max(0, now.ctx.currentTime - now.t0)) % now.len : 0);
  async function play(r, full, tour) {
    const from = now?.r === r && !tour ? where() : 0; // 单独和原曲来回切时接着放，方便对比
    stop(); const mine = ticket, ctx = getCtx(); ctx.resume();
    let buf;
    try { buf = await ctx.decodeAudioData(await (full ? r.full : r.solo).arrayBuffer()); } catch (_) { return toast(`「${r.name}」的声音读不出来`); }
    if (mine !== ticket) return;
    // 单独的音色有的很轻，放的时候调到差不多响，才好对比
    const boost = full ? 1 : Math.min(4, 0.8 / Math.max(0.01, r.pk.reduce((a, b) => Math.max(a, b), 0)));
    const src = new AudioBufferSourceNode(ctx, { buffer: buf, loop: !tour }), gain = new GainNode(ctx, { gain: vol * boost });
    src.connect(gain).connect(ctx.destination); src.start(0, from);
    now = { r, full, src, gain, boost, ctx, t0: ctx.currentTime, from, len: buf.duration, tour };
    if (tour) src.onended = () => { const next = tour[tour.indexOf(r) + 1]; if (next) play(next, false, tour); else stop(); };
    if (tour) rows.get(r.id)?.row.scrollIntoView({ block: "nearest", behavior: "smooth" });
    marks(); requestAnimationFrame(tick);
  }
  const toggle = (r, full) => (now?.r === r && now.full === full ? stop() : play(r, full));
  function tick() {
    if (!now) return;
    const x = rows.get(now.r.id); if (x) x.head.style.left = `${(where() / now.len) * 100}%`;
    requestAnimationFrame(tick);
  }
  function marks() {
    for (const [id, x] of rows) {
      const on = now?.r.id === id; x.row.classList.toggle("on", on); x.head.hidden = !on;
      x.play.textContent = on && !now.full ? "❚❚" : "▶"; x.play.classList.toggle("on", on && !now.full);
      x.play.setAttribute("aria-label", `${on && !now.full ? "暂停" : "单独听"}：${now?.r.id === id ? now.r.name : x.name}`); x.full.setAttribute("aria-pressed", !!(on && now.full));
    }
    $("bkTour").textContent = now?.tour ? "停止" : "挨个听一遍";
  }

  function render() {
    const has = (id) => list.filter((r) => r.cat === id).length;
    if (cat && !has(cat)) cat = "";
    $("bkEmpty").hidden = !!list.length; $("bkTop").hidden = !list.length;
    $("bkCats").replaceChildren(...[["", "全部"], ...cats].filter(([id]) => !id || has(id)).map(([id, name]) => {
      const b = el("button", { textContent: `${name} ${id ? has(id) : list.length}` }); b.setAttribute("aria-pressed", cat === id);
      b.onclick = () => { cat = id; stop(); render(); }; return b;
    }));
    rows.clear();
    const all = shown(), box = $("bkList"); box.replaceChildren();
    $("bkTour").disabled = all.length < 2;
    for (const [id, name, c] of cats) {
      const part = all.filter((r) => r.cat === id); if (!part.length) continue;
      const g = el("section", { className: "bkg" }, el("h2", { textContent: name }), ...part.map((r) => (editing === r.id ? form(r) : line(r)))); g.style.setProperty("--c", c); box.append(g);
    }
    if (list.length && !all.length) box.append(el("p", { className: "dim", textContent: "没有找到，换个词试试。" }));
    paint(); marks();
  }
  function paint() { for (const x of rows.values()) wave(x.cv, x.pk, x.color, 1); }
  function line(r) {
    const pl = el("button", { className: "ico pl", title: "只听这个音色" }); pl.onclick = () => toggle(r, false);
    const full = el("button", { textContent: "在歌里听", title: "同样几秒，放原曲，听它在歌里的位置" }); full.onclick = () => toggle(r, true);
    const edit = el("button", { textContent: "修改" }); edit.setAttribute("aria-label", `修改：${r.name}`); edit.onclick = () => { editing = r.id; render(); $("bkList").querySelector("form input").focus(); };
    const del = el("button", { textContent: "移除" }); del.setAttribute("aria-label", `移除：${r.name}`); del.onclick = () => remove(r);
    const cv = el("canvas"), head = el("i", { hidden: true });
    const mid = el("div", { className: "mid" }, el("div", { className: "bkw" }, cv, head)); if (r.note) mid.append(el("p", { textContent: r.note }));
    const from = `${r.song}，${fmt(r.at)}${r.track === "other" ? "。取自「其他乐器」轨，可能混有别的声音" : ""}`;
    const row = el("div", { className: "bk" }, el("div", { className: "who" }, pl, el("div", { className: "name" }, el("b", { textContent: r.name }), el("small", { textContent: from }))), mid,
      el("div", { className: "bkc" }, full, edit, del, ...splice(r.q, r.q && `Splice 搜 ${r.q} ↗`)));
    rows.set(r.id, { row, play: pl, full, head, cv, name: r.name, pk: r.pk.map((v, _, a) => v / (Math.max(...a) || 1)), color: color(r.cat) });
    return row;
  }
  function form(r) {
    const name = el("input", { type: "text", value: r.name, required: true }), q = el("input", { type: "text", value: r.q, placeholder: "例如 warm analog pad" }), note = el("textarea", { value: r.note, rows: 3 });
    const sel = el("select", {}, ...cats.map(([id, n]) => el("option", { value: id, textContent: n }))); sel.value = r.cat;
    const no = el("button", { type: "button", textContent: "取消" }); no.onclick = () => { editing = ""; render(); };
    const f = el("form", { className: "bkf" }, el("label", {}, "名称", name), el("label", {}, "类别", sel), el("label", {}, "英文搜索词", q), el("label", { className: "wide" }, "说明，也可以写自己的记法", note), el("div", { className: "row wide" }, el("button", { className: "main", textContent: "保存" }), no));
    f.onsubmit = async (e) => {
      e.preventDefault(); if (!name.value.trim()) return;
      const next = { ...r, name: name.value.trim(), cat: sel.value, q: q.value.trim(), note: note.value.trim() };
      try { await Store.put(next); } catch (_) { return toast("没存成，再试一次"); }
      stop(); list[list.findIndex((x) => x.id === r.id)] = next; editing = ""; if (cat && cat !== next.cat) cat = next.cat; render(); sync();
    };
    return f;
  }

  async function add(r) {
    await Store.put(r); list.push(r); sort(); sync(); render();
    navigator.storage?.persist?.().catch(() => {}); // 请浏览器别在空间紧张时清掉
  }
  async function remove(r) {
    try { await Store.del(r.id); } catch (_) { return toast("没移除成，再试一次"); }
    if (now?.r.id === r.id || now?.tour) stop();
    list = list.filter((x) => x.id !== r.id); render(); sync();
    toast(`已移除「${r.name}」`, ["撤销", () => add(r).catch(() => toast("没恢复成，再试一次"))]);
  }
  $("bkQ").oninput = () => { stop(); render(); };
  $("bkTour").onclick = () => { if (now?.tour) return stop(); const t = shown(); if (editing) { editing = ""; render(); } play(t[0], false, t); };
  return {
    add, remove, stop, paint, render,
    find: (src) => list.find((r) => r.src === src),
    load: async () => { list = await Store.all(); sort(); render(); sync(); },
    space: () => { if (now) stop(); else { const r = shown()[0]; if (r) play(r, false); } },
    volume: (v) => { vol = v; if (now) now.gain.gain.setTargetAtTime(v * now.boost, now.ctx.currentTime, 0.015); },
  };
}
