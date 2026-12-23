// 二次拆分：频谱变换，以及把「鼓」和「人声」再拆细的两个模型怎么喂数据。不碰页面，也不直接依赖推理库，方便测试。

// n 是 2 的幂，或 5 × 2 的幂（人声模型用 5120）
export function makeFFT(n) {
  if (n % 5 === 0) return fft5(n);
  const rev = new Uint32Array(n), cos = new Float64Array(n / 2), sin = new Float64Array(n / 2), bits = Math.log2(n);
  for (let i = 0; i < n; i++) rev[i] = (rev[i >> 1] >> 1) | ((i & 1) << (bits - 1));
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / n); sin[i] = -Math.sin((2 * Math.PI * i) / n); }
  return (re, im) => {
    for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let size = 2; size <= n; size *= 2) {
      const half = size / 2, step = n / size;
      for (let s = 0; s < n; s += size) for (let k = 0; k < half; k++) {
        const a = s + k, b = a + half, c = cos[k * step], d = sin[k * step];
        const x = re[b] * c - im[b] * d, y = re[b] * d + im[b] * c;
        re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
      }
    }
  };
}
function fft5(n) {
  const m = n / 5, sub = makeFFT(m), R = [], I = [];
  for (let j = 0; j < 5; j++) { R.push(new Float64Array(m)); I.push(new Float64Array(m)); }
  const cos = new Float64Array(n), sin = new Float64Array(n);
  for (let i = 0; i < n; i++) { cos[i] = Math.cos((2 * Math.PI * i) / n); sin[i] = -Math.sin((2 * Math.PI * i) / n); }
  return (re, im) => {
    for (let j = 0; j < 5; j++) { for (let i = 0; i < m; i++) { R[j][i] = re[i * 5 + j]; I[j][i] = im[i * 5 + j]; } sub(R[j], I[j]); }
    for (let k = 0; k < n; k++) {
      let x = 0, y = 0;
      for (let j = 0; j < 5; j++) { const w = (j * k) % n, a = R[j][k % m], b = I[j][k % m]; x += a * cos[w] - b * sin[w]; y += a * sin[w] + b * cos[w]; }
      re[k] = x; im[k] = y;
    }
  };
}
const ffts = new Map();
const fftOf = (n) => { if (!ffts.has(n)) ffts.set(n, [makeFFT(n), Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n))]); return ffts.get(n); };
const HOP = 1024;
const mirror = (i, len) => (i < 0 ? -i : i >= len ? 2 * len - 2 - i : i);

// 立体声 → 频谱 [左实, 左虚, 右实, 右虚]，每块是 bins × frames。第 f 帧的中心在 (f × 1024 + shift) 个采样处，边缘用镜像补齐
export function stft(L, R, n, bins, frames, shift = 0) {
  const [fft, win] = fftOf(n), size = bins * frames, out = new Float32Array(size * 4), re = new Float64Array(n), im = new Float64Array(n);
  for (let f = 0; f < frames; f++) {
    const s = f * HOP + shift - n / 2;
    for (let i = 0; i < n; i++) { const j = mirror(s + i, L.length); re[i] = L[j] * win[i]; im[i] = R[j] * win[i]; } // 左右声道当成实部虚部，一次算完
    fft(re, im);
    for (let k = 0; k < bins; k++) {
      const q = (n - k) % n, at = k * frames + f;
      out[at] = (re[k] + re[q]) / 2; out[size + at] = (im[k] - im[q]) / 2;
      out[2 * size + at] = (im[k] + im[q]) / 2; out[3 * size + at] = (re[q] - re[k]) / 2;
    }
  }
  return out;
}
// 频谱 → 立体声。spec 从 at 开始放着同样排法的 4 块
export function istft(spec, at, n, bins, frames, len, shift = 0) {
  const [fft, win] = fftOf(n), size = bins * frames, L = new Float32Array(len), R = new Float32Array(len), norm = new Float32Array(len);
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let f = 0; f < frames; f++) {
    re.fill(0); im.fill(0);
    for (let k = 0; k < bins; k++) {
      const p = at + k * frames + f, q = (n - k) % n, lr = spec[p], li = k ? spec[size + p] : 0, rr = spec[2 * size + p], ri = k ? spec[3 * size + p] : 0;
      re[k] = lr - ri; im[k] = -(li + rr); // 取共轭再正变换，等于逆变换
      if (q !== k) { re[q] = lr + ri; im[q] = li - rr; }
    }
    fft(re, im);
    const s = f * HOP + shift - n / 2;
    for (let i = Math.max(0, -s); i < n && s + i < len; i++) { const w = win[i]; L[s + i] += (re[i] / n) * w; R[s + i] -= (im[i] / n) * w; norm[s + i] += w * w; }
  }
  for (let i = 0; i < len; i++) if (norm[i] > 1e-6) { L[i] /= norm[i]; R[i] /= norm[i]; }
  return [L, R];
}

// 切块跑、首尾交叠。fn(L, R) → [[l, r], …]，返回同样多的整段
async function overlap(L, R, seg, lap, count, fn, onStep) {
  const len = L.length, hop = seg - lap, n = len <= seg ? 1 : Math.ceil((len - seg) / hop) + 1;
  const out = Array.from({ length: count }, () => [new Float32Array(len), new Float32Array(len)]);
  for (let i = 0; i < n; i++) {
    const s = i * hop, a = new Float32Array(seg), b = new Float32Array(seg);
    a.set(L.subarray(s, s + seg)); b.set(R.subarray(s, s + seg));
    const m = Math.min(seg, len - s), silent = !a.some((v) => Math.abs(v) > 1e-4) && !b.some((v) => Math.abs(v) > 1e-4); // 没声音的块不用跑
    if (!silent) (await fn(a, b)).forEach((ch, t) => { for (let c = 0; c < 2; c++) {
      const d = out[t][c], x = ch[c];
      for (let k = 0; k < m; k++) d[s + k] += x[k] * (i > 0 && k < lap ? k / lap : i < n - 1 && k >= hop ? 1 - (k - hop) / lap : 1);
    } });
    onStep?.((i + 1) / n);
  }
  return out;
}

// 鼓 → 底鼓、军鼓、镲片、通鼓。run({ mix, mag }) → { freq, time }
const DRUM = { seg: 441000, n: 4096, bins: 2048, frames: 431, scale: 64 };
export async function splitDrums(L, R, run, onStep) {
  const { seg, n, bins, frames, scale } = DRUM, size = bins * frames;
  const [kick, snare, cym, toms] = await overlap(L, R, seg, seg >> 3, 4, async (a, b) => {
    const mix = new Float32Array(seg * 2), mag = stft(a, b, n, bins, frames, HOP / 2);
    mix.set(a); mix.set(b, seg);
    for (let i = 0; i < mag.length; i++) mag[i] /= scale;
    const { freq, time } = await run({ mix: [mix, [1, 2, seg]], mag: [mag, [1, 4, bins, frames]] });
    return [0, 1, 2, 3].map((t) => {
      const y = istft(freq, t * 4 * size, n, bins, frames, seg, HOP / 2);
      for (let c = 0; c < 2; c++) for (let k = 0; k < seg; k++) y[c][k] = y[c][k] * scale + time[(t * 2 + c) * seg + k];
      return y;
    });
  }, onStep);
  return { kick, snare, toms, cym };
}

// 人声 → 主唱、和声。模型给出的是「去掉主唱之后剩下的」，在人声轨上跑，剩下的就是和声。run({ input }) → { output }
const VOC = { seg: HOP * 255, n: 5120, bins: 2048, frames: 256, gain: 1.065 };
export async function splitVocals(L, R, run, onStep) {
  const { seg, n, bins, frames, gain } = VOC, size = bins * frames;
  const [back] = await overlap(L, R, seg, seg >> 2, 1, async (a, b) => {
    const input = stft(a, b, n, bins, frames);
    for (let c = 0; c < 4; c++) input.fill(0, c * size, c * size + 3 * frames);
    const { output } = await run({ input: [input, [1, 4, bins, frames]] });
    return [istft(output, 0, n, bins, frames, seg)];
  }, onStep);
  for (const ch of back) for (let i = 0; i < ch.length; i++) ch[i] *= gain;
  return { lead: [L, R].map((ch, c) => ch.map((v, i) => v - back[c][i])), back };
}

// 镲片按每一下的长短分成两组：短的（闭镲、沙锤）、长的（开镲、吊镲）。两组加起来正好是原来的声音；分不出两组就返回 null
export function splitCymbals(L, R, rate = 44100) {
  const hop = 256, n = Math.floor(L.length / hop), e = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let j = i * hop; j < (i + 1) * hop; j++) s += L[j] * L[j] + R[j] * R[j]; e[i] = Math.sqrt(s / hop / 2); }
  const top = Float32Array.from(e).sort()[Math.floor(n * 0.98)] || 0, floor = top * 0.05, hits = [];
  if (top < 1e-4) return null;
  for (let i = 1; i < n - 2; i++) {
    const base = Math.min(e[i - 1], e[Math.max(0, i - 2)]), peak = Math.max(e[i], e[i + 1], e[i + 2]);
    if (peak > floor && peak > base * 1.8 + floor / 2 && e[i] > e[i - 1] && (!hits.length || i - hits[hits.length - 1].i > 9)) hits.push({ i, base, peak });
  }
  let longs = 0;
  hits.forEach((h, k) => {
    const end = hits[k + 1]?.i ?? n, low = h.base + (h.peak - h.base) / 4;
    let j = h.i + 2;
    while (j < end && e[j] > low) j++;
    const sec = ((j - h.i) * hop) / rate;
    h.long = sec >= 0.17 || (j >= end && sec > 0.085); // 还没弱下去就被下一下盖住，也算长的
    if (h.long) longs++;
  });
  if (longs < 2 || hits.length - longs < 2) return null;
  const long = [L.slice(), R.slice()], short = [new Float32Array(L.length), new Float32Array(L.length)], ramp = 176; // 4 毫秒过渡，不会咔哒响
  let g = 0, h = -1; // g：现在有多少归「短的」
  for (let i = 0; i < L.length; i++) {
    while (h + 1 < hits.length && i >= hits[h + 1].i * hop - ramp) h++;
    const want = h >= 0 && !hits[h].long ? 1 : 0;
    g = want ? Math.min(1, g + 1 / ramp) : Math.max(0, g - 1 / ramp);
    if (g) for (let c = 0; c < 2; c++) { const v = long[c][i] * g; short[c][i] = v; long[c][i] -= v; }
  }
  return { short, long };
}
