import { SR, STEMS, chunkCount, makeChunk, addChunk, rms, loudestWindow, peaks, encodeWav, decodeSong, splitAnalysis, placeSound, parseSections, snapSections, sampleQuery } from "./dsp.js";
import * as Lib from "./library.js";
import * as Sp from "./spotify.js";
import { PROVIDERS, describeSong } from "./ai.js";
import { createBook, makeSound, clipRange, cut, bookCat } from "./book.js";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
// 每一轨：[名字, 小字说明, 下一层]。前 6 个是第一次拆出来的，后面的是二次拆分
const INFO = {
  drums: ["整组鼓", "", ["kick", "snare", "toms", "cym"]], vocals: ["全部人声", "", ["lead", "back"]],
  guitar: ["吉他", ""], piano: ["钢琴", "含电钢琴"], bass: ["贝斯", ""], other: ["其他乐器", "合成器、弦乐、音效混在一起"],
  kick: ["底鼓", "Kick"], snare: ["军鼓、拍手", "Snare / Clap"], toms: ["通鼓", "Toms"], cym: ["镲片", "Hi-Hat / Cymbal", ["hatShort", "hatLong"]],
  hatShort: ["短镲", "闭镲、沙锤"], hatLong: ["长镲", "开镲、半开镲、吊镲"],
  lead: ["主唱", "Lead Vocal"], back: ["和声、叠唱", "Backing Vocal"],
};
const GROUPS = [ // 和插件的「音色乐器分析」同一个顺序
  ["drums", "鼓", "#f2785c", ["drums"]], ["vocals", "人声", "#f2b35a", ["vocals"]], ["lead", "Lead", "#e8d15f", []], ["chord", "Chord", "#a9c95f", ["guitar", "piano"]],
  ["pad", "Pad", "#5fc9b0", []], ["fx", "FX", "#6fc3e8", []], ["bass", "Bass", "#c48be8", ["bass"]], ["rest", "其他", "#8fa6f5", ["other"]],
];
const KEYS = GROUPS.flatMap((g) => g[3]); // 数字键 1 到 6

// 没有显卡加速时要靠多线程，需要 sw.js 补响应头；第一次要刷新一下才生效。
// 有显卡加速就用不着。
async function setupThreads() {
  if (!("serviceWorker" in navigator) || window.crossOriginIsolated) return;
  let gpu = null;
  try { gpu = await navigator.gpu?.requestAdapter(); } catch (_) {}
  if (gpu) return;
  try {
    await navigator.serviceWorker.register("sw.js"); await navigator.serviceWorker.ready;
    if (sessionStorage.coi || mix || lib.length) return;
    sessionStorage.coi = "1"; location.reload();
  } catch (_) {}
}

let desc = null; // AI 写的说明：{ md 听整首写的, parts 逐轨听写的 { 轨: md }, from, sec }
let view = "whole"; // 正在看哪一版说明：whole 听整首 / parts 逐轨听
let song = null, notes = splitAnalysis(""), songName = ""; // 正在看的歌
const audio = new Audio(); // 放原曲用
let cur = null, queue = [], volume = 0.8;
let ctx = null, mix = null, pick = [0, 0], busy = false;
let worker = null, waiting = null;
let stems = null, offset = 0, dur = 0; // 拆出来的各轨（含二次拆分）；offset 是它在原曲里的开始时间
let sources = [], playing = false, t0 = 0, pos = 0, loop = null, solo = null, chain = null;
let item = null; // 正在循环的那条 AI 音色
let linePk = []; // 底部时间线的波形
const showErr = (m) => { $("err").textContent = m || ""; $("err").hidden = !m; };

/* ---------- 选文件 ---------- */
const drop = $("drop");
$("file").onchange = (e) => { if (e.target.files[0]) openFile(e.target.files[0]); e.target.value = ""; };
addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
addEventListener("dragleave", (e) => { if (!e.relatedTarget) drop.classList.remove("over"); });
addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); const f = e.dataTransfer.files[0]; if (f && !busy) openFile(f); });
$("other").onclick = () => $("file").click();

async function openFile(f, item) {
  showErr("");
  // 歌已经定了、还没有音频时，手动拖进来的文件就当是这首歌，不管文件叫什么名字
  item ||= { ...Lib.fromName(f.name), path: f.name, file: f.name, chosen: !mix, getFile: async () => f };
  try {
    ctx ||= new AudioContext({ sampleRate: SR });
    const b = await ctx.decodeAudioData(await f.arrayBuffer());
    const L = b.getChannelData(0), R = b.numberOfChannels > 1 ? b.getChannelData(1) : L;
    stop(); stems = desc = null; aiRun = null; showSections(); $("aiMsg").textContent = ""; $("result").hidden = $("dock").hidden = true;
    mix = { L, R, dur: L.length / SR, name: f.name.replace(/\.[^.]+$/, ""), peaks: peaks(L, R, 900) };
  } catch (_) { showErr("这个文件打不开。请换成 mp3、flac、wav 或 m4a；从音乐 App 缓存里拿到的加密文件不能用。"); return false; }
  $("fname").textContent = f.name; drop.hidden = true; setLibOpen(false); $("pick").hidden = false; $("prog").hidden = true;
  if (!song || Lib.score(item, song.t, song.a) < 0.4 && !item.chosen) setSong({ t: item.title, a: item.artist }); // 换成了别的歌
  setLen();
  return true;
}
function setLen() {
  const want = +$("len").value;
  pick = want ? loudestWindow(mix.L, mix.R, want) : [0, mix.dur];
  drawPick();
}
$("len").onchange = setLen;
function drawPick() {
  wave($("mix"), mix.peaks, "#f2b35a", mix.dur, { hi: pick });
  $("range").textContent = pick[1] - pick[0] >= mix.dur - 0.1 ? `整首，${fmt(mix.dur)}` : `拆 ${fmt(pick[0])} 到 ${fmt(pick[1])}，点波形可以换位置`;
}
$("mix").onpointerdown = (e) => {
  if (busy) return;
  const len = pick[1] - pick[0], r = e.target.getBoundingClientRect();
  const s = Math.max(0, Math.min(mix.dur - len, ((e.clientX - r.left) / r.width) * mix.dur - len / 2));
  pick = [s, s + len]; drawPick();
};

/* ---------- 分离 ---------- */
const stage = (t, p) => { $("stage").textContent = t; if (p != null) $("bar").style.width = `${Math.round(p * 100)}%`; };
let backend = "";
function ask(msg, transfer = []) {
  if (!worker) {
    worker = new Worker(`worker.js${new URL(import.meta.url).search}`, { type: "module" });
    worker.onmessage = ({ data: m }) => {
      if (m.type === "download") stage(`第一次用要下载${m.name}：${Math.round(m.got / 1e6)} / ${Math.round(m.total / 1e6)} MB，以后不用再下`, m.got / m.total);
      else if (m.type === "stage") stage(m.text, m.p);
      else if (m.type === "error") { const w = waiting; waiting = null; w?.reject(new Error(m.message)); }
      else {
        if (m.type === "ready") backend = m.backend;
        if (waiting?.want === m.type) { const w = waiting; waiting = null; w.resolve(m); }
      }
    };
    worker.onerror = () => { worker = null; const w = waiting; waiting = null; w?.reject(new Error("分离程序没能启动，检查网络后再试")); };
  }
  return new Promise((resolve, reject) => { waiting = { resolve, reject, want: { init: "ready", run: "result", sub: "tracks" }[msg.type] }; worker.postMessage(msg, transfer); });
}
const useOf = () => ({ webgpu: "显卡加速", wasm: "处理器，会慢一些" })[backend];
$("go").onclick = async () => {
  if (busy) return;
  if (waiting) { worker.terminate(); worker = null; waiting.reject(new Error("换了一首")); waiting = null; } // 上一首还在后台细分，不要了
  stop(); stems = desc = null; aiRun = null; $("result").hidden = $("dock").hidden = true; showSections(); runAi(); // AI 听歌和拆分同时进行
  busy = true; showErr(""); stop();
  for (const id of ["go", "len", "other"]) $(id).disabled = true;
  $("prog").hidden = false; stage("准备模型…", 0);
  try {
    await ask({ type: "init", force: new URLSearchParams(location.search).get("backend") || "" });
    const a = Math.floor(pick[0] * SR), b = Math.min(mix.L.length, Math.floor(pick[1] * SR));
    const L = mix.L.subarray(a, b), R = mix.R.subarray(a, b), n = chunkCount(L.length);
    const bufs = STEMS.map(() => ctx.createBuffer(2, L.length, SR));
    const dest = bufs.map((x) => [x.getChannelData(0), x.getChannelData(1)]);
    const began = performance.now();
    stage(`正在拆（${useOf()}）…`, 0);
    for (let i = 0; i < n; i++) {
      const c = makeChunk(L, R, i);
      const { data } = await ask({ type: "run", i, mix: c }, []);
      addChunk(dest, data, i, n);
      const left = Math.ceil(((performance.now() - began) / (i + 1)) * (n - i - 1) / 1000);
      stage(`正在拆（${useOf()}），${i + 1} / ${n}${left ? `，大约还要 ${left > 90 ? `${Math.ceil(left / 60)} 分钟` : `${left} 秒`}` : ""}`, (i + 1) / n);
    }
    const ref = rms(L, R) || 1e-9, made = {};
    const node = (id, parent, buf, l, r) => {
      const [name, note] = INFO[id];
      made[id] = { id, parent, name, note, buf, L: l, R: r, peaks: peaks(l, r, 1400), quiet: rms(l, r) / ref < (parent ? 0.04 : 0.03), vol: 1, mute: false, kids: [], msg: "" };
      if (parent) made[parent].kids.push(id);
    };
    STEMS.forEach((s, i) => node(s, "", bufs[i], ...dest[i]));
    for (const kind of ["drums", "vocals"]) if (!made[kind].quiet) made[kind].msg = "正在继续细分…";
    stems = made; offset = pick[0]; dur = L.length / SR; pos = 0; loop = solo = item = null;
    linePk = peaks(L, R, 1400); showSections();
    const secs = () => Math.round((performance.now() - began) / 1000);
    buildTracks(); $("result").scrollIntoView({ behavior: "smooth", block: "start" });
    refine(made, node, secs); // 已经能听了，细分在后台继续
  } catch (e) { showErr(`没拆成功：${/alloc|memory|createBuffer/i.test(e.message) ? "内存不够。把「拆多长」改成 60 秒再试" : e.message}`); $("prog").hidden = true; }
  finally { busy = false; for (const id of ["go", "len", "other"]) $(id).disabled = false; }
};

// 把鼓和人声再拆细一层。没成功也不影响前面 6 轨
async function refine(made, node, secs) {
  for (const kind of ["drums", "vocals"]) {
    const top = made[kind];
    if (top.quiet) continue;
    try {
      const l = top.L.slice(), r = top.R.slice(), len = l.length;
      const { tracks } = await ask({ type: "sub", kind, L: l, R: r }, [l.buffer, r.buffer]);
      if (stems !== made) return;
      const add = (id, parent) => {
        if (tracks[id]) { const b = ctx.createBuffer(2, len, SR); tracks[id].forEach((x, c) => b.copyToChannel(x, c)); node(id, parent, b, b.getChannelData(0), b.getChannelData(1)); }
        else if (id === "cym") { // 分成了长短两组，合起来就是整个镲片，不用再存一份
          made.cym = { ...top, id, parent, name: INFO.cym[0], note: INFO.cym[1], buf: null, L: null, R: null, kids: [], quiet: false, vol: 1, mute: false, msg: "" };
          top.kids.push("cym"); INFO.cym[2].forEach((k) => add(k, "cym"));
          made.cym.peaks = made.hatShort.peaks.map((v, i) => Math.max(v, made.hatLong.peaks[i]));
        }
      };
      INFO[kind][2].forEach((id) => add(id, kind));
      if (kind === "vocals") top.buf = top.L = top.R = null; // 主唱加和声正好等于全部人声，省一份内存
      top.msg = "";
    } catch (e) {
      if (stems !== made) return;
      top.msg = `没能再拆细：${e.message}`;
    }
    buildTracks();
    if (playing) { stop(); play(); } // 正在放的话，把新的几轨接进来
  }
  stage(`拆好了，用了 ${secs()} 秒`, 1);
}

/* ---------- 各轨 ---------- */
const all = () => Object.values(stems);
const under = (n) => n.kids.flatMap((k) => [stems[k], ...under(stems[k])]);
function pcm(n) { // 这一轨的声音；没有单独存的就把下一层加起来
  if (n.L) return [n.L, n.R];
  const [a, ...rest] = n.kids.map((k) => pcm(stems[k])), out = [a[0].slice(), a[1].slice()];
  for (const x of rest) for (let c = 0; c < 2; c++) for (let i = 0; i < out[c].length; i++) out[c][i] += x[c][i];
  return out;
}
const playBtn = (what, onclick) => { const b = el("button", { className: "ico pl", title: `只听${what}` }); b.dataset.what = what; b.onclick = onclick; return b; };
function setIcon(b, on) { b.textContent = on ? "❚❚" : "▶"; b.classList.toggle("on", on); b.setAttribute("aria-label", `${on ? "暂停" : "播放"}：${b.dataset.what}`); }

// 每一行都是同一个三栏网格：左边名字，中间时间轴，右边按钮。底部的时间线也用这个网格，所以上下对得齐
let lanes = []; // 时间轴里的画布：{ cv, pk, color, spans }
let shut = new Set(); // 收起来的组，下次打开还记得
try { shut = new Set(JSON.parse(localStorage.getItem("stems:shut") || "[]")); } catch (_) {}
function fold(ids, close) {
  for (const id of ids) { shut[close ? "add" : "delete"](id); const g = $(`g-${id}`); g.classList.toggle("shut", close); g.querySelector(".gh").setAttribute("aria-expanded", !close); }
  try { localStorage.setItem("stems:shut", JSON.stringify([...shut])); } catch (_) {}
  $("fold").textContent = shut.size < GROUPS.length ? "全部收起" : "全部展开";
  draw();
}
$("fold").onclick = () => fold(GROUPS.map((g) => g[0]), shut.size < GROUPS.length);

function buildTracks() {
  stars = [];
  const box = $("tracks"); box.querySelectorAll(".group").forEach((g) => g.remove()); $("result").hidden = $("dock").hidden = false;
  for (const [id, name, color, roots] of GROUPS) {
    const head = el("button", { className: "gh", title: "展开或收起" }, el("b", { textContent: name }), el("small"));
    head.setAttribute("aria-expanded", true); head.onclick = () => fold([id], !shut.has(id));
    const cv = el("canvas"); dragLoop(cv);
    const g = el("section", { className: "group", id: `g-${id}` }, el("div", { className: "r head" }, head, el("div", { className: "mid" }, cv, el("p", { className: "tip" })), el("div", { className: "ctl" }))); g.style.setProperty("--c", color);
    const add = (n, depth) => { n.color = color; g.append(trackRow(n, depth), n.desc); n.kids.forEach((k) => add(stems[k], depth + 1)); };
    roots.forEach((r) => add(stems[r], 0));
    g.append(el("div", { className: "rest" })); box.append(g);
  }
  renderSounds(); gains(); fold([...shut], true);
}
function trackRow(n, depth) {
  const key = KEYS.indexOf(n.id) + 1;
  n.play = playBtn(n.name, () => playTrack(n.id));
  n.cv = el("canvas", { title: "点一下跳到这里，拖动选一段循环" }); dragLoop(n.cv);
  const vol = el("input", { type: "range", min: 0, max: 2, step: 0.01, value: n.vol, title: "中间是原来的音量，双击回到中间" }); vol.setAttribute("aria-label", `${n.name}音量`);
  vol.oninput = () => { if (Math.abs(vol.value - 1) < 0.05) vol.value = 1; n.vol = +vol.value; gains(); };
  vol.ondblclick = () => { vol.value = n.vol = 1; gains(); };
  n.muteBtn = el("button", { textContent: "静音" }); n.muteBtn.onclick = () => { n.mute = !n.mute; gains(); };
  const best = el("button", { textContent: "循环", title: "循环它最清楚的 8 秒" });
  best.onclick = () => { item = null; setSolo(n.id); setLoop(loudestWindow(...pcm(n), 8), true); };
  const save = el("button", { textContent: "下载" }); save.onclick = () => download(n);
  const keep = keepBtn(`${songName}|track|${n.id}`, n.name, () => { // 自己拖了一段循环就存那一段
    const own = solo === n.id && loop && !item;
    return { n, cat: GROUPS.find((g) => g[2] === n.color)[0], span: own ? loop : loudestWindow(...pcm(n), 8) };
  });
  keep.title = "存进音色本。先拖一段循环，就存那一段；没拖就存最清楚的 8 秒";
  n.desc = el("div");
  const note = n.msg || (n.quiet ? "这段里几乎没有" : n.note);
  n.row = el("div", { className: "r track" }, el("div", { className: "who" }, n.play, el("div", { className: "name" }, el("b", { textContent: n.name }), ...(key ? [el("kbd", { textContent: key, title: `按 ${key} 播放` })] : []), el("small", { textContent: note }))),
    n.cv, el("div", { className: "ctl" }, el("span", { className: "center" }, vol), n.muteBtn, best, save, keep));
  for (const x of [n.row, n.desc]) x.style.setProperty("--d", depth); n.row.classList.toggle("quiet", n.quiet);
  return n.row;
}
// 现在这一版说明里的全部音色，按它们所在的轨分好
function soundList() {
  if (!desc) return notes;
  const whole = splitAnalysis(desc.md);
  if (view !== "parts" || !desc.parts) return whole;
  return Object.fromEntries(STEMS.map((s) => [s, desc.parts[s] == null ? whole[s] : Object.values(splitAnalysis(desc.parts[s])).flat()]));
}
// 每种音色占一行，写在它那一轨下面；时间轴上标出它出现的地方。没有单独的轨的，放在自己那一组里
let icons = []; // [按钮, 音色]
function renderSounds() {
  icons = []; stars = stars.filter(([b]) => b.dataset.track); lanes = all().map((n) => ({ cv: n.cv, pk: n.peaks, color: n.color }));
  for (const [id] of GROUPS) $(`g-${id}`).querySelector(".rest").replaceChildren();
  for (const n of all()) n.desc.replaceChildren();
  const heard = new Map(), sound = (n) => { if (!heard.has(n)) { const [l, r] = pcm(n); heard.set(n, [l, r, rms(l, r)]); } return heard.get(n); };
  const from = soundList(), inGroup = Object.fromEntries(GROUPS.map((g) => [g[0], []])), loose = {}; // loose：没有单独的轨的音色，放的是哪一轨
  for (const root of STEMS) for (const x of from[root]) {
    const at = placeSound(root, x.cat, x.name);
    const n = stems[at.track] || stems[at.track.startsWith("hat") && stems.cym ? "cym" : root]; // 没拆出那一轨，就用上一层的
    const own = n.parent || !["other", "drums"].includes(n.id), g = own ? GROUPS.find((y) => y[2] === n.color)[0] : at.group;
    if (x.end) { // AI 估的时间；那几秒这一轨要是没声音就不要，一段都不剩就换成它最响的一段
      const [l, r, whole] = sound(n), ok = [];
      for (const [a, b] of x.spans) {
        const s = Math.min(a, dur - 1), e = Math.min(dur, Math.max(b, a + 3));
        if (s >= 0 && rms(l, r, Math.floor(s * SR), Math.floor(e * SR)) >= whole * 0.3) ok.push([s, e]);
      }
      x.spans = ok.length ? ok : [loudestWindow(l, r, 6)]; [x.start, x.end] = x.spans[0];
    }
    const b = playBtn(x.name, () => playItem(x, n.id)); icons.push([b, x]); if (x.end) b.title = `循环播放 ${fmt(offset + x.start)} 到 ${fmt(offset + x.end)}`;
    const mid = el("div", { className: "mid" }), color = GROUPS.find((y) => y[0] === g)[2];
    if (x.end) {
      const cv = el("canvas", { title: "亮的地方是它出现的时间，点一下循环那一段" }); dragLoop(cv, (t) => { const k = x.spans.find(([s, e]) => t >= s && t <= e); if (k) playItem(x, n.id, k); return !!k; });
      lanes.push({ cv, pk: n.peaks, color, spans: x.spans }); mid.append(cv);
    }
    if (x.listen) mid.append(el("p", { textContent: x.listen }));
    const keep = keepBtn(`${songName}|${x.cat}|${x.name}`, x.name, () => ({ n, cat: bookCat(g, `${x.cat} ${x.name}`), note: x.listen, span: item === x && loop ? loop : x.end ? [x.start, x.end] : loudestWindow(...pcm(n), 8) }));
    const row = el("div", { className: "r snd" }, el("div", { className: "who" }, b, el("div", { className: "name" }, el("b", { textContent: x.name }), ...(x.pick ? [el("span", { className: "pick", textContent: "值得记", title: "AI 觉得这首歌里最有特点的音色" })] : []), el("small", { textContent: x.end ? `${fmt(offset + x.start)} 到 ${fmt(offset + x.end)}` : "" }))), mid, el("div", { className: "ctl" }, keep, ...splice(sampleQuery(x.name))));
    (own ? n.desc : $(`g-${g}`).querySelector(".rest")).append(row);
    inGroup[g].push(x); if (!own) loose[g] = n.name;
  }
  // 几乎没声音、也没有说明的轨收起来
  const gone = all().filter((n) => { const h = n.quiet && !n.desc.childElementCount && !under(n).some((k) => k.desc.childElementCount); n.row.hidden = h; return h; });
  for (const [id, name, color, roots] of GROUPS) { // 组名那一行：收起时也能看到有什么、在哪里出现，也能播放
    const g = $(`g-${id}`), list = inGroup[id], live = roots.map((r) => stems[r]).filter((n) => !n.row.hidden);
    g.hidden = !live.length && !list.length; if (g.hidden) continue;
    g.querySelector(".gh small").textContent = list.map((x) => x.name.replace(/[（(].*$/, "")).join("、") || live.map((n) => n.name).join("、");
    g.querySelector(".tip").textContent = loose[id] && !roots.length ? `没有能单独拆出这类声音的模型。亮的地方是它出现的时间，播放的是「${loose[id]}」里的那几秒，会听到别的声音。` : "";
    const cv = g.querySelector(".head canvas"), n = live[0] || stems.other;
    lanes.push({ cv, color, pk: live.length > 1 ? n.peaks.map((v, i) => Math.max(...live.map((k) => k.peaks[i]))) : n.peaks, spans: live.length ? null : list.flatMap((x) => x.spans || []) });
    const x = live.length ? null : list[0], b = playBtn(name, () => (x ? playItem(x, "other") : playTrack(n.id)));
    if (x) icons.push([b, x]); else n.play2 = b;
    g.querySelector(".head .ctl").replaceChildren(b);
  }
  const none = [...GROUPS.filter((g) => !g[3].length && $(`g-${g[0]}`).hidden).map((g) => g[1]), ...gone.filter((n) => !gone.includes(stems[n.parent])).map((n) => n.name)];
  $("noSolo").textContent = none.length && desc ? `这首歌里没有明显的：${none.join("、")}。` : "";
  partsUi(); marks(); draw();
}

// Splice 没有让网页直接用的接口（官方 MCP 不允许跨站请求），所以带着英文名打开它的搜索页，在那边试听
function splice(q, text = "Splice 找类似 ↗") {
  return q ? [el("a", { className: "find", target: "splice", rel: "noopener", textContent: text, title: `在 Splice 搜 ${q}`, href: `https://splice.com/sounds/search/samples?filepath=${encodeURIComponent(q)}` })] : [];
}

/* ---------- 音色本 ---------- */
let stars = [], toastTimer = 0; // stars：收藏按钮 [按钮, 这条音色的标识]
function toast(text, action) {
  const box = $("toast"); clearTimeout(toastTimer); box.replaceChildren(text); box.hidden = false;
  if (action) { const b = el("button", { textContent: action[0] }); b.onclick = () => { box.hidden = true; action[1](); }; box.append(b); }
  toastTimer = setTimeout(() => { box.hidden = true; }, action ? 8000 : 4000);
}
const book = createBook({
  $, el, fmt, wave, splice, toast, changed: () => stars.forEach(paintStar),
  cats: [...GROUPS.slice(0, 4), ["pluck", "Pluck", "#7fd18a"], ...GROUPS.slice(4)].map((g) => g.slice(0, 3)),
  getCtx: () => (ctx ||= new AudioContext({ sampleRate: SR })),
});
function paintStar([b, src]) { const on = !!book.find(src); b.textContent = !on ? "收藏" : b.dataset.track ? "已存" : "已收藏"; b.setAttribute("aria-pressed", on); b.setAttribute("aria-label", `${on ? "已收藏，点一下移除" : "收藏"}：${b.dataset.what}`); }
// what() 说明要存哪一轨、哪几秒
function keepBtn(src, name, what) {
  const b = el("button", { title: "存进音色本" }); b.dataset.what = name; if (src.includes("|track|")) b.dataset.track = "1";
  b.onclick = async () => {
    const old = book.find(src); if (old) return book.remove(old);
    b.disabled = true;
    try {
      const { n, cat, note, span } = what(), [l, r] = pcm(n), at = clipRange(l, r, span), inSong = at.map((t) => t + offset);
      await book.add(makeSound({ src, name, cat, note, song: songName, at: inSong[0], track: n.id, solo: cut(l, r, at), full: cut(mix.L, mix.R, inSong) }));
      toast(`已存进音色本：${name}`, ["去看看", () => showBook(true)]);
    } catch (e) { toast(e?.name === "QuotaExceededError" ? "没存成，硬盘空间不够了" : "没存成，再试一次"); }
    b.disabled = false;
  };
  stars.push([b, src]); paintStar(stars.at(-1)); return b;
}
const inBook = () => document.body.classList.contains("inbook");
function showBook(on) {
  if (on === inBook()) return;
  if (on) { audio.pause(); if (playing) stop(); } else book.stop();
  document.body.classList.toggle("inbook", on); $("bookView").hidden = !on;
  $("tabBook").setAttribute("aria-pressed", on); $("tabSong").setAttribute("aria-pressed", !on);
  if (on) { book.render(); scrollTo(0, 0); } else { draw(); if (mix && !stems) drawPick(); }
}
$("tabBook").onclick = () => showBook(true); $("tabSong").onclick = () => showBook(false);
book.load().catch(() => toast("音色本打不开，刷新网页再试"));

/* ---------- AI 听整首，写说明 ---------- */
const AI_MAX = 14 * 60; // Gemini 一次最多 20 MB，128 kbps 的 MP3 大约能放 14 分钟
let aiRun = null;
const base64 = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(",")[1]); r.onerror = no; r.readAsDataURL(blob); });
function toMp3(L, R) {
  return new Promise((ok, no) => {
    const w = new Worker(`mp3.js${new URL(import.meta.url).search}`, { type: "module" }), l = L.slice(), r = R.slice();
    w.onmessage = (e) => { w.terminate(); ok(e.data); };
    w.onerror = () => { w.terminate(); no(new Error("压缩音频失败，检查网络后再试")); };
    w.postMessage({ L: l, R: r, rate: SR }, [l.buffer, r.buffer]);
  });
}
const aiKey = (from, sec) => { const p = $("prov").value; return `${p}:${PROVIDERS[p].model}:${mix.name}:${Math.round(mix.dur)}:${Math.round(from)}:${Math.round(sec)}`; };
async function runAi(again) {
  const prov = $("prov").value, key = $("key").value.trim(), msg = $("aiMsg"), P = PROVIDERS[prov];
  $("aiGo").hidden = !key; keyUi();
  if (!key || !mix) return;
  const run = aiRun = {}, from = pick[0], sec = Math.min(pick[1] - pick[0], AI_MAX), began = Date.now();
  const len = pick[1] - pick[0], heard = `${sec < len - 1 ? `只听了前 ${AI_MAX / 60} 分钟（歌太长）` : len >= mix.dur - 1 ? "听的是整首" : `听的是 ${fmt(pick[0])} 到 ${fmt(pick[1])}`}`;
  const done = () => { msg.textContent = `说明由 ${P.name} 写，${heard}${desc.parts ? "，另有一版是逐轨听的，右边可以切换" : ""}。时间点和分段是估的，可能差几秒。`; showSections(); if (stems) renderSounds(); };
  const id = aiKey(from, sec);
  $("aiGo").disabled = true;
  let timer;
  try {
    const old = !again && (await Lib.kvGet(`ai2:${id}`).catch(() => null) || await Lib.kvGet(`ai1:${id}`).catch(() => null)); // 听过的歌不再花一次钱
    if (aiRun !== run) return;
    if (old) { const parts = await Lib.kvGet(`aip:${id}`).catch(() => null); if (aiRun !== run) return; desc = { md: old, parts, from, sec }; view = parts ? "parts" : "whole"; return done(); }
    const say = () => { msg.textContent = `${P.name} 正在${heard.includes("整首") ? "听整首歌" : "听歌"}写说明，已经 ${Math.round((Date.now() - began) / 1000)} 秒，一般要半分钟到两分钟…`; };
    say(); timer = setInterval(() => (aiRun === run ? say() : clearInterval(timer)), 1000);
    const a = Math.floor(from * SR), b = a + Math.floor(sec * SR);
    const b64 = await base64(await toMp3(mix.L.subarray(a, b), mix.R.subarray(a, b)));
    if (aiRun !== run) return;
    const md = await describeSong({ provider: prov, key, song: songName, b64, seconds: sec });
    Lib.kvSet(`ai2:${id}`, md).catch(() => {});
    if (aiRun !== run) return;
    clearInterval(timer); desc = { md, from, sec }; view = "whole"; done();
  } catch (e) { clearInterval(timer); if (aiRun === run) msg.textContent = `说明没写成：${e.message}。可以点「重写说明」再试。`; }
  finally { clearInterval(timer); if (aiRun === run) $("aiGo").disabled = false; }
}
// 逐轨精听：把拆好的每一轨单独发给 AI，再写一遍。每一轨都按整首的时长收费，所以要用户自己点
const liveRoots = () => STEMS.filter((s) => !stems[s].quiet);
function partsUi() {
  const can = !!(stems && desc && $("key").value.trim());
  $("deep").hidden = !can || !!desc.parts; $("views").hidden = !desc?.parts;
  if (can) { const n = liveRoots().length; $("deep").textContent = `逐轨精听（AI 费用再加约 ${n} 倍）`; $("deep").title = `把 ${n} 条有声音的轨分别发给 AI，每条都按整首的时长收费`; }
  for (const b of $("views").children) b.setAttribute("aria-pressed", b.value === view);
}
for (const b of $("views").children) b.onclick = () => { view = b.value; if (item) { item = null; setLoop(null); } renderSounds(); };
$("deep").onclick = async () => {
  const made = stems, d = desc, provider = $("prov").value, key = $("key").value.trim(), msg = $("aiMsg"), id = aiKey(d.from, d.sec), roots = liveRoots(), parts = {}, bad = [], began = Date.now();
  const gone = () => stems !== made || desc !== d;
  let done = 0;
  const say = () => { if (!gone()) msg.textContent = `${PROVIDERS[provider].name} 正在逐轨听，听完 ${done} / ${roots.length} 轨，已经 ${Math.round((Date.now() - began) / 1000)} 秒…`; };
  $("deep").disabled = $("aiGo").disabled = true; say(); const timer = setInterval(say, 1000);
  await Promise.all(roots.map(async (root) => {
    try {
      const n = Math.floor(d.sec * SR), [l, r] = pcm(stems[root]), b64 = await base64(await toMp3(l.subarray(0, n), r.subarray(0, n)));
      if (gone()) return;
      parts[root] = await describeSong({ provider, key, song: songName, b64, seconds: d.sec, track: root }); done++;
    } catch (e) { bad.push([root, e.message]); }
  }));
  clearInterval(timer); $("deep").disabled = $("aiGo").disabled = false;
  if (!Object.keys(parts).length || gone()) { if (!gone()) msg.textContent = `逐轨精听没成功：${bad[0][1]}。可以再点一次。`; return; }
  if (!bad.length) Lib.kvSet(`aip:${id}`, parts).catch(() => {});
  d.parts = parts; view = "parts"; if (item) { item = null; setLoop(null); }
  msg.textContent = `${PROVIDERS[provider].name} 把 ${done} 条轨分别听了一遍。${bad.length ? `${bad.map(([r]) => INFO[r][0]).join("、")}没听成（${bad[0][1]}），先用听整首的说明。` : ""}右边可以切换两版对比。`;
  renderSounds();
};
/* ---------- 歌曲结构：点一段就从那里开始放 ---------- */
let sections = [], secAt = -1; // 时间按原曲算
const HUES = [[/chorus|drop/i, "#f2785c"], [/verse/i, "#7fa8f0"], [/bridge|break/i, "#c48be8"], [/build|inter/i, "#5fc9b0"]];
function showSections() {
  sections = []; secAt = -1;
  if (desc && mix) {
    const a = Math.floor(desc.from * SR), b = a + Math.floor(desc.sec * SR), L = mix.L.subarray(a, b), R = mix.R.subarray(a, b);
    sections = snapSections(L, R, parseSections(desc.md, desc.sec)).map((x) => ({ ...x, start: x.start + desc.from, end: x.end + desc.from }));
  }
  // 拆好之前画在选文件的波形上面，拆好之后画在底部时间线上面
  for (const [box, from, len, on] of [[$("secPick"), 0, mix?.dur, !stems], [$("secDock"), offset, dur, !!stems]]) {
    box.hidden = !on || !sections.length; box.replaceChildren(); if (box.hidden) continue;
    sections.forEach((x, k) => {
      const s = Math.max(0, x.start - from), e = Math.min(len, x.end - from); if (e <= s) return;
      const color = /pre-?chorus/i.test(x.name) ? "#e8d15f" : (HUES.find(([re]) => re.test(x.name)) || [0, "#a89f91"])[1];
      const b = el("button", { title: about(x), disabled: !stems, style: `left:${(s / len) * 100}%;width:${((e - s) / len) * 100}%;--c:${color}`, textContent: x.name.replace(/（(?!不确定).*?）/g, "").replace("（不确定）", " ?") });
      b.dataset.k = k; b.onclick = () => { if (item || loop) { item = null; setLoop(null); } seek(s); if (!playing) play(); $("secNow").textContent = about(x); };
      box.append(b);
    });
  }
  $("secNow").textContent = sections.length ? "点一段就从那里开始放，带问号的是 AI 不确定的" : "";
}
const about = (x) => `${x.name}，${fmt(x.start)} 到 ${fmt(x.end)}${x.listen ? `：${x.listen}` : ""}`;
function markSection(t) { // t 是原曲里的时间
  const i = sections.findIndex((x) => t >= x.start - 0.02 && t < x.end);
  for (const b of $("secDock").children) b.setAttribute("aria-current", +b.dataset.k === i);
  if (playing && i >= 0 && i !== secAt) { secAt = i; $("secNow").textContent = about(sections[i]); }
}

$("aiGo").onclick = () => runAi(true);
function keyUi() {
  const has = !!$("key").value.trim();
  $("aiBox").classList.toggle("need", !has); $("aiBox").open = !has;
  $("aiSum").textContent = has ? `AI 设置（${PROVIDERS[$("prov").value].name}）` : "填一次 AI Key，才会有每种声音的文字说明";
}
function download(n) {
  const a = el("a", { download: `${(song?.t || mix.name).replace(/[\\/:*?"<>|]/g, "_")} - ${n.name}.wav`, href: URL.createObjectURL(new Blob([encodeWav(pcm(n), SR)], { type: "audio/wav" })) });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

/* ---------- 播放 ---------- */
let band = "all", ms = "all";
function buildChain() {
  const G = (v) => new GainNode(ctx, { gain: v });
  const input = G(1), hp = new BiquadFilterNode(ctx, { type: "highpass", frequency: 10 }), lp = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 22000 });
  const hp2 = new BiquadFilterNode(ctx, { type: "highpass", frequency: 10 }), lp2 = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 22000 });
  const sp = new ChannelSplitterNode(ctx, { numberOfOutputs: 2 }), mg = new ChannelMergerNode(ctx, { numberOfInputs: 2 });
  const g = { LL: G(1), LR: G(0), RL: G(0), RR: G(1) }; // 左右声道怎么混到左右耳
  input.channelCount = 2; input.channelCountMode = "explicit";
  input.connect(hp).connect(hp2).connect(lp).connect(lp2).connect(sp);
  sp.connect(g.LL, 0).connect(mg, 0, 0); sp.connect(g.LR, 0).connect(mg, 0, 1);
  sp.connect(g.RL, 1).connect(mg, 0, 0); sp.connect(g.RR, 1).connect(mg, 0, 1);
  const out = G(volume * volume); mg.connect(out).connect(ctx.destination);
  chain = { input, out, hp: [hp, hp2], lp: [lp, lp2], g, stem: {} };
}
function tools() {
  if (!chain) return;
  const [lo, hi] = { all: [10, 22000], low: [10, 250], mid: [250, 2000], high: [2000, 22000] }[band];
  const set = (p, v) => p.setTargetAtTime(v, ctx.currentTime, 0.015);
  chain.hp.forEach((f) => set(f.frequency, lo)); chain.lp.forEach((f) => set(f.frequency, hi));
  const m = { all: [1, 0, 0, 1], center: [0.5, 0.5, 0.5, 0.5], side: [0.5, 0.5, -0.5, -0.5] }[ms];
  ["LL", "LR", "RL", "RR"].forEach((k, i) => set(chain.g[k].gain, m[i]));
}
// 下面几层都没动过时放上一层原来的声音，音质最好；动了某一个细分，就改用下面几层拼起来
function gains() {
  const set = (n, v) => {
    if (!chain || !n.buf) return;
    if (!chain.stem[n.id]) { chain.stem[n.id] = new GainNode(ctx, { gain: v }); chain.stem[n.id].connect(chain.input); }
    chain.stem[n.id].gain.setTargetAtTime(v, ctx.currentTime, 0.012);
  };
  const walk = (n, vol, use, heard) => {
    const kids = under(n), path = solo && (n.id === solo || kids.some((k) => k.id === solo));
    heard ||= n.id === solo;
    const v = n.mute && !path ? 0 : vol * n.vol, split = !n.buf || kids.some((k) => k.mute || k.vol !== 1 || k.id === solo);
    set(n, use && !split && heard ? v : 0);
    n.row.classList.toggle("off", !heard || !v); n.muteBtn.setAttribute("aria-pressed", n.mute);
    n.kids.forEach((k) => walk(stems[k], v, use && split, heard));
  };
  for (const id of STEMS) walk(stems[id], 1, true, !solo);
  $("all").disabled = !solo && !all().some((n) => n.mute);
  marks();
}
function marks() {
  if (!stems) return;
  for (const n of all()) for (const b of [n.play, n.play2]) if (b) setIcon(b, playing && !item && solo === n.id);
  for (const [b, x] of icons) setIcon(b, playing && item === x);
}
function setSolo(id) { solo = id; gains(); draw(); }
// 每一轨的播放键：只听它；再点一下暂停
function playTrack(id) {
  if (playing && solo === id && !item) { stop(); draw(); return; }
  if (item) { item = null; setLoop(null); } // 之前在循环某条音色，换成从头到尾地听
  setSolo(id);
  if (!loop) { // 现在这个位置没声音，就跳到它下一次出声的地方
    const pk = stems[id].peaks, per = dur / pk.length, top = Math.max(...pk), t = Math.max(0, now()), i = Math.floor(t / per), near = Math.ceil(1.5 / per);
    if (!pk.slice(i, i + near).some((v) => v > top * 0.2)) {
      let j = pk.findIndex((v, k) => k >= i && v > top * 0.35);
      if (j < 0) j = pk.findIndex((v) => v > top * 0.35);
      if (j >= 0) seek(Math.max(0, j * per - 0.1));
    }
  }
  if (!playing) play();
}
function playItem(x, id, span) { // span：时间轴上点的那一段，不给就放最清楚的
  if (playing && item === x && !span) { stop(); draw(); return; }
  if (!x.end) { item = null; if (loop) setLoop(null); if (playing) stop(); playTrack(id); item = x; marks(); return; } // 插件带来的分析没有时间点
  item = x; setSolo(id); setLoop(span || [x.start, x.end], true);
}
const now = () => {
  if (!playing) return pos;
  const t = pos + (ctx.currentTime - t0);
  return loop && t >= loop[1] ? loop[0] + ((t - loop[0]) % (loop[1] - loop[0])) : t;
};
function killSources() { for (const n of sources) { n.onended = null; try { n.stop(); } catch (_) {} n.disconnect(); } sources = []; }
function play() {
  if (!stems) return;
  audio.pause(); ctx.resume(); if (!chain) { buildChain(); tools(); }
  gains(); killSources();
  if (pos >= dur - 0.05 || (loop && (pos < loop[0] || pos >= loop[1]))) pos = loop ? loop[0] : 0;
  t0 = ctx.currentTime + 0.03;
  sources = all().filter((x) => x.buf).map(({ id, buf }) => {
    const n = new AudioBufferSourceNode(ctx, { buffer: buf });
    if (loop) { n.loop = true; [n.loopStart, n.loopEnd] = loop; }
    n.connect(chain.stem[id]); n.start(t0, pos); return n;
  });
  sources[0].onended = () => { if (!loop) { stop(); pos = 0; draw(); } };
  playing = true; $("play").textContent = "暂停"; marks(); requestAnimationFrame(tick);
}
function stop() { if (playing) pos = Math.max(0, now()); playing = false; killSources(); $("play").textContent = "播放"; marks(); }
function seek(t) { const was = playing; stop(); pos = Math.max(0, Math.min(dur - 0.01, t)); if (was) play(); draw(); }
function setLoop(l, start) {
  const was = playing; stop();
  loop = l && [Math.max(0, l[0]), Math.min(dur, l[1])];
  $("unloop").disabled = !loop; if (loop) pos = loop[0];
  if (was || start) play(); draw();
}
function tick() { moveHead(); if (playing) requestAnimationFrame(tick); }
// 播放线只有一条，竖着穿过所有轨；底部时间线上的那条和它在同一个位置
function moveHead() {
  const t = Math.max(0, now());
  $("time").textContent = `${fmt(offset + t)} / ${fmt(offset + dur)}`; markSection(offset + t);
  for (const x of document.querySelectorAll(".playhead i")) x.style.left = `${Math.min(1, t / dur) * 100}%`;
}
function draw() {
  if (!stems) return;
  moveHead();
  const W = $("line").clientWidth, step = [1, 2, 5, 10, 15, 30, 60, 120, 300].find((s) => (s / dur) * W >= 60) || 600, ticks = [];
  for (let t = Math.ceil(offset / step) * step - offset; t < dur; t += step) ticks.push(t);
  for (const { cv, pk, color, spans } of lanes) wave(cv, pk, color, dur, { loop, spans, ticks });
  wave($("line"), linePk, "#d8cfc0", dur, { loop, ticks, label: true });
}
function wave(cv, pk, color, total, { loop, hi, spans, ticks = [], label } = {}) {
  const d = devicePixelRatio || 1, W = Math.round(cv.clientWidth * d), H = Math.round(cv.clientHeight * d);
  if (!W) return;
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const g = cv.getContext("2d"), x = (s) => (s / total) * W, top = label ? 16 * d : 0; g.clearRect(0, 0, W, H);
  g.fillStyle = "#ffffff12"; for (const t of ticks) g.fillRect(Math.round(x(t)), 0, d, H);
  if (label) { g.fillStyle = "#a89f91"; g.font = `${11 * d}px system-ui`; g.textBaseline = "top"; for (const t of ticks) if (W - x(t) > 30 * d) g.fillText(fmt(offset + t), x(t) + 4 * d, 1.5 * d); }
  const zone = hi || loop;
  if (zone) { g.fillStyle = "#ffffff1c"; g.fillRect(x(zone[0]), top, x(zone[1]) - x(zone[0]), H); }
  g.fillStyle = color; g.globalAlpha = 0.22;
  for (const [a, b] of spans || []) { g.beginPath(); g.roundRect(x(a), 0, Math.max(3 * d, x(b) - x(a)), H, 4 * d); g.fill(); }
  const step = 3 * d, lit = hi ? [hi] : spans, room = H - top;
  for (let px = 0; px < W; px += step) {
    const v = pk[Math.min(pk.length - 1, Math.floor((px / W) * pk.length))], h = Math.max(d, Math.pow(Math.min(1, v), 0.7) * room * 0.94), s = (px / W) * total;
    g.globalAlpha = !lit ? 0.85 : lit.some(([a, b]) => s >= a && s <= b) ? 1 : hi ? 0.3 : 0.16;
    g.fillRect(px, top + (room - h) / 2, 2 * d, h);
  }
  g.globalAlpha = 1;
}
function dragLoop(cv, click) { // click(秒) 返回 true 表示它已经处理了
  let from = null;
  const at = (e) => { const r = cv.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * dur; };
  cv.onpointerdown = (e) => { from = at(e); cv.setPointerCapture(e.pointerId); };
  cv.onpointerup = (e) => {
    if (from == null) return;
    const b = at(e), a = from; from = null;
    if (Math.abs(b - a) <= 0.4 && click?.(b)) return;
    item = null; // 自己选了位置，不再算在循环那条音色
    if (Math.abs(b - a) > 0.4) setLoop([Math.min(a, b), Math.max(a, b)], true);
    else if (loop && (b < loop[0] || b > loop[1])) { setLoop(null); seek(b); } else seek(b);
  };
  cv.onpointercancel = () => { from = null; };
}

/* ---------- 底部控制 ---------- */
function seg(id, items, set) {
  const box = $(id);
  items.forEach(([v, t, tip], i) => {
    const b = el("button", { textContent: t, title: tip }); b.setAttribute("aria-pressed", i === 0);
    b.onclick = () => { set(v); [...box.children].forEach((x) => x.setAttribute("aria-pressed", x === b)); tools(); };
    box.append(b);
  });
}
seg("band", [["all", "全部", "不过滤"], ["low", "低", "250 Hz 以下：底鼓、贝斯"], ["mid", "中", "250 到 2000 Hz：和弦、人声主体"], ["high", "高", "2000 Hz 以上：镲片、气声、亮的合成器"]], (v) => { band = v; });
seg("ms", [["all", "全部", "正常立体声"], ["center", "中间", "左右一样的声音：主唱、贝斯、Lead"], ["side", "两侧", "左右不一样的声音：铺底、叠加的合成器、混响。单声道的声音会变安静"]], (v) => { ms = v; });
dragLoop($("line"));
$("play").onclick = () => (playing ? (stop(), draw()) : play());
$("all").onclick = () => { for (const n of all()) n.mute = false; if (item) { item = null; setLoop(null); } setSolo(null); };
$("unloop").onclick = () => { const p = now(); item = null; setLoop(null); seek(p); };
addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && e.target.type !== "range")) return;
  if (inBook()) { if (e.code === "Space" && e.target.tagName !== "BUTTON") { e.preventDefault(); book.space(); } return; }
  if (!stems) { if (e.code === "Space" && cur && e.target.tagName !== "BUTTON") { e.preventDefault(); toggleSong(cur); } return; }
  if (e.code === "Space") { e.preventDefault(); $("play").click(); }
  else if (e.key >= "1" && e.key <= "6") playTrack(KEYS[e.key - 1]);
  else if (e.key === "0") $("all").click();
});
/* ---------- 当前歌曲 ---------- */
// o: { t 歌名, a 歌手, p 插件的分析 }
function setSong(o) {
  song = o; songName = `${o.t}${o.a ? ` - ${o.a}` : ""}`; notes = splitAnalysis(o.p);
  document.title = `拆开听：${o.t}`; $("title").textContent = songName;
  $("sub").textContent = "拆分在你自己的电脑上完成。填了 AI Key 时，会把这首歌发给你选的 AI 来写说明。";
}

/* ---------- 本地音乐库：可以有好几个文件夹 ---------- */
let lib = [], roots = []; // roots: { name 显示名, dir 文件夹句柄, items, pending 等浏览器许可 }
let scanning = false;
function libMsg(t) { $("libMsg").textContent = t; }
const saveRoots = () => Lib.kvSet("dirs", roots.filter((r) => r.dir).map((r) => r.dir));
function newRoot(name, dir) { // 重名的加编号，路径才不会混
  let n = name || "音乐";
  for (let i = 2; roots.some((r) => r.name === n); i++) n = `${name} (${i})`;
  const r = { name: n, dir, items: [], pending: false };
  roots.push(r); return r;
}
async function readRoot(r, src = r.dir) {
  libMsg(`正在读「${r.name}」…`);
  try { r.items = await Lib.scan(src, `${r.name}/`, (n, d) => libMsg(d ? `正在读「${r.name}」：${d} / ${n}` : `「${r.name}」里找到 ${n} 首…`)); r.pending = false; r.error = ""; }
  catch (e) { r.items = []; r.error = "读不到，可能被移动了，或硬盘没连上"; }
}
function rebuild() {
  lib = roots.flatMap((r) => r.items).sort((a, b) => a.title.localeCompare(b.title, "zh"));
  const t = Lib.folderTree(lib);
  tree = roots.map((r) => ({ kids: [], count: 0, ...t.find((x) => x.name === r.name), name: r.name, path: `${r.name}/`, root: r }));
  if (roots.length === 1) opened.add(`${roots[0].name}/`);
  if (folder && !tree.some((x) => folder.startsWith(x.path))) folder = "";
  $("libTitle").textContent = lib.length ? `我的本地音乐（${lib.length} 首）` : "我的本地音乐";
  const wait = roots.some((r) => r.pending);
  $("folder").hidden = roots.length > 0 && !wait; $("folder").textContent = wait ? "继续用上次的文件夹" : "选择音乐文件夹";
}
// 一次只读一批，读的时候不让再加
async function withScan(fn) {
  if (scanning) return libMsg("还在读文件夹，读完再加。");
  scanning = true; $("folder").disabled = true;
  try { await fn(); } finally { scanning = false; $("folder").disabled = false; rebuild(); }
}
async function connectPending() {
  await withScan(async () => {
    for (const r of roots.filter((x) => x.pending)) {
      if ((await r.dir.requestPermission({ mode: "read" }).catch(() => "")) === "granted") await readRoot(r);
    }
  });
  afterLoad();
}
function afterLoad() {
  if (song && !mix && lib.length) return matchSong();
  const wasOpen = !$("browser").hidden || !mix;
  showHits(); if (!wasOpen) setLibOpen(false);
  if (roots.some((r) => r.pending)) libMsg("浏览器要你点一下「继续用上次的文件夹」，才能再次读取。弹窗里选「每次访问都允许」，以后就不用点了。");
}
async function addFolder() {
  if (scanning) return libMsg("还在读文件夹，读完再加。");
  if (!window.showDirectoryPicker) return $("folderFiles").click();
  let d;
  try { d = await showDirectoryPicker({ id: "music", startIn: "music", mode: "read" }); }
  catch (e) { if (e.name !== "AbortError") libMsg(`打不开文件夹：${e.message}`); return; }
  for (const r of roots.filter((x) => x.dir)) {
    if (await r.dir.resolve(d).catch(() => null)) return libMsg(`「${d.name}」已经在「${r.name}」里了，不用再加。`);
  }
  for (const r of [...roots]) if (r.dir && await d.resolve(r.dir).catch(() => null)) roots.splice(roots.indexOf(r), 1); // 新加的包含旧的，留大的就行
  await finishAdd(newRoot(d.name, d));
}
async function finishAdd(r, src) {
  await withScan(() => readRoot(r, src));
  await saveRoots();
  if (song && !mix && Lib.findMatches(r.items, song.t, song.a)[0]?.s >= 0.8) return matchSong();
  folder = `${r.name}/`; $("q").value = "";
  showHits(null, r.error ? `「${r.name}」${r.error}。` : r.items.length ? `已添加「${r.name}」，${r.items.length} 首。` : `「${r.name}」里没找到音频文件。`);
}
async function removeRoot(r) {
  if (scanning) return libMsg("还在读文件夹，读完再移除。");
  roots.splice(roots.indexOf(r), 1); await saveRoots(); rebuild();
  if (roots.length) showHits(null, `已从列表移除「${r.name}」，电脑里的文件没有动。`); else { setLibOpen(false); libMsg(`已从列表移除「${r.name}」，电脑里的文件没有动。`); }
}
$("folder").onclick = () => (roots.some((r) => r.pending) ? connectPending() : addFolder());
$("addDir").onclick = addFolder;
$("folderFiles").onchange = (e) => { // 不支持选文件夹句柄的浏览器：能用，但下次要重新选
  const fs = [...e.target.files]; e.target.value = "";
  if (fs.length) finishAdd(newRoot(fs[0].webkitRelativePath.split("/")[0]), fs.map((f) => ({ path: f.webkitRelativePath.split("/").slice(1).join("/"), file: f.name, getFile: async () => f })));
};
// 左边：文件夹
let tree = [], folder = "", shownList = null; // folder 为空是全部；shownList 是「不确定是哪一个」的候选
const opened = new Set();
function renderDirs() {
  const box = $("dirs"), top = box.scrollTop; box.replaceChildren();
  const add = ({ name, path, count, kids, root }, depth) => {
    const on = !shownList && !$("q").value && folder === path;
    const b = el("button", { title: path || name }, el("span", { textContent: name }), el("small", { textContent: root?.pending ? "未连接" : root?.error ? "读不到" : count }));
    b.style.setProperty("--d", depth); b.setAttribute("aria-pressed", on);
    if (kids.length) b.setAttribute("aria-expanded", opened.has(path));
    b.onclick = () => {
      if (root?.pending) return connectPending();
      if (kids.length) { if (on && opened.has(path)) opened.delete(path); else opened.add(path); } // 点一下选中并展开，再点收起
      folder = path; $("q").value = ""; showHits(); box.querySelector("[aria-pressed=true]")?.focus();
    };
    if (root) {
      const x = el("button", { className: "del", textContent: "×", title: `从列表移除「${name}」，不会删除文件` }); x.setAttribute("aria-label", x.title);
      x.onclick = () => removeRoot(root); box.append(el("div", { className: "root" }, b, x));
    } else box.append(b);
    if (kids.length && opened.has(path)) for (const k of kids) add(k, depth + 1);
  };
  add({ name: "全部歌曲", path: "", count: lib.length, kids: [] }, 0);
  for (const k of tree) add(k, 0);
  box.scrollTop = top;
}
// 右边：歌曲。滚到哪加载到哪，封面也是看得见才读
const thumbs = new Map(), artQueue = [];
let artBusy = 0, seen = null;
async function pumpArt() {
  while (artBusy < 4 && artQueue.length) {
    const [x, box] = artQueue.pop(); // 最后滚到的先读
    if (!box.isConnected) continue;
    artBusy++;
    (async () => {
      let url = "";
      try {
        const blob = await Lib.coverBlob(x);
        if (blob) {
          const bmp = await createImageBitmap(blob, { resizeWidth: 96, resizeQuality: "medium" }), c = new OffscreenCanvas(96, 96), s = Math.min(bmp.width, bmp.height);
          c.getContext("2d").drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, 96, 96); bmp.close();
          url = URL.createObjectURL(await c.convertToBlob({ type: "image/jpeg", quality: 0.85 }));
        }
      } catch (_) {} // 图片坏了就显示音符
      thumbs.set(x.path, url); paintArt(box, url);
    })().finally(() => { artBusy--; pumpArt(); });
  }
}
function paintArt(box, url) { if (url) { box.style.backgroundImage = `url(${url})`; box.classList.add("on"); } }
function showHits(list, note) {
  shownList = list || null;
  const box = $("hits"), q = $("q").value.trim();
  let all = list || (q ? Lib.search(lib, q) : folder ? lib.filter((x) => x.path.startsWith(folder)) : lib);
  if (!list && !q && folder) all = all.sort((a, b) => a.path.localeCompare(b.path, "zh", { numeric: true })); // 文件夹里按文件名排，专辑曲序不乱
  libMsg(note || (q ? `找到 ${all.length} 首` : folder ? `${folder.slice(0, -1)}，${all.length} 首` : "点歌名或播放键直接听，点「分析」拆成各种乐器。"));
  setLibOpen(true); renderDirs();
  box.replaceChildren(); box.scrollTop = 0; seen?.disconnect();
  let n = 0;
  const end = el("div", {}); end.style.height = "1px";
  const more = () => {
    for (const x of all.slice(n, n + 80)) {
      const art = el("span", { className: "art" }); art.song = x;
      const open = el("button", { className: "open", title: x.path }, art, el("span", {}, el("b", { textContent: x.title }), el("small", { textContent: x.artist || "未知歌手" })));
      const pl = el("button", { className: "ico" }); pl.onclick = open.onclick = () => { queue = all; toggleSong(x); };
      const an = el("button", { className: "small", textContent: "分析", title: "拆成鼓、人声、吉他、钢琴、其他、贝斯" }); an.onclick = () => analyze(x, !!list);
      const row = el("div", { className: "item" }, open, pl, an); row.song = x;
      markRow(row); end.before(row);
      if (thumbs.has(x.path)) paintArt(art, thumbs.get(x.path)); else seen.observe(art);
    }
    n += 80;
    seen.unobserve(end); if (n < all.length) seen.observe(end);
  };
  seen = new IntersectionObserver((es) => {
    for (const e of es) if (e.isIntersecting) {
      if (e.target === end) more(); else { seen.unobserve(e.target); artQueue.push([e.target.song, e.target]); }
    }
    pumpArt();
  }, { root: box, rootMargin: "300px" });
  box.append(end);
  if (all.length) more(); else end.before(el("p", { className: "dim", textContent: q ? "没有找到，换个词试试。" : "这里没有歌。" }));
}
let openPath = "";
function markRow(r) {
  const on = r.song === cur && !audio.paused;
  r.setAttribute("aria-current", r.song.path === openPath); r.classList.toggle("playing", r.song === cur);
  const b = r.querySelector(".ico"); b.textContent = on ? "❚❚" : "▶"; b.setAttribute("aria-label", `${on ? "暂停" : "播放"}：${r.song.title}`);
}
function markRows() { for (const r of $("hits").querySelectorAll(".item")) markRow(r); }

/* ---------- 直接播放原曲（不用拆） ---------- */
async function toggleSong(x) {
  if (x === cur && audio.src) { if (audio.paused) startAudio(); else audio.pause(); return; }
  cur = x; markRows();
  $("mini").hidden = false; $("miniTitle").textContent = x.title; $("miniArtist").textContent = x.artist || "未知歌手";
  $("miniArt").className = "art"; $("miniArt").style.backgroundImage = "";
  let f;
  try { f = await x.getFile(); } catch (_) { return libMsg("这个文件读不到，可能被移动或删除了。"); }
  if (cur !== x) return; // 又点了别的
  URL.revokeObjectURL(audio.src); audio.src = URL.createObjectURL(f); startAudio();
  if (!thumbs.has(x.path)) artQueue.push([x, $("miniArt")]), pumpArt(); else paintArt($("miniArt"), thumbs.get(x.path));
}
function startAudio() { if (playing) { stop(); draw(); } audio.play().catch(() => {}); } // 不和拆开的各轨一起响
function skip(d) { const i = queue.indexOf(cur); if (queue[i + d]) toggleSong(queue[i + d]); }
audio.onplay = audio.onpause = () => { markRows(); $("miniPlay").textContent = audio.paused ? "▶" : "❚❚"; $("miniPlay").setAttribute("aria-label", audio.paused ? "播放" : "暂停"); };
audio.onended = () => skip(1);
audio.onerror = () => { if (cur) libMsg(`浏览器放不了《${cur.title}》，可能是不支持的格式或加密文件。`); };
audio.ontimeupdate = audio.onloadedmetadata = () => {
  const d = audio.duration || 0; $("miniTime").textContent = `${fmt(audio.currentTime)} / ${fmt(d)}`;
  if (!seeking) $("miniSeek").value = d ? audio.currentTime / d : 0;
};
let seeking = false;
$("miniSeek").oninput = () => { seeking = true; };
$("miniSeek").onchange = () => { seeking = false; if (audio.duration) audio.currentTime = $("miniSeek").value * audio.duration; };
$("miniPlay").onclick = () => cur && toggleSong(cur);
$("prev").onclick = () => { if (audio.currentTime > 3) audio.currentTime = 0; else skip(-1); };
$("next").onclick = () => skip(1);
$("miniOpen").onclick = () => cur && analyze(cur);
// 一个音量管原曲和拆开的各轨
function setVolume(v) {
  volume = v; book.volume(v * v); audio.volume = v * v; // 平方更接近耳朵感觉到的大小
  if (chain) chain.out.gain.setTargetAtTime(v * v, ctx.currentTime, 0.015);
  for (const n of document.querySelectorAll(".volume")) n.value = v;
}
for (const n of document.querySelectorAll(".volume")) { n.oninput = () => setVolume(+n.value); n.onchange = () => { localStorage["stems:vol"] = volume; }; }
setVolume(Math.min(1, Math.max(0, parseFloat(localStorage["stems:vol"] ?? "0.8") || 0)));

function setLibOpen(on) {
  $("browser").hidden = !on || !roots.length; $("toggleLib").hidden = !roots.length || !mix;
  $("toggleLib").textContent = on ? "收起音乐库" : "打开音乐库";
}
$("toggleLib").onclick = () => setLibOpen($("browser").hidden);
$("q").oninput = () => showHits();
// chosen：从「不确定是哪一个」里挑的，就算歌名写法不同也算这首歌
async function openItem(x, chosen) {
  if (busy) return false;
  let f;
  openPath = x.path;
  markRows();
  try { f = await x.getFile(); } catch (_) { return libMsg("这个文件读不到，可能被移动或删除了。刷新网页重新读一次。"); }
  return openFile(f, { ...x, chosen });
}
// 列表里的「分析」：打开并马上开始拆
async function analyze(x, chosen) {
  if (busy) return libMsg("上一首还在拆，拆完再点。");
  if (!(await openItem(x, chosen))) return;
  audio.pause(); $("pick").scrollIntoView({ behavior: "smooth", block: "start" });
  $("go").click();
}
function matchSong() {
  const m = Lib.findMatches(lib, song.t, song.a);
  if (m[0]?.s >= 0.8) { libMsg(`已自动找到：${m[0].item.path}`); openItem(m[0].item, true); }
  else if (m.length) showHits(m.map((x) => x.item), `不确定《${song.t}》是哪一个文件，在对的那首点「分析」：`);
  else showHits(null, `本地音乐里没找到《${song.t}》，可以自己搜。`);
}

/* ---------- 跟着 Spotify 正在播放 ---------- */
let lastPlaying = null;
async function follow() {
  if (!Sp.connected() || busy || document.hidden) return;
  try {
    const n = await Sp.nowPlaying(), key = n && `${n.title}|${n.artist}`;
    if (!n || key === lastPlaying) return;
    lastPlaying = key;
    if (!song) return loadPlaying(n);
    if (Lib.norm(n.title) === Lib.norm(song.t)) { $("nowMsg").hidden = true; return; }
    const b = el("button", { className: "small", textContent: "换成这首" }); b.onclick = () => loadPlaying(n);
    $("nowMsg").replaceChildren(`Spotify 正在放：${n.title} - ${n.artist} `, b); $("nowMsg").hidden = false;
  } catch (e) { libMsg(e.message); spUi(); }
}
function loadPlaying(n) {
  if (busy) return;
  $("nowMsg").hidden = true;
  stop(); mix = stems = desc = null; aiRun = null; showSections(); $("pick").hidden = $("result").hidden = $("dock").hidden = true; drop.hidden = false;
  setSong({ t: n.title, a: n.artist });
  if (lib.length) matchSong();
}
function spUi() { $("spOn").hidden = !Sp.connected(); $("spOff").hidden = Sp.connected(); }
$("redir").textContent = Sp.redirectUri(); $("cid").value = Sp.clientId();
$("copyRedir").onclick = () => navigator.clipboard.writeText(Sp.redirectUri()).then(() => { $("copyRedir").textContent = "已复制"; });
$("spLogin").onclick = () => { const id = $("cid").value.trim(); if (/^[0-9a-f]{32}$/i.test(id)) Sp.login(id); else { $("cid").focus(); showErr("Client ID 应该是 32 位的字母和数字"); } };
$("spOut").onclick = () => { Sp.disconnect(); spUi(); };

addEventListener("resize", () => { if (mix) drawPick(); draw(); if (inBook()) book.paint(); });

/* ---------- AI 设置 ---------- */
const store = JSON.parse(localStorage["stems:ai"] || "{}");
for (const [k, v] of Object.entries(PROVIDERS)) $("prov").append(el("option", { value: k, textContent: `${v.name} · ${v.model}` }));
$("prov").value = PROVIDERS[store.prov] ? store.prov : "openai"; // 用户实测它判断乐器最准
$("key").value = store[$("prov").value] || "";
$("prov").onchange = () => { store.prov = $("prov").value; $("key").value = store[store.prov] || ""; localStorage["stems:ai"] = JSON.stringify(store); aiChanged(); };
$("key").onchange = () => { store[$("prov").value] = $("key").value.trim(); localStorage["stems:ai"] = JSON.stringify(store); aiChanged(); };
// 歌已经在拆或拆好了，填上 Key 就马上开始写说明
function aiChanged() { keyUi(); $("aiGo").hidden = !$("key").value.trim(); if (stems || busy) runAi(); }
keyUi();

/* ---------- 启动 ---------- */
addEventListener("hashchange", () => { if (!busy) location.reload(); });
try { if (await Sp.finishLogin()) libMsg("已连接 Spotify。"); } catch (e) { showErr(e.message); $("spBox").open = true; }
spUi();
const given = decodeSong(location.hash);
if (given?.t) setSong({ t: String(given.t), a: String(given.a || ""), p: given.p });
await setupThreads();
const old = await Lib.kvGet("dir"), dirs = (await Lib.kvGet("dirs")) || (old ? [old] : []); // dir 是只能选一个文件夹时存的
if (dirs.length) {
  await withScan(async () => {
    for (const d of dirs) {
      const r = newRoot(d.name, d);
      if ((await d.queryPermission({ mode: "read" })) === "granted") await readRoot(r); else r.pending = true;
    }
  });
  afterLoad();
}
follow(); setInterval(follow, 6000);
