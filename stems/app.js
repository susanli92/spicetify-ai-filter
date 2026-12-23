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
// 有显卡加速就不装，因为那些响应头会让 Spotify 播放器登录不了。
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
  item ||= { ...Lib.fromName(f.name), path: f.name, file: f.name, chosen: !mix };
  try {
    ctx ||= new AudioContext({ sampleRate: SR });
    const b = await ctx.decodeAudioData(await f.arrayBuffer());
    const L = b.getChannelData(0), R = b.numberOfChannels > 1 ? b.getChannelData(1) : L;
    stop(); stems = null; $("tracks").hidden = $("dock").hidden = true;
    mix = { L, R, dur: L.length / SR, name: f.name.replace(/\.[^.]+$/, ""), peaks: peaks(L, R, 900) };
  } catch (_) { showErr("这个文件打不开。请换成 mp3、flac、wav 或 m4a；从音乐 App 缓存里拿到的加密文件不能用。"); return; }
  $("fname").textContent = f.name; drop.hidden = $("hits").hidden = true; $("pick").hidden = false; $("prog").hidden = true;
  if (!song || Lib.score(item, song.t, song.a) < 0.4 && !item.chosen) setSong({ t: item.title, a: item.artist }); // 换成了别的歌
  setLen();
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
  gains(); draw();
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
  mg.connect(ctx.destination);
  chain = { input, hp: [hp, hp2], lp: [lp, lp2], g, stem: {} };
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
  ctx.resume(); if (!chain) { buildChain(); tools(); }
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
  if (!stems || e.ctrlKey || e.metaKey || e.altKey || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
  if (e.code === "Space") { e.preventDefault(); $("play").click(); }
  else if (e.key >= "1" && e.key <= "6") { const id = SHOW[e.key - 1][0]; setSolo(solo === id ? null : id, true); }
  else if (e.key === "0") $("all").click();
});
/* ---------- 当前歌曲：封面、播放器、分析 ---------- */
let songNo = 0;
// o: { t 歌名, a 歌手, p 插件的分析, id Spotify 歌曲 ID, cover }
async function setSong(o) {
  const no = ++songNo;
  song = o; songName = `${o.t}${o.a ? ` - ${o.a}` : ""}`; notes = splitAnalysis(o.p);
  document.title = `拆开听：${o.t}`; $("title").textContent = songName;
  $("sub").textContent = "音频用的是你电脑里的文件，只在本机处理，不会上传。封面和播放器来自 Spotify。";
  $("song").hidden = true;
  if (!o.id && Sp.connected()) {
    try {
      const hit = (await Sp.searchTracks(o.t, o.a)).find((x) => Lib.score({ title: x.title, artist: x.artist, file: x.title, path: "" }, o.t, o.a) >= (o.a ? 0.8 : 0.6));
      if (hit) { o.id = hit.id; o.cover = hit.cover; }
    } catch (e) { libMsg(e.message); }
  }
  if (no !== songNo) return;
  const box = $("player"); box.replaceChildren(); $("song").hidden = false; $("coverLink").hidden = true;
  const url = o.id ? `https://open.spotify.com/track/${o.id}` : `https://open.spotify.com/search/${encodeURIComponent(songName)}`;
  if (o.id) {
    const f = el("iframe", { title: "Spotify 播放器", allow: "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" });
    if (window.crossOriginIsolated) f.credentialless = true;
    f.src = `https://open.spotify.com/embed/track/${o.id}`; box.append(f);
  }
  box.append(el("a", { href: url, target: "_blank", rel: "noopener", className: "small", textContent: o.id ? "在 Spotify 打开" : "在 Spotify 搜这首歌" }));
  if (o.id && !o.cover) o.cover = await Sp.coverOf(o.id);
  if (no === songNo && o.id && /^https:/.test(o.cover)) { $("coverLink").href = url; $("cover").src = o.cover; $("coverLink").hidden = false; }
}

/* ---------- 本地音乐库 ---------- */
let lib = [], limit = 60, pendingDir = null;
function libMsg(t) { $("libMsg").textContent = t; }
async function useSource(src) {
  $("folder").disabled = true; libMsg("正在找歌…");
  try {
    lib = await Lib.scan(src, (n, d) => libMsg(d ? `正在读歌名：${d} / ${n}` : `找到 ${n} 首…`));
    $("q").hidden = !lib.length; $("folder").textContent = "换文件夹"; $("folder").className = "";
    $("libTitle").textContent = `我的本地音乐（${lib.length} 首）`;
    libMsg(lib.length ? "点一首就打开。" : "这个文件夹里没找到音频文件，换一个试试。");
    if (song && !mix) matchSong(); else if (!mix) showHits();
  } catch (e) { libMsg(`读不了这个文件夹：${e.message}`); }
  finally { $("folder").disabled = false; }
}
$("folder").onclick = async () => {
  if (busy) return;
  if (pendingDir) { // 上次选过，浏览器要再点一次确认
    const d = pendingDir; pendingDir = null;
    if ((await d.requestPermission({ mode: "read" }).catch(() => "")) === "granted") return useSource(d);
    $("folder").textContent = "选择音乐文件夹"; return libMsg("没有得到读取许可，可以重新选文件夹。");
  }
  if (!window.showDirectoryPicker) return $("folderFiles").click();
  let d;
  try { d = await showDirectoryPicker({ id: "music", startIn: "music", mode: "read" }); }
  catch (e) { if (e.name !== "AbortError") libMsg(`打不开文件夹：${e.message}`); return; }
  await Lib.kvSet("dir", d); useSource(d);
};
$("folderFiles").onchange = (e) => useSource([...e.target.files].filter((f) => Lib.isAudio(f.name)).map((f) => ({ path: f.webkitRelativePath, file: f.name, getFile: async () => f })));
function showHits(list, note) {
  const box = $("hits"), all = list || Lib.search(lib, $("q").value); box.replaceChildren(); box.hidden = !lib.length;
  if (note) libMsg(note);
  for (const x of all.slice(0, limit)) {
    const b = el("button", { title: x.path }, el("b", { textContent: x.title }), el("span", { className: "dim small", textContent: x.artist }), el("span", { className: "dim small", textContent: x.path.split("/").slice(0, -1).join("/") }));
    b.onclick = () => openItem(x, !!list); box.append(b);
  }
  if (all.length > limit) { const m = el("button", { className: "dim", textContent: `还有 ${all.length - limit} 首，再显示一些` }); m.onclick = () => { limit += 200; showHits(list); }; box.append(m); }
  if (!all.length) box.append(el("p", { className: "dim", textContent: "没有找到，换个词试试。" }));
}
$("q").oninput = () => { limit = 60; showHits(); libMsg("点一首就打开。"); };
$("q").onfocus = () => { if ($("hits").hidden) showHits(); };
// chosen：从「不确定是哪一个」里挑的，就算歌名写法不同也算这首歌
async function openItem(x, chosen) {
  if (busy) return;
  let f;
  try { f = await x.getFile(); } catch (_) { return libMsg("这个文件读不到，可能被移动或删除了。点「换文件夹」重新读一次。"); }
  openFile(f, { ...x, chosen });
}
function matchSong() {
  const m = Lib.findMatches(lib, song.t, song.a);
  if (m[0]?.s >= 0.8) { libMsg(`已自动找到：${m[0].item.path}`); openItem(m[0].item, true); }
  else if (m.length) showHits(m.map((x) => x.item), `不确定《${song.t}》是哪一个文件，点一下选对的：`);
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
  setSong({ t: n.title, a: n.artist, id: n.id, cover: n.cover });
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
if (given?.t) setSong({ t: String(given.t), a: String(given.a || ""), p: given.p, id: Sp.trackId(given.u) });
await setupThreads();
const dir = await Lib.kvGet("dir");
if (dir) {
  if ((await dir.queryPermission({ mode: "read" })) === "granted") useSource(dir);
  else { pendingDir = dir; $("folder").textContent = `继续用「${dir.name}」`; libMsg("浏览器要你点一下，才能再次读取上次的音乐文件夹。弹窗里选「每次访问都允许」，以后就不用点了。"); }
}
follow(); setInterval(follow, 6000);
