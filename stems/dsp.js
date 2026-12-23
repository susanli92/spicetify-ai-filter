// 纯计算部分：切块、叠加、找最清楚的一段、WAV 编码、解析插件带来的分析。不碰页面，方便测试。
export const SR = 44100;
export const SEG = 343980; // 模型固定吃 7.8 秒
export const OVERLAP = SEG / 4;
export const STRIDE = SEG - OVERLAP;
export const STEMS = ["drums", "bass", "other", "vocals", "guitar", "piano"]; // 模型输出的顺序

export const chunkCount = (len) => (len <= SEG ? 1 : Math.ceil((len - SEG) / STRIDE) + 1);

// 取第 i 块，拼成 [左声道…, 右声道…]，不够长的补零
export function makeChunk(L, R, i) {
  const out = new Float32Array(SEG * 2);
  const s = i * STRIDE;
  out.set(L.subarray(s, s + SEG), 0);
  out.set(R.subarray(s, s + SEG), SEG);
  return out;
}

// 把模型输出叠回整段。相邻两块的淡入 + 淡出正好等于 1，首尾不淡，所以不用再除权重。
export function addChunk(dest, data, i, n) {
  const start = i * STRIDE;
  const len = Math.min(SEG, dest[0][0].length - start);
  for (let s = 0; s < dest.length; s++) {
    for (let c = 0; c < 2; c++) {
      const out = dest[s][c], off = (s * 2 + c) * SEG;
      for (let k = 0; k < len; k++) {
        let w = 1;
        if (i > 0 && k < OVERLAP) w = k / OVERLAP;
        else if (i < n - 1 && k >= STRIDE) w = 1 - (k - STRIDE) / OVERLAP;
        out[start + k] += data[off + k] * w;
      }
    }
  }
}

export function rms(L, R, from = 0, to = L.length) {
  let e = 0, n = 0;
  for (let i = from; i < to; i += 3) { e += L[i] * L[i] + R[i] * R[i]; n += 2; }
  return Math.sqrt(e / Math.max(1, n));
}

// 能量最大的一段（秒）
export function loudestWindow(L, R, seconds, rate = SR) {
  const total = L.length / rate;
  if (total <= seconds) return [0, total];
  const hop = Math.round(rate / 4), bins = [];
  for (let s = 0; s + hop <= L.length; s += hop) { const v = rms(L, R, s, s + hop); bins.push(v * v); }
  const w = Math.max(1, Math.round(seconds * 4));
  let sum = 0, best = -1, at = 0;
  for (let i = 0; i < bins.length; i++) {
    sum += bins[i];
    if (i >= w) sum -= bins[i - w];
    if (i >= w - 1 && sum > best + 1e-12) { best = sum; at = i - w + 1; }
  }
  const start = Math.min(at / 4, total - seconds);
  return [start, start + seconds];
}

export function peaks(L, R, n) {
  const out = new Float32Array(n), step = L.length / n;
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * step), b = Math.max(a + 1, Math.floor((i + 1) * step));
    const inc = Math.max(1, Math.floor((b - a) / 200));
    let m = 0;
    for (let k = a; k < b; k += inc) m = Math.max(m, Math.abs(L[k]), Math.abs(R[k]));
    out[i] = m;
  }
  return out;
}

export function encodeWav(channels, rate) {
  const n = channels[0].length, ch = channels.length;
  const buf = new ArrayBuffer(44 + n * ch * 2), v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); v.setUint32(4, 36 + n * ch * 2, true); str(8, "WAVEfmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * ch * 2, true);
  v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true);
  str(36, "data"); v.setUint32(40, n * ch * 2, true);
  const pcm = new Int16Array(buf, 44);
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) {
    pcm[i * ch + c] = Math.max(-1, Math.min(1, channels[c][i])) * 32767;
  }
  return buf;
}

// 插件用 #s=<base64url(JSON)> 把歌名和分析带过来
export function decodeSong(hash) {
  const m = String(hash || "").match(/[#&]s=([A-Za-z0-9_-]+)/);
  if (!m) return null;
  try {
    const bin = atob(m[1].replace(/-/g, "+").replace(/_/g, "/"));
    const o = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
    return o && typeof o === "object" ? o : null;
  } catch (_) { return null; }
}

// 把插件「音色乐器分析」的文字分到各轨：吉他、钢琴单独挑出来，Lead / Chord / Pad / FX 剩下的归「其他」
export function splitAnalysis(md) {
  const out = Object.fromEntries(STEMS.map((s) => [s, []]));
  let cat = "";
  for (const raw of String(md || "").split(/\r?\n/)) {
    const h = raw.match(/^\s*#{1,6}\s*(.+)$/);
    if (h) { cat = h[1].replace(/[（(].*$/, "").trim(); continue; }
    const li = raw.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (!li || !cat || /没听到/.test(li[1])) continue;
    const text = li[1].replace(/\*\*/g, "").trim();
    const name = (li[1].match(/\*\*(.+?)\*\*/) || [, text.split(/[：:]/)[0]])[1];
    let stem = "other";
    if (/^鼓|drum/i.test(cat)) stem = "drums";
    else if (/^人声|vocal/i.test(cat)) stem = "vocals";
    else if (/^(bass|贝斯)/i.test(cat)) stem = "bass";
    else if (/吉他|guitar/i.test(name)) stem = "guitar";
    else if (/钢琴|电钢|piano|rhodes|wurlitzer/i.test(name)) stem = "piano";
    out[stem].push({ cat, text });
  }
  return out;
}

// 一条音色归到哪一类（group）、点播放时放哪一轨（track）。category 可能是 AI 写的，也可能是插件分析的标题
export function placeSound(root, category, name) {
  const cat = String(category || ""), t = `${cat} ${name || ""}`, is = (re) => re.test(t);
  if (root === "drums") {
    let track = "drums";
    if (is(/闭镲|closed|沙锤|shaker/i)) track = "hatShort";
    else if (is(/开镲|open.?hat|half.?open|吊镲|叮叮镲|crash|ride|splash|china/i)) track = "hatLong";
    else if (is(/镲|hi.?hat|cymbal/i)) track = "cym";
    else if (is(/军鼓|拍手|snare|clap|rim/i)) track = "snare";
    else if (is(/通鼓|嗵鼓|\btoms?\b/i)) track = "toms";
    else if (is(/底鼓|kick|808/i)) track = "kick";
    return { group: "drums", track };
  }
  if (root === "vocals") return { group: "vocals", track: is(/和声|harmon|backing/i) ? "back" : is(/叠唱|double/i) ? "vocals" : is(/主唱|lead/i) ? "lead" : "vocals" };
  if (root === "bass") return { group: "bass", track: root };
  const group = /lead/i.test(cat) ? "lead" : /pad/i.test(cat) ? "pad" : /^fx/i.test(cat) ? "fx" : /^bass/i.test(cat) ? "bass" : /chord/i.test(cat) || root !== "other" ? "chord" : "rest";
  return { group, track: root };
}
