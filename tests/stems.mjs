// 「拆开听」网页的计算部分，以及插件带过去的链接能不能解开
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as D from "../stems/dsp.js";
import * as S from "../stems/spec.js";

for (const len of [1000, D.SEG, D.SEG + 1, D.STRIDE * 2 + 5000, D.SEG * 3]) {
  const L = Float32Array.from({ length: len }, (_, i) => Math.sin(i / 50)), R = L.map((x) => -x / 2);
  const dest = D.STEMS.map(() => [new Float32Array(len), new Float32Array(len)]), n = D.chunkCount(len);
  for (let i = 0; i < n; i++) { // 假模型：第 s 轨 = 原声 ×(s+1)
    const c = D.makeChunk(L, R, i), out = new Float32Array(D.SEG * 12);
    for (let s = 0; s < 6; s++) for (let k = 0; k < c.length; k++) out[s * c.length + k] = c[k] * (s + 1);
    D.addChunk(dest, out, i, n);
  }
  let worst = 0;
  for (let s = 0; s < 6; s++) for (let i = 0; i < len; i++) worst = Math.max(worst, Math.abs(dest[s][0][i] - L[i] * (s + 1)), Math.abs(dest[s][1][i] - R[i] * (s + 1)));
  assert.ok(worst < 1e-5, `叠加误差 ${worst} len=${len}`);
}
const q = new Float32Array(D.SR * 30); q.fill(0.5, D.SR * 12, D.SR * 20);
const [a, b] = D.loudestWindow(q, q, 8);
assert.ok(Math.abs(a - 12) < 0.3 && Math.abs(b - a - 8) < 1e-9);
assert.equal(D.encodeWav([q, q], D.SR).byteLength, 44 + q.length * 4);

const md = "### 鼓\n- **底鼓（Kick）**：短\n### Chord\n- **Rhodes 类电钢琴**：暖\n- **钢弦木吉他（Acoustic Guitar）**：亮\n### Pad\n- **合成器铺底**：宽\n### FX\n这段没听到\n### Bass\n- **808**：长";
const sp = D.splitAnalysis(md);
assert.deepEqual(Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, v.length])), { drums: 1, bass: 1, other: 1, vocals: 0, guitar: 1, piano: 1 });
const enc = Buffer.from(JSON.stringify({ t: "晴天 🎸", a: "x", p: md })).toString("base64url");
assert.equal(D.decodeSong("#s=" + enc).t, "晴天 🎸");
assert.equal(D.decodeSong("#s=@@"), null);
console.log("STEMS ok");

/* AI 听整首写的说明：时间点、结构、分界校准 */
const ai = "### 鼓\n- **厚实短尾底鼓（Sampled Acoustic Kick）**：低频圆厚。（不确定） [1:02-1:09]\n### Pad\n- **铺底（Pad）**：宽 【0:05–0:11】\n### 结构\n- **Intro（前奏）**：只有鼓 [0:00-0:08]\n- **Verse 1（主歌）**：人声进来 [0:08-0:21]\n- **Outro（尾奏）（不确定）**：收掉鼓 [0:21-0:30]";
const pa = D.splitAnalysis(ai);
assert.deepEqual(pa.drums, [{ cat: "鼓", text: "厚实短尾底鼓（Sampled Acoustic Kick）：低频圆厚。（不确定）", name: "厚实短尾底鼓（Sampled Acoustic Kick）", listen: "低频圆厚。（不确定）", start: 62, end: 69, spans: [[62, 69]] }]);
assert.deepEqual(D.splitAnalysis("### Pad\n- **铺底**：宽 [1:02-1:09, 0:32-1:04、2:10-2:40]").other[0].spans, [[62, 69], [32, 64], [130, 160]]);
const { trackPrompt } = await import("../stems/ai.js"), heads = (t) => trackPrompt(t).split("\n").filter((x) => x.startsWith("### ")).map((x) => x.slice(4).split("（")[0]);
assert.deepEqual([heads("drums"), heads("other"), heads("bass"), /一个「### 结构」/.test(trackPrompt("other"))], [["鼓"], ["Lead", "Chord", "Pad", "FX", "其他"], ["Bass"], false]);
assert.deepEqual(pa.other.map((x) => [x.cat, x.start, x.end]), [["Pad", 5, 11]]); // 结构不能混进音色
const secs = D.parseSections(ai, 30);
assert.deepEqual(secs.map((x) => [x.name, x.start, x.end]), [["Intro（前奏）", 0, 8], ["Verse 1（主歌）", 8, 21], ["Outro（尾奏）（不确定）", 21, 30]]);
assert.deepEqual(D.parseSections(md, 30), []);
const song = Float32Array.from({ length: D.SR * 30 }, (_, i) => { const t = i / D.SR; return Math.sin(t * 700) * (t < 9.5 ? 0.02 : 0.3) + (t > 19.8 ? 0 : (Math.random() - 0.5) * 0.2); });
const sn = D.snapSections(song, song, secs);
assert.ok(Math.abs(sn[1].start - 9.5) < 0.25 && Math.abs(sn[2].start - 19.8) < 0.25 && sn[0].end === sn[1].start && sn[2].end === 30, JSON.stringify(sn));
const flat = song.map((_, i) => Math.sin(i / 30) * 0.2);
assert.deepEqual(D.snapSections(flat, flat, secs).map((x) => x.start), [0, 8, 21]); // 没有变化就不动
const lines = (f, n) => readFileSync(new URL(f, import.meta.url), "utf8").match(new RegExp(`const ${n} = \\[\\n([\\s\\S]*?)\\n\\s*\\]\\.join`))[1].split("\n").map((x) => x.trim());
const mine = lines("../stems/ai.js", "SYSTEM"), diff = lines("../ai-filter.js", "PROD_SYSTEM").filter((x) => !mine.includes(x));
assert.ok(diff.length <= 2, "插件的 PROD_SYSTEM 改了，stems/ai.js 也要改：\n" + diff.join("\n"));
assert.deepEqual(["厚实短尾底鼓（Sampled Acoustic Kick）", "细沙锤（Soft Shaker）（不确定）", "808 Bass", "Rhodes 类电钢琴（Electric Piano / Rhodes）", "底鼓"].map(D.sampleQuery), ["Sampled Acoustic Kick", "Soft Shaker", "808 Bass", "Electric Piano", ""]);
console.log("AI NOTES ok");

/* 音色本：截哪几秒、分类、搜索、AI 标的「值得记」 */
const B = await import("../stems/book.js");
{
  const pk = D.splitAnalysis("### Lead\n- ★ **亮锯齿 Lead（Supersaw Lead）**：宽 [0:05-0:11]\n- **★ 拨奏（Synth Pluck）**：短\n- **普通（Pad）**：软").other;
  assert.deepEqual(pk.map((x) => [x.name, !!x.pick, x.start]), [["亮锯齿 Lead（Supersaw Lead）", true, 5], ["拨奏（Synth Pluck）", true, undefined], ["普通（Pad）", false, undefined]]);
  assert.ok(/★/.test(readFileSync(new URL("../stems/ai.js", import.meta.url), "utf8")) && !/★/.test(trackPrompt("other")));
  assert.deepEqual([B.bookCat("rest", "拨奏"), B.bookCat("lead", "Synth Pluck"), B.bookCat("bass", "Pluck Bass"), B.bookCat("pad", "x")], ["pluck", "pluck", "bass", "pad"]);
  assert.deepEqual(B.clipRange(q, q, [3, 9]), [3, 9]);
  const [s, e] = B.clipRange(q, q, [2, 29]); assert.ok(Math.abs(s - 12) < 0.3 && Math.abs(e - s - 8) < 1e-9, `${s} ${e}`); // 太长就取最响的 8 秒
  const c = B.cut(q, q, [13, 15]); assert.ok(c[0].length === D.SR * 2 && c[0][0] === 0 && c[1].at(-1) === 0 && c[0][D.SR] === 0.5 && q[D.SR * 13] === 0.5);
  const r = B.makeSound({ src: "a", name: "温暖铺底（Warm Analog Pad）", cat: "pad", note: "软", song: "晴天", at: 13, track: "other", solo: c, full: c });
  assert.ok(r.q === "Warm Analog Pad" && r.solo.size === 44 + D.SR * 8 && r.pk.length === 300);
  assert.equal(B.makeSound({ name: "底鼓", track: "kick", solo: c, full: c }).q, "kick");
  assert.deepEqual([B.filterBook([r], "", "晴天 WARM").length, B.filterBook([r], "lead", "").length, B.filterBook([r], "pad", "钢琴").length], [1, 0, 0]);
}
console.log("BOOK ok");

/* 二次拆分：频谱来回、切块、镲片分长短、音色归类 */
const N = 44100 * 13, noise = () => Float32Array.from({ length: N }, () => Math.random() - 0.5), nl = noise(), nr = noise();
const near = (a, b, tol, what) => { let w = 0; for (let i = 0; i < b.length; i++) w = Math.max(w, Math.abs(a[i] - b[i])); assert.ok(w < tol, `${what} 误差 ${w}`); };
for (const n of [4096, 5120]) {
  const len = 44100, fr = Math.floor(len / 1024) + 2, a = nl.subarray(0, len), b = nr.subarray(0, len);
  const [x, y] = S.istft(S.stft(a, b, n, n / 2 + 1, fr), 0, n, n / 2 + 1, fr, len);
  near(x, a, 1e-5, `频谱 ${n} 左`); near(y, b, 1e-5, `频谱 ${n} 右`);
}
{ // 假的鼓模型：底鼓 = 时域原样，军鼓 = 频谱原样，其余静音
  const run = async ({ mix, mag }) => {
    const [m, ms] = mix, [g, gs] = mag, time = new Float32Array(m.length * 4), freq = new Float32Array(g.length * 4);
    assert.deepEqual([ms, gs], [[1, 2, 441000], [1, 4, 2048, 431]]);
    time.set(m, 0); freq.set(g, g.length); return { time, freq };
  };
  const r = await S.splitDrums(nl, nr, run);
  near(r.kick[0], nl, 1e-5, "底鼓"); near(r.kick[1], nr, 1e-5, "底鼓右"); near(r.snare[1], nr, 0.02, "军鼓"); assert.ok(D.rms(...r.toms) < 1e-6);
  const v = await S.splitVocals(nl, nr, async ({ input }) => ({ output: input[0] }));
  near(v.lead[0].map((x, i) => x + v.back[0][i]), nl, 1e-5, "主唱加和声");
}
{ // 每 0.25 秒一下，单数短、双数长
  const x = new Float32Array(44100 * 6), hit = (at, decay, len) => { for (let i = 0; i < len; i++) x[at + i] += (Math.random() - 0.5) * Math.exp(-i / 44100 / decay); };
  for (let k = 0; k < 11; k++) hit(Math.round((0.1 + k * 0.5) * 44100), 0.015, 5000), hit(Math.round((0.35 + k * 0.5) * 44100), 0.16, 10000);
  const c = S.splitCymbals(x, x), at = (y, s) => D.rms(y, y, Math.round(s * 44100), Math.round((s + 0.05) * 44100));
  near(c.short[0].map((v, i) => v + c.long[0][i]), x, 1e-6, "长短相加");
  assert.ok(at(c.short[0], 1.1) > 20 * at(c.long[0], 1.11) && at(c.long[0], 1.35) > 20 * at(c.short[0], 1.36));
  assert.equal(S.splitCymbals(new Float32Array(90000), new Float32Array(90000)), null);
}
const put = (...a) => Object.values(D.placeSound(...a)).join("/");
assert.deepEqual([put("drums", "鼓", "半开镲（Half-Open Hi-Hat）"), put("drums", "鼓", "细碎闭镲（Closed Hi-Hat）"), put("drums", "鼓", "细沙锤（Soft Shaker）"), put("drums", "鼓", "厚实短尾底鼓（Sampled Acoustic Kick）"), put("drums", "其他打击乐", "康加鼓")],
  ["drums/hatLong", "drums/hatShort", "drums/hatShort", "drums/kick", "drums/drums"]);
assert.deepEqual([put("vocals", "人声", "高音区假声和声"), put("vocals", "人声", "气声男假声主唱"), put("vocals", "叠唱", "同度叠唱"), put("other", "Pad", "x"), put("guitar", "其他", "x"), put("other", "弦乐", "x"), put("bass", "Bass", "x")],
  ["vocals/back", "vocals/lead", "vocals/vocals", "pad/other", "chord/guitar", "rest/other", "bass/bass"]);
console.log("SPLIT2 ok");

/* 本地音乐匹配和标签 */
const L = await import("../stems/library.js");
const mk = (path, title, artist) => { const file = path.split("/").pop(), g = L.fromName(file); return { path, file, title: title ?? g.title, artist: artist ?? g.artist }; };
const lib = [mk("周杰伦/叶惠美/03. 晴天.flac", "晴天", "周杰伦"), mk("Kungs - Light Me Up.mp3"), mk("x/Light Me Up (Someone Remix).mp3", "Light Me Up (Someone Remix)", "Kungs, PNAU"),
  mk("Daft Punk - One More Time.mp3"), mk("ABBA - Happy.mp3"), mk("晴天 (Live).mp3", "晴天 (Live)", "周杰伦")];
const top = (t, a) => { const m = L.findMatches(lib, t, a)[0]; return m && [m.item.path, m.s >= 0.8]; };
assert.deepEqual(top("晴天", "周杰伦"), ["周杰伦/叶惠美/03. 晴天.flac", true]);
assert.deepEqual(top("Light Me Up", "Kungs, PNAU"), ["Kungs - Light Me Up.mp3", true]);
assert.deepEqual(top("Light Me Up - Someone Remix", "Kungs"), ["x/Light Me Up (Someone Remix).mp3", true]);
assert.deepEqual(top("One More Time - Radio Edit", "Daft Punk"), ["Daft Punk - One More Time.mp3", true]);
assert.equal(top("Happy", "Pharrell Williams")?.[1], false); // 歌手不对，不能自动选
assert.equal(top("不存在的歌", "谁"), undefined);
assert.equal(L.search(lib, "kungs light").length, 2);
const frame = (id, b) => { const h = Buffer.alloc(10); h.write(id); h.writeUInt32BE(b.length, 4); return Buffer.concat([h, b]); };
const u16 = (s) => Buffer.concat([Buffer.from([1, 0xff, 0xfe]), Buffer.from(s, "utf16le")]);
const id3 = (...f) => { const fr = Buffer.concat(f); return new Blob([Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, fr.length >> 7, fr.length & 127]), fr, Buffer.alloc(50)])]); };
assert.deepEqual(await L.readTags(id3(frame("TPE1", u16("아이유")), frame("TIT2", u16("밤편지")))), { artist: "아이유", title: "밤편지" });
assert.deepEqual(await L.readTags(id3(frame("TPE1", Buffer.from("\0Björk", "latin1")), frame("TIT2", Buffer.from([0, 0xc7, 0xe7, 0xcc, 0xec])))), { artist: "Björk", title: "晴天" });
const le = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; }, vc = (s) => Buffer.concat([le(Buffer.byteLength(s)), Buffer.from(s)]);
const body = Buffer.concat([vc("ref"), le(3), vc("TITLE=夜曲"), vc("ARTIST=甲"), vc("ARTIST=乙")]);
assert.deepEqual(await L.readTags(new Blob([Buffer.concat([Buffer.from("fLaC"), Buffer.from([0x84, 0, 0, body.length]), body])])), { title: "夜曲", artist: "甲, 乙" });
assert.deepEqual(await L.readTags(new Blob(["ID3\x03"])), {});
/* 封面和文件夹 */
const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(500, 7)]);
const same = async (blob) => Buffer.from(await blob.arrayBuffer()).equals(jpg);
const apic = Buffer.concat([Buffer.from("\0image/jpeg\0\x03desc\0", "latin1"), jpg]);
const withPic = await L.readTags(id3(frame("APIC", apic), frame("TIT2", u16("有图"))), true);
assert.ok(withPic.title === "有图" && await same(withPic.cover));
assert.equal((await L.readTags(id3(frame("APIC", apic)))).cover, undefined);
const b32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; }, bl = (type, b) => Buffer.concat([Buffer.from([type, b.length >> 16, (b.length >> 8) & 255, b.length & 255]), b]);
const pic = Buffer.concat([b32(3), b32(10), Buffer.from("image/jpeg"), b32(0), Buffer.alloc(16), b32(jpg.length), jpg]);
const fl = await L.readTags(new Blob([Buffer.concat([Buffer.from("fLaC"), bl(6, pic), bl(0x84, body)])]), true);
assert.ok(fl.title === "夜曲" && await same(fl.cover));
const atom = (n, ...b) => { const c = Buffer.concat(b); return Buffer.concat([b32(c.length + 8), Buffer.from(n, "latin1"), c]); }, dat = (b) => atom("data", Buffer.alloc(8), b);
const m4 = new Blob([Buffer.concat([atom("ftyp", Buffer.from("M4A     ")), atom("mdat", Buffer.alloc(3000)), atom("moov", atom("mvhd", Buffer.alloc(20)), atom("udta", atom("meta", Buffer.alloc(4), atom("ilst", atom("\xa9nam", dat(Buffer.from("告白气球"))), atom("\xa9ART", dat(Buffer.from("周杰伦"))), atom("covr", dat(jpg))))))])]);
const mt = await L.readTags(m4, true);
assert.ok(mt.title === "告白气球" && mt.artist === "周杰伦" && await same(mt.cover));
const tr = L.folderTree([{ path: "华语/A/1.mp3" }, { path: "华语/B/2.mp3" }, { path: "3.mp3" }, { path: "Disc 10/x.mp3" }, { path: "Disc 2/x.mp3" }]);
assert.deepEqual(tr.map((x) => [x.name, x.count, x.kids.length]).sort(), [["Disc 10", 1, 0], ["Disc 2", 1, 0], ["华语", 2, 2]]);
console.log("LIBRARY ok");

/* 网页文件的版本号要和插件一致，否则浏览器会用到旧文件 */
const ver = readFileSync(new URL("../ai-filter.js", import.meta.url), "utf8").match(/const VERSION = "([^"]+)"/)[1];
const vs = ["index.html", "worker.js"].flatMap((f) => readFileSync(new URL(`../stems/${f}`, import.meta.url), "utf8").match(/\?v=[\d.]+/g));
assert.ok(vs.length === 8 && vs.every((v) => v === `?v=${ver}`), `stems/index.html 和 worker.js 的 ?v= 要改成 ${ver}`);
console.log("PAGE VERSION ok");
