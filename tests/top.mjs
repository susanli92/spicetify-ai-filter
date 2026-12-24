// 播放栏「把正在听的歌移到歌单最顶」（断言式）
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import "fake-indexeddb/auto";
import fs from "fs";
const dom = new JSDOM(`<body></body>`, { url: "https://xpui.app.spotify.com/", runScripts: "outside-only" });
const w = dom.window; w.indexedDB = globalThis.indexedDB;
let btn = null, moves = [], fail = false, hold = null; const notes = [];
const t = (n, uid) => ({ uri: `spotify:track:${n}`, uid, name: "Song " + n });
const start = () => ({ P1: [t("a", "1"), t("b", "2"), t("c", "3"), t("b", "4")], P2: [t("x", "5"), t("z", "6")], RO: [t("a", "7"), t("b", "8")] });
let lists = start();
const loc = { pathname: "/" };
const Player = { data: null, addEventListener() {} };
w.Spicetify = { showNotification: (m) => notes.push(m), CosmosAsync: { get: async () => null }, Player,
  Playbar: { Button: class { constructor(l, i, fn) { if (l.includes("最顶")) btn = fn; } } },
  Platform: { History: { location: loc, listen() {} }, PlayerAPI: { play: async () => {} },
    PlaylistAPI: { getEvents: () => ({ addListener() {}, emit() {} }),
      getContents: async (u, o) => { const l = lists[u.split(":").pop()], off = o?.offset || 0; return { items: l.slice(off, off + 2), totalLength: l.length }; }, // 一次只给 2 首，顺便测翻页
      getMetadata: async (u) => { const id = u.split(":").pop(); return { name: id, permissions: { canEditItems: id !== "RO" } }; },
      move: async (u, rows, where) => { if (hold) await hold; if (fail) throw new Error("boom"); moves.push([u, rows, where]);
        const l = lists[u.split(":").pop()]; l.unshift(l.splice(l.findIndex((x) => x.uid === rows[0].uid), 1)[0]); } } } };
w.eval(fs.readFileSync(new URL("../ai-filter.js", import.meta.url), "utf8"));
for (let i = 0; i < 30 && !w.AIFilter; i++) await new Promise((r) => setTimeout(r, 100));
assert.ok(btn, "按钮已加上");
const run = async (item, ctx, page = "/") => { moves = []; Player.data = item && { item, context: { uri: ctx } }; loc.pathname = page; await btn(); return notes.at(-1); };
const order = (id) => lists[id].map((x) => x.uid).join("");

let n = await run(t("b", "4"), "spotify:playlist:P1");
assert.equal(order("P1"), "4123"); assert.match(n, /Song b.*P1.*原来第 4 首/);
assert.equal(JSON.stringify(moves[0].slice(1)), JSON.stringify([[{ uid: "4", uri: "spotify:track:b" }], { before: "start" }]));
n = await run(t("b", "4"), "spotify:playlist:P1"); assert.equal(moves.length, 0); assert.match(n, /已经在/);

lists = start(); await run(t("c", "queue-uid"), "spotify:user:bob:playlist:P1"); assert.equal(order("P1"), "3124"); // uid 对不上就按歌找，旧写法的网址也认
lists = start(); await run(t("z"), "spotify:playlist:P1", "/playlist/P2"); assert.equal(order("P2"), "65"); assert.equal(order("P1"), "1234"); // 播放来源里没有，用打开的歌单
await run(t("a"), "spotify:album:A", "/playlist/P1"); // 从专辑放、打开的歌单里已经在最顶
assert.equal(moves.length, 0);

for (const [item, ctx, page, re] of [
  [t("b", "8"), "spotify:playlist:RO", "/", /不是你能编辑/],
  [t("q"), "spotify:playlist:P1", "/", /没找到/],
  [t("a"), "spotify:album:A", "/", /不是从歌单里放的/],
  [t("a"), "spotify:user:bob:collection", "/", /点赞时间/],
  [null, null, "/", /没有在放歌/],
]) { n = await run(item, ctx, page); assert.match(n, re); assert.equal(moves.length, 0); }

// 从排序后的列表放的：真实歌单在 index.pageURI 里
lists = start(); moves = []; loc.pathname = "/"; Player.data = { item: t("c", "3"), context: { uri: "spotify:internal:ai-filter" }, index: { pageURI: "spotify:playlist:P1" } };
await btn(); assert.equal(order("P1"), "3124"); lists = start();

fail = true; n = await run(t("c", "3"), "spotify:playlist:P1"); assert.match(n, /失败：boom/); fail = false;
let go; hold = new Promise((r) => (go = r)); const first = run(t("c", "3"), "spotify:playlist:P1"); await btn(); go(); await first; // 连点两下只移一次
assert.equal(moves.length, 1); assert.equal(order("P1"), "3124");
console.log("TOP: all passed");
process.exit(0);
