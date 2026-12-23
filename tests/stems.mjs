// 「拆开听」网页的计算部分，以及插件带过去的链接能不能解开
import assert from "node:assert/strict";
import * as D from "../stems/dsp.js";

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
const { readFileSync } = await import("node:fs");
const ver = readFileSync(new URL("../ai-filter.js", import.meta.url), "utf8").match(/const VERSION = "([^"]+)"/)[1];
const vs = readFileSync(new URL("../stems/index.html", import.meta.url), "utf8").match(/\?v=[\d.]+/g);
assert.ok(vs.length === 5 && vs.every((v) => v === `?v=${ver}`), `stems/index.html 的 ?v= 要改成 ${ver}`);
console.log("PAGE VERSION ok");
