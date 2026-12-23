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
const id3 = (...f) => { const fr = Buffer.concat(f); return new Uint8Array(Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, fr.length >> 7, fr.length & 127]), fr, Buffer.alloc(50)])); };
assert.deepEqual(L.readTags(id3(frame("TPE1", u16("아이유")), frame("TIT2", u16("밤편지")))), { artist: "아이유", title: "밤편지" });
assert.deepEqual(L.readTags(id3(frame("TPE1", Buffer.from("\0Björk", "latin1")), frame("TIT2", Buffer.from([0, 0xc7, 0xe7, 0xcc, 0xec])))), { artist: "Björk", title: "晴天" });
const le = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; }, vc = (s) => Buffer.concat([le(Buffer.byteLength(s)), Buffer.from(s)]);
const body = Buffer.concat([vc("ref"), le(3), vc("TITLE=夜曲"), vc("ARTIST=甲"), vc("ARTIST=乙")]);
assert.deepEqual(L.readTags(new Uint8Array(Buffer.concat([Buffer.from("fLaC"), Buffer.from([0x84, 0, 0, body.length]), body]))), { title: "夜曲", artist: "甲, 乙" });
assert.deepEqual(L.readTags(new Uint8Array(Buffer.from("ID3\x03"))), {});
console.log("LIBRARY ok");
