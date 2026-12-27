// 推荐的选歌：不像的不推、只往外走一层、同一歌手（含合作）只出现一首、同一首歌不重复、常听的歌手优先（断言式）
import { JSDOM } from "jsdom";
import "fake-indexeddb/auto";
import fs from "fs";
import assert from "assert/strict";
const dom = new JSDOM(`<body></body>`, { url: "https://xpui.app.spotify.com/", runScripts: "outside-only" });
const w = dom.window; w.indexedDB = globalThis.indexedDB;
const HOUSE = { tempo: 125, energy: 0.8, valence: 0.6, danceability: 0.8, acousticness: 0.05 };
const BALLAD = { tempo: 72, energy: 0.15, valence: 0.15, danceability: 0.3, acousticness: 0.9 };
// 名字: [编号, 歌手, 年份, 音频, 风格, 热度, 电台]
const DB = {
  Seed: [1, "Seeder", 2024, HOUSE, ["tech house", "house"], 40, ["OldHouse", "New", "New - Radio Edit", "Neat - Extended Mix", "Ballad", "A1", "A2", "A3", "Mine", "Fav", "Neat (DJ X Remix)", "Neat - Live at Home", "Duet"]],
  OldHouse: [2, "Olda", 2020, HOUSE, ["tech house"], 40, ["Hop1", "Hop1Ballad", "Hop1Old"]],
  New: [3, "Newa", 2026, HOUSE, ["house"], 40, []],
  "Neat - Extended Mix": [20, "Neat", 2026, HOUSE, ["house"], 40, []],
  "New - Radio Edit": [4, "Newa", 2026, HOUSE, ["house"], 40, []],
  Ballad: [5, "Slow", 2026, BALLAD, ["country"], 90, ["BalladNext"]],
  A1: [6, "Many", 2026, HOUSE, ["house"], 40, []], A2: [7, "Many", 2026, HOUSE, ["house"], 40, []], A3: [8, "Many", 2026, HOUSE, ["house"], 40, []],
  Mine: [9, "Me", 2026, HOUSE, ["tech house"], 40, []],
  Fav: [10, "Loved", 2026, HOUSE, ["house"], 40, []],
  Hop1: [11, "Far", 2026, HOUSE, ["tech house"], 40, ["Hop2"]],
  Hop1Ballad: [12, "Farb", 2026, BALLAD, ["country"], 90, []],
  Hop1Old: [13, "Faro", 2025, HOUSE, ["tech house"], 40, ["Hop2"]],
  Hop2: [14, "Farther", 2026, HOUSE, ["tech house"], 40, []],
  BalladNext: [15, "Slower", 2026, BALLAD, ["country"], 90, []],
  "Neat (DJ X Remix)": [17, "Neat", 2026, HOUSE, ["tech house"], 40, []], "Neat - Live at Home": [18, "Neat", 2026, HOUSE, ["tech house"], 40, []],
  Duet: [19, "Guest & Many", 2026, HOUSE, ["house"], 40, []],
  LikedOne: [16, "Loved", 2022, HOUSE, ["house"], 40, []],
};
const byNum = Object.fromEntries(Object.entries(DB).map(([k, v]) => [v[0], k]));
const uriOf = (k) => `spotify:track:${String(DB[k][0]).padStart(22, "0")}`;
const tr = (k) => ({ uri: uriOf(k), name: k, artists: DB[k][1].split(" & ").map((a) => ({ name: a, uri: "spotify:artist:" + a })), album: null });
const b62 = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const fromHex = (h) => { let v = BigInt("0x" + h), s = ""; while (v) { s = b62[Number(v % 62n)] + s; v /= 62n; } return byNum[+s]; };
const nameOf = (u) => byNum[+u.split(":").pop()];
const concepts = (l) => Uint8Array.from(l.flatMap((g) => { const n = [...Buffer.from(g)]; return [10, n.length + 2, 10, n.length, ...n]; }));
const radios = []; let copied = "";
w.Spicetify = { showNotification() {}, CosmosAsync: { get: async () => null }, copyToClipboard: (t) => { copied = t; },
  Player: { data: { item: tr("Seed") }, addEventListener() {} }, Playbar: { Button: class { constructor(l, i, fn) { if (l.startsWith("AI 推荐")) w.openRec = fn; } } },
  Platform: { History: { location: { pathname: "/" }, listen() {} },
    LibraryAPI: { contains: async (...u) => u.map((x) => nameOf(x) === "Mine") },
    AuthorizationAPI: { getState: async () => ({ token: { accessToken: "tok", accessTokenExpirationTimestampMs: Date.now() + 1e6 } }) },
    PlaylistAPI: { getEvents: () => ({ addListener() {} }),
      _metadataExtensionsAPI: { _metadataServiceClient: { fetch: async ({ extensionQuery: [q] }) => ({ extension: [{ extensionKind: q.extensionKind, entityExtension: q.extensionKind === 6 ? q.entityUri.map((u) => ({ entityUri: u, header: { statusCode: 200 }, extensionData: { value: concepts(DB[nameOf(u)][4]) } })) : [] }] }) } },
      getContents: async (u) => {
        if (u.includes("collection")) return { items: [tr("LikedOne")], totalLength: 1 };
        const k = byNum[+u.split("RADIO")[1]]; radios.push(k);
        return { items: [k, ...DB[k][6]].map(tr) };
      } },
    PlayerAPI: { play: async () => {} } } };
w.fetch = async (url) => {
  const mk = (b) => ({ ok: true, status: 200, json: async () => b, text: async () => "" });
  let m = String(url).match(/seed_to_playlist\/(spotify:track:\d+)/);
  if (m) return mk({ mediaItems: [{ uri: "spotify:playlist:RADIO" + DB[nameOf(m[1])][0] }] });
  m = String(url).match(/metadata\/4\/track\/([0-9a-f]+)/);
  if (m) { const d = DB[fromHex(m[1])]; return mk({ album: { date: { year: d[2] } }, popularity: d[5] }); }
  m = String(url).match(/audio-features\/(\d+)/);
  if (m) return mk(DB[byNum[+m[1]]][3]);
  return { ok: false, status: 404, json: async () => ({}), text: async () => "" };
};
w.eval(fs.readFileSync(new URL("../ai-filter.js", import.meta.url), "utf8"));
for (let i = 0; i < 50 && !w.openRec; i++) await new Promise((r) => setTimeout(r, 100));
const $ = (s) => w.document.querySelector(s);
const D = w.AIFilter.isDerivative;
for (const n of ["Let You Go - Extended Mix", "Song (Extended)", "Song - Extended Version", "Song (Extended Edit)", "Song - Club Mix", "Song (Radio Mix)", "Song (2011 Mix)", "Song (X Remix)", "Song - X Remix", "Song [Remixed]", "Song (Someone Edit)", "Song - Kolsch Mix", "Song (VIP Mix)", "Song - VIP", "Song (Cover)", "Song (Cover by Y)", "Song - Live", "Song (Live at Wembley)", "Song - Acoustic Version", "Song (Acoustic)",
  "Song (Sped Up)", "Song - slowed + reverb", "Song (Instrumental)", "Song - Piano Version", "Song (Bootleg)", "Song (X Flip)", "Song (X Rework)", "Song - Mixed", "Song (feat. A) [B Remix]", "晴天（翻唱）", "晴天 (现场版)", "노래 (리믹스)"]) assert(D(n), "应算改编：" + n);
for (const n of ["Song", "Song (Original Mix)", "Song - Original", "Song - Radio Edit", "Song (Album Version)", "Song - 2011 Remaster", "Song (feat. Live Band)", "Live Forever", "Song (Live Forever)", "Cover Me", "Edit", "In The Mix", "Losing My Mind (with Elohim)", "Piano Man", "Stay - Again", "晴天"]) assert(!D(n), "不该算改编：" + n);
w.openRec();
$('[data-a="go"]').click();
for (let i = 0; i < 200 && $('[data-a="go"]').disabled; i++) await new Promise((r) => setTimeout(r, 50));
const got = [...w.document.querySelectorAll(".aif-track")].map((x) => nameOf(x.dataset.u));
console.log("RECSIM:", got.join(", "), "| radios:", radios.join(", "));
assert(got.includes("New") !== got.includes("New - Radio Edit"), "同一首歌只出现一次");
for (const k of ["Ballad", "Hop1Ballad", "BalladNext"]) assert(!got.includes(k), "不像的不推：" + k);
assert(got.includes("Hop1"), "最像的老歌的电台里找到的新歌要有");
assert(!got.includes("Hop2") && !radios.includes("Hop1") && !radios.includes("Hop1Old"), "只往外走一层");
assert(!radios.includes("Ballad"), "不拿不像的歌当起点");
assert.equal(got.filter((k) => /^A\d|Duet/.test(k)).length, 1, "同一歌手只出现一首，合作也算");
assert(!got.some((k) => k.startsWith("Neat")), "改编版不推");
assert(!got.includes("Mine"), "已收藏的不推");
assert.equal(got[0], "Fav", "常听的歌手排前面");
assert.match($('[data-a="list"]').textContent, /没有拿不像的歌凑数/);
[...w.document.querySelectorAll(".aif-tab")].find((t) => t.textContent.includes("设置")).click();
$('[data-a="copydiag"]').click();
const d = JSON.parse(copied).rec;
assert.equal(d.top.length, got.length); assert.equal(d.top[0][0], "Fav");
console.log("RECSIM ok", JSON.stringify(d.seeds), JSON.stringify(d.top[0]));
process.exit(0);
