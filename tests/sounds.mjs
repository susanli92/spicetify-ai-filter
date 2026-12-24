// 音色按编曲角色归组、保留特点、按大类/特点筛选、大类收起
import { JSDOM } from "jsdom";
import "fake-indexeddb/auto";
import fs from "fs";
import assert from "assert";
const dom = new JSDOM(`<body><div data-testid="action-bar-row"></div></body>`, { url: "https://xpui.app.spotify.com/playlist/PL1", runScripts: "outside-only" });
const w = dom.window; w.indexedDB = globalThis.indexedDB; w.structuredClone = structuredClone;
const U = "spotify:playlist:PL1";
w.Spicetify = { showNotification() {}, CosmosAsync: { get: async () => null }, Player: { data: null, addEventListener() {} },
  Platform: { History: { location: { pathname: "/playlist/PL1" }, listen() {} }, PlaylistAPI: { getContents: async () => ({ items: [], totalLength: 0 }), getEvents: () => ({ addListener() {} }) }, PlayerAPI: { play: async () => {} } } };
w.eval(fs.readFileSync(new URL("../ai-filter.js", import.meta.url), "utf8"));
for (let i = 0; i < 50 && !w.AIFilter; i++) await new Promise((r) => setTimeout(r, 100));
const A = w.AIFilter;
const S = (tags) => Object.fromEntries(A.soundsOf(tags).map(([r, l]) => [r, [...l].map((o) => o.full)]));
const plain = (x) => JSON.parse(JSON.stringify(x));

// 旧标签：只有中文名，按名称推角色，特点保留在括号里
const old = plain(S({ instruments: ["清脆电子拨弦", "合成器贝斯", "808鼓机", "808", "温暖的模拟合成器铺底", "人声切片", "弦乐和踩镲", "钢鼓", "合成器"], vocal: "女声" }));
console.log("OLD:", JSON.stringify(old));
assert.deepEqual(old, {
  Drums: ["Drum Machine（808鼓机）", "Hi-Hat（踩镲）"], Bass: ["Synth Bass（合成器贝斯）", "808（808 低音）"],
  Vocal: ["Vocal Chop（人声切片）", "Female Vocal（女声）"],
  Melody: ["Pluck（清脆电子拨弦）", "Synth Pad（温暖的模拟合成器铺底）", "Strings（弦乐）", "Steel Pan（钢鼓）"] });
// 新标签：按 AI 给的角色放，不按乐器名改
const ct = (instruments, vocal = "") => A.cleanTags({ moods: ["欢快"], instruments, vocal }, "preview");
const neu = ct({ Drums: ["Tight 808 Kick (紧实底鼓)"], Bass: ["Low Piano（低沉钢琴）"], Vocal: ["空灵女声 (Airy Female Vocal)"], Melody: ["Crisp Electronic Pluck（清脆电子拨弦）", "Warm Pad"] }, "女声");
console.log("NEW:", JSON.stringify(S(neu)));
assert.deepEqual(plain(S(neu)), { Drums: ["Tight 808 Kick（紧实底鼓）"], Bass: ["Low Piano（低沉钢琴）"], Vocal: ["Airy Female Vocal（空灵女声）"], Melody: ["Crisp Electronic Pluck（清脆电子拨弦）", "Warm Pad（铺底）"] });
assert.deepEqual(plain(S({ instruments: [], vocal: "无人声" })), {});
assert(/Melody = /.test(A.tagPrompt) && !/undefined/.test(A.tagPrompt));

const rec = (i, aiTags) => A.finalizeRecord({ uri: `spotify:track:T${i}`, name: `S${i}`, artists: [], genresBy: { spotifyArtist: ["house"] }, f: { tempo: 120 + i, energy: 50, valence: 50, dance: 50, acoustic: 10, instr: 10, key: 1, mode: 1 }, meta: { year: 2020 + i, popularity: 10 + i }, aiTags });
const records = [rec(1, neu), rec(2, ct({ Melody: ["Soft Wooden Pluck（柔和木质拨弦）"], Bass: ["Round Sub Bass（圆润超低音）"], Drums: ["Dusty Snare（粗糙军鼓）"] }, "男声")), rec(3, { moods: [], instruments: ["钢琴", "鼓组"], vocal: "无人声" }), rec(4, null)];
A.analyses.set(U, { records, facets: A.facetsOf(records), ts: Date.now() });
const hits = (instruments) => records.filter((r) => A.matches(r, { ...A.emptyFilter(), instruments })).map((r) => r.name).join();
const P = "Melody · Pluck（拨弦）", PC = `${P} · Crisp Electronic Pluck（清脆电子拨弦）`;
assert.equal(hits([P]), "S1,S2"); assert.equal(hits([P, PC]), "S1"); assert.equal(hits([PC]), "S1");
assert.equal(hits([P, PC, "Melody · Piano（钢琴）"]), "S1,S3");
console.log("MATCH ok | facets:", A.analyses.get(U).facets.instruments.map((x) => x.join(" ")).join(", "));

// 一个音色含几种乐器，每种下面都能找到；特点不会混进乐器列表；意思一样的写法合并
const K = (instruments) => { const r = A.finalizeRecord({ uri: "x", name: "x", artists: [], genresBy: {}, aiTags: { instruments } }); return plain(r.instrKeys); };
const top = (ks) => ks.filter((k) => k.split(" · ").length === 2);
assert.deepEqual(top(K(["铜管质感合成器"])), ["Melody · Brass（铜管）", "Melody · Synth（合成器）"]);
assert.deepEqual(K(["铜管质感合成器"]), K(["铜管感合成器"])); assert.deepEqual(K(["铜管感合成器"]), K(["铜管式合成器"]));
assert.deepEqual(top(K(["柔和铺底"])), ["Melody · Pad（铺底）"]); // 「柔和」不能从「和」拆开
assert.deepEqual(top(K(["电钢琴", "木吉他", "温和的合成器"])), ["Melody · Electric Piano（电钢琴）", "Melody · Acoustic Guitar（木吉他）", "Melody · Synth（合成器）"]);
assert.deepEqual(top(K(["柔美"])), ["Melody · Other（其他）"]);
assert.deepEqual(top(K({ Melody: ["Soft Rhodes Chords（柔和电钢琴和弦）"], Bass: ["Warm Synth Bass（温暖合成贝斯）"] })), ["Bass · Synth Bass（合成贝斯）", "Melody · Electric Piano（电钢琴）", "Melody · Chord（和弦）"]);
console.log("BASES ok");

// Splice 搜索词
const Q = (instruments, vocal) => A.soundsOf({ instruments, vocal }).flatMap(([, l]) => [...l].map((o) => A.spliceQuery(o)));
const sq = plain(Q(["清脆电子拨弦", "弹跳合成器贝斯", "钢琴", "温暖的模拟合成器铺底", "四拍底鼓"], "男声"));
console.log("SPLICE:", JSON.stringify(sq));
assert.deepEqual(sq, ["four on the floor Kick", "bouncy Synth Bass", "Male Vocal", "crisp electronic Pluck", "Piano", "warm analog Synth Pad"]);
assert.deepEqual(plain(Q({ Melody: ["Crisp Electronic Pluck（清脆电子拨弦）", "尺八"] })), ["Crisp Electronic Pluck", ""]);

// 界面
{
  w.document.querySelector(".aif-btn").click(); await new Promise((r) => setTimeout(r, 300));
  const D = w.document, q = (s) => D.querySelector(s);
  q('[data-tab="filter"]').click(); await new Promise((r) => setTimeout(r, 300));
  const chip = (v) => [...D.querySelectorAll('.aif-chip[data-k="inst"]')].find((c) => c.dataset.v === v);
  assert.equal(D.querySelectorAll(".aif-role").length, 4);
  assert(![...D.querySelectorAll('.aif-chip[data-k="inst"]')].some((c) => c.dataset.v.split(" · ").length > 2), "没点乐器前只列乐器");
  chip(P).click(); assert.equal(D.querySelectorAll(".aif-detail .aif-chip").length, 2);
  chip(PC).click(); assert(chip(PC).classList.contains("inc"));
  if (process.env.DUMP) fs.writeFileSync(process.env.DUMP, D.documentElement.outerHTML);
  q('[data-fid="genre"] .aif-fh').click();
  assert(q('[data-fid="genre"]').classList.contains("off") && A.settings.foldedSecs.genre);
  q('[data-fid="inst"] .aif-fh').click(); assert.match(q('[data-fid="inst"] .aif-fh').textContent, /已选 2/);
  chip(P).click(); assert.equal(A.filters.get(U).instruments.length, 0);
  assert(q('[data-fid="genre"]').classList.contains("off"), "重画后仍是收起的");
  if (process.env.DUMP) fs.writeFileSync(process.env.DUMP + "2", D.documentElement.outerHTML);
  q('[data-tab="tag"]').click(); console.log("RETAG:", q('[data-a="retagRoles"]')?.textContent);
  console.log("UI ok");
}
process.exit(0);
