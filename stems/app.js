import { SR, STEMS, chunkCount, makeChunk, addChunk, rms, loudestWindow, peaks, encodeWav, decodeSong, splitAnalysis } from "./dsp.js";
import * as Lib from "./library.js";
import * as Sp from "./spotify.js";
import { PROVIDERS, describeStem } from "./ai.js";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const SHOW = [ // 页面上的顺序
  ["drums", "鼓", "#f2785c"], ["vocals", "人声", "#f2b35a"], ["guitar", "吉他", "#a9c95f"],
  ["piano", "钢琴", "#5fc9b0"], ["other", "其他", "#7fa8f0"], ["bass", "贝斯", "#c48be8"],
];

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

let song = null, notes = splitAnalysis(""), songName = ""; // 正在看的歌
const audio = new Audio(); // 放原曲用
let cur = null, queue = [], volume = 0.8;
let ctx = null, mix = null, pick = [0, 0], busy = false;
let worker = null, waiting = null;
let stems = null, offset = 0, dur = 0; // 拆出来的 6 轨；offset 是它在原曲里的开始时间
let sources = [], playing = false, t0 = 0, pos = 0, loop = null, solo = null, chain = null;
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
    stop(); stems = null; $("tracks").hidden = $("dock").hidden = true;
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
  $("range").textContent = pick[1] - pick[0] >= mix.dur - 0.1 ? "整首都拆，时间和内存会用得比较多" : `拆 ${fmt(pick[0])} 到 ${fmt(pick[1])}，点波形可以换位置`;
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
    worker = new Worker("worker.js", { type: "module" });
    worker.onmessage = ({ data: m }) => {
      if (m.type === "download") stage(`第一次用要下载模型：${Math.round(m.got / 1e6)} / ${Math.round(m.total / 1e6)} MB，以后不用再下`, m.got / m.total);
      else if (m.type === "stage") stage(m.text);
      else if (m.type === "error") { const w = waiting; waiting = null; w?.reject(new Error(m.message)); }
      else {
        if (m.type === "ready") backend = m.backend;
        if (waiting?.want === m.type) { const w = waiting; waiting = null; w.resolve(m); }
      }
    };
    worker.onerror = () => { worker = null; const w = waiting; waiting = null; w?.reject(new Error("分离程序没能启动，检查网络后再试")); };
  }
  return new Promise((resolve, reject) => { waiting = { resolve, reject, want: msg.type === "init" ? "ready" : "result" }; worker.postMessage(msg, transfer); });
}
$("go").onclick = async () => {
  if (busy) return;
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
    stage(`正在拆，${backend === "webgpu" ? "用显卡加速" : "用处理器，会慢一些"}…`, 0);
    for (let i = 0; i < n; i++) {
      const c = makeChunk(L, R, i);
      const { data } = await ask({ type: "run", i, mix: c }, []);
      addChunk(dest, data, i, n);
      const left = Math.ceil(((performance.now() - began) / (i + 1)) * (n - i - 1) / 1000);
      stage(`正在拆（${backend === "webgpu" ? "显卡加速" : "处理器"}），${i + 1} / ${n}${left ? `，大约还要 ${left > 90 ? `${Math.ceil(left / 60)} 分钟` : `${left} 秒`}` : ""}`, (i + 1) / n);
    }
    const ref = rms(L, R) || 1e-9;
    stems = {}; offset = pick[0]; dur = L.length / SR; pos = 0; loop = null; solo = null;
    STEMS.forEach((s, i) => {
      const [l, r] = dest[i];
      stems[s] = { buf: bufs[i], L: l, R: r, peaks: peaks(l, r, 700), quiet: rms(l, r) / ref < 0.03, vol: 1, mute: false, sounds: null };
    });
    stage(`拆好了，用了 ${Math.round((performance.now() - began) / 1000)} 秒`, 1);
    buildTracks();
  } catch (e) { showErr(`没拆成功：${e.message}`); $("prog").hidden = true; }
  finally { busy = false; for (const id of ["go", "len", "other"]) $(id).disabled = false; }
};

/* ---------- 各轨 ---------- */
function buildTracks() {
  const box = $("tracks"); box.replaceChildren(); box.hidden = $("dock").hidden = false;
  SHOW.forEach(([id, name, color], k) => {
    const s = stems[id];
    s.name = name; s.color = color;
    s.row = el("div", { className: "track" }); s.row.style.setProperty("--c", color);
    s.soloBtn = el("button", { className: "solo", title: `只听${name}（按 ${k + 1}）` }, name, el("kbd", { textContent: k + 1 }));
    s.soloBtn.onclick = () => setSolo(solo === id ? null : id, true);
    s.cv = el("canvas", { title: "点一下跳到这里，拖动选一段循环" });
    dragLoop(s.cv);
    const vol = el("input", { type: "range", min: 0, max: 1.5, step: 0.01, value: 1 }); vol.setAttribute("aria-label", `${name}音量`);
    vol.oninput = () => { s.vol = +vol.value; gains(); };
    s.muteBtn = el("button", { textContent: "静音" }); s.muteBtn.onclick = () => { s.mute = !s.mute; gains(); };
    const save = el("button", { textContent: "下载" }); save.onclick = () => download(id);
    s.list = el("ul");
    const best = el("button", { className: "small", textContent: "循环最清楚的 8 秒" });
    best.onclick = () => { const w = loudestWindow(s.L, s.R, 8); setSolo(id); setLoop(w, true); };
    s.aiBtn = el("button", { className: "small", textContent: "让 AI 讲讲这一轨" }); s.aiBtn.onclick = () => runAi(id);
    s.msg = el("span", { className: "small dim" });
    if (s.quiet) s.msg.textContent = `这段里几乎没有${name}，听到的多半是漏过来的声音`;
    s.row.append(el("div", { className: "top" }, s.soloBtn, s.cv, el("div", { className: "ctl" }, vol, s.muteBtn, save)),
      el("div", { className: "more" }, el("div", { className: "row" }, best, s.aiBtn, s.msg), s.list));
    box.append(s.row); renderSounds(id);
  });
  gains(); draw(); $("pick").scrollIntoView({ behavior: "smooth", block: "start" });
}
function renderSounds(id) {
  const s = stems[id], ul = s.list; ul.replaceChildren();
  if (s.sounds) {
    for (const x of s.sounds) {
      const b = el("button", { className: "seek", textContent: `${fmt(offset + x.start)} 听`, title: "循环播放这一小段" });
      b.onclick = () => { setSolo(id); setLoop([x.start, x.end], true); };
      ul.append(el("li", {}, b, el("span", { className: "cat", textContent: x.category }), el("b", { textContent: x.name }), x.listen ? `：${x.listen}` : ""));
    }
  } else for (const x of notes[id]) ul.append(el("li", {}, el("span", { className: "cat", textContent: x.cat }), x.text));
}
async function runAi(id) {
  const s = stems[id], prov = $("prov").value, key = $("key").value.trim();
  if (!key) { $("aiBox").open = true; $("key").focus(); s.msg.textContent = "先在下面填一个 API Key"; return; }
  s.aiBtn.disabled = true; s.msg.textContent = `${PROVIDERS[prov].name}正在听…`;
  const mine = stems;
  try {
    const [a, b] = loudestWindow(s.L, s.R, 30), i0 = Math.floor(a * SR), n = Math.floor(((b - a) * SR) / 2);
    const m = [new Float32Array(n), new Float32Array(n)]; // 降到 22.05 kHz，省流量
    [s.L, s.R].forEach((ch, c) => { for (let k = 0; k < n; k++) m[c][k] = (ch[i0 + 2 * k] + (ch[i0 + 2 * k + 1] ?? 0)) / 2; });
    const wavB64 = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(",")[1]); r.onerror = no; r.readAsDataURL(new Blob([encodeWav(m, SR / 2)])); });
    const list = await describeStem({ provider: prov, key, stem: id, song: songName, wavB64, seconds: b - a });
    if (mine !== stems) return;
    s.sounds = list.map((x) => {
      const st = Math.max(0, Math.min(b - a - 1, x.start));
      return { ...x, start: a + st, end: a + Math.min(b - a, Math.max(x.end, st + 2)) };
    });
    s.msg.textContent = list.length ? "时间点是 AI 估的，可能差一两秒" : "AI 没在这一轨听到明显的乐器";
    renderSounds(id);
  } catch (e) { s.msg.textContent = `没成功：${e.message}`; }
  finally { s.aiBtn.disabled = false; }
}
function download(id) {
  const s = stems[id], a = el("a", { download: `${(song?.t || mix.name).replace(/[\\/:*?"<>|]/g, "_")} - ${s.name}.wav`, href: URL.createObjectURL(new Blob([encodeWav([s.L, s.R], SR)], { type: "audio/wav" })) });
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
  for (const s of STEMS) { chain.stem[s] = G(1); chain.stem[s].connect(input); }
}
function tools() {
  if (!chain) return;
  const [lo, hi] = { all: [10, 22000], low: [10, 250], mid: [250, 2000], high: [2000, 22000] }[band];
  const set = (p, v) => p.setTargetAtTime(v, ctx.currentTime, 0.015);
  chain.hp.forEach((f) => set(f.frequency, lo)); chain.lp.forEach((f) => set(f.frequency, hi));
  const m = { all: [1, 0, 0, 1], center: [0.5, 0.5, 0.5, 0.5], side: [0.5, 0.5, -0.5, -0.5] }[ms];
  ["LL", "LR", "RL", "RR"].forEach((k, i) => set(chain.g[k].gain, m[i]));
}
function gains() {
  for (const id of STEMS) {
    const s = stems[id], on = solo ? solo === id : !s.mute;
    if (chain) chain.stem[id].gain.setTargetAtTime(on ? s.vol : 0, ctx.currentTime, 0.012);
    s.row.classList.toggle("off", !on);
    s.soloBtn.setAttribute("aria-pressed", solo === id); s.muteBtn.setAttribute("aria-pressed", s.mute);
  }
  $("all").disabled = !solo && !STEMS.some((x) => stems[x].mute);
}
function setSolo(id, start) { solo = id; gains(); if (start && id && !playing) play(); draw(); }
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
  sources = STEMS.map((id) => {
    const n = new AudioBufferSourceNode(ctx, { buffer: stems[id].buf });
    if (loop) { n.loop = true; [n.loopStart, n.loopEnd] = loop; }
    n.connect(chain.stem[id]); n.start(t0, pos); return n;
  });
  sources[0].onended = () => { if (!loop) { stop(); pos = 0; draw(); } };
  playing = true; $("play").textContent = "暂停"; requestAnimationFrame(tick);
}
function stop() { if (playing) pos = Math.max(0, now()); playing = false; killSources(); $("play").textContent = "播放"; }
function seek(t) { const was = playing; stop(); pos = Math.max(0, Math.min(dur - 0.01, t)); if (was) play(); draw(); }
function setLoop(l, start) {
  const was = playing; stop();
  loop = l && [Math.max(0, l[0]), Math.min(dur, l[1])];
  $("unloop").disabled = !loop; if (loop) pos = loop[0];
  if (was || start) play(); draw();
}
function tick() { draw(); if (playing) requestAnimationFrame(tick); }
function draw() {
  if (!stems) return;
  const t = Math.max(0, now());
  $("time").textContent = `${fmt(offset + t)} / ${fmt(offset + dur)}`;
  for (const id of STEMS) wave(stems[id].cv, stems[id].peaks, stems[id].color, dur, { at: t, loop });
}
function wave(cv, pk, color, total, { at, loop, hi } = {}) {
  const d = devicePixelRatio || 1, W = Math.round(cv.clientWidth * d), H = Math.round(cv.clientHeight * d);
  if (!W) return;
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const g = cv.getContext("2d"), x = (s) => (s / total) * W; g.clearRect(0, 0, W, H);
  const zone = hi || loop;
  if (zone) { g.fillStyle = "#ffffff14"; g.fillRect(x(zone[0]), 0, x(zone[1]) - x(zone[0]), H); }
  const step = 3 * d;
  for (let px = 0; px < W; px += step) {
    const v = pk[Math.min(pk.length - 1, Math.floor((px / W) * pk.length))], h = Math.max(d, Math.pow(Math.min(1, v), 0.7) * H * 0.94), s = (px / W) * total;
    g.globalAlpha = hi ? (s >= hi[0] && s <= hi[1] ? 1 : 0.3) : s <= at ? 1 : 0.5;
    g.fillStyle = color; g.fillRect(px, (H - h) / 2, 2 * d, h);
  }
  g.globalAlpha = 1;
  if (at != null) { g.fillStyle = "#f3ede3"; g.fillRect(x(at), 0, 1.5 * d, H); }
}
function dragLoop(cv) {
  let from = null;
  const at = (e) => { const r = cv.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * dur; };
  cv.onpointerdown = (e) => { from = at(e); cv.setPointerCapture(e.pointerId); };
  cv.onpointerup = (e) => {
    if (from == null) return;
    const b = at(e), a = from; from = null;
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
$("play").onclick = () => (playing ? (stop(), draw()) : play());
$("all").onclick = () => { for (const s of STEMS) stems[s].mute = false; setSolo(null); };
$("unloop").onclick = () => { const p = now(); setLoop(null); seek(p); };
addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && e.target.type !== "range")) return;
  if (!stems) { if (e.code === "Space" && cur && e.target.tagName !== "BUTTON") { e.preventDefault(); toggleSong(cur); } return; }
  if (e.code === "Space") { e.preventDefault(); $("play").click(); }
  else if (e.key >= "1" && e.key <= "6") { const id = SHOW[e.key - 1][0]; setSolo(solo === id ? null : id, true); }
  else if (e.key === "0") $("all").click();
});
/* ---------- 当前歌曲 ---------- */
// o: { t 歌名, a 歌手, p 插件的分析 }
function setSong(o) {
  song = o; songName = `${o.t}${o.a ? ` - ${o.a}` : ""}`; notes = splitAnalysis(o.p);
  document.title = `拆开听：${o.t}`; $("title").textContent = songName;
  $("sub").textContent = "音频用的是你电脑里的文件，只在本机处理，不会上传。";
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
  volume = v; audio.volume = v * v; // 平方更接近耳朵感觉到的大小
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
  stop(); mix = stems = null; $("pick").hidden = $("tracks").hidden = $("dock").hidden = true; drop.hidden = false;
  setSong({ t: n.title, a: n.artist });
  if (lib.length) matchSong();
}
function spUi() { $("spOn").hidden = !Sp.connected(); $("spOff").hidden = Sp.connected(); }
$("redir").textContent = Sp.redirectUri(); $("cid").value = Sp.clientId();
$("copyRedir").onclick = () => navigator.clipboard.writeText(Sp.redirectUri()).then(() => { $("copyRedir").textContent = "已复制"; });
$("spLogin").onclick = () => { const id = $("cid").value.trim(); if (/^[0-9a-f]{32}$/i.test(id)) Sp.login(id); else { $("cid").focus(); showErr("Client ID 应该是 32 位的字母和数字"); } };
$("spOut").onclick = () => { Sp.disconnect(); spUi(); };

addEventListener("resize", () => { if (mix) drawPick(); draw(); });

/* ---------- AI 设置 ---------- */
const store = JSON.parse(localStorage["stems:ai"] || "{}");
for (const [k, v] of Object.entries(PROVIDERS)) $("prov").append(el("option", { value: k, textContent: `${v.name} · ${v.model}` }));
$("prov").value = PROVIDERS[store.prov] ? store.prov : "gemini";
$("key").value = store[$("prov").value] || "";
$("prov").onchange = () => { store.prov = $("prov").value; $("key").value = store[store.prov] || ""; localStorage["stems:ai"] = JSON.stringify(store); };
$("key").onchange = () => { store[$("prov").value] = $("key").value.trim(); localStorage["stems:ai"] = JSON.stringify(store); };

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
