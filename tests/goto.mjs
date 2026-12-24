// 播放栏「打开正在播放的歌单」（断言式）
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import "fake-indexeddb/auto";
import fs from "fs";
const dom = new JSDOM(`<body></body>`, { url: "https://xpui.app.spotify.com/", runScripts: "outside-only" });
const w = dom.window; w.indexedDB = globalThis.indexedDB;
let btn = null, state = null; const notes = [], pushed = [], labels = [];
const loc = { pathname: "/" };
const Player = { data: null, addEventListener() {} };
w.Spicetify = { showNotification: (m) => notes.push(m), CosmosAsync: { get: async () => null }, Player,
  Playbar: { Button: class { constructor(l, i, fn) { labels.push(l); if (l.includes("打开正在播放")) btn = fn; } } },
  Platform: { History: { location: loc, listen() {}, push: (p) => { pushed.push(p); loc.pathname = p; } },
    PlayerAPI: { play: async () => {}, getState: () => state },
    PlaylistAPI: { getContents: async () => ({ items: [] }), getEvents: () => ({ addListener() {}, emit() {} }) } } };
w.eval(fs.readFileSync(new URL("../ai-filter.js", import.meta.url), "utf8"));
for (let i = 0; i < 30 && !w.AIFilter; i++) await new Promise((r) => setTimeout(r, 100));
assert.ok(btn, "按钮已加上");
assert.equal(labels.findIndex((l) => l.includes("打开正在播放")) - labels.findIndex((l) => l.includes("最顶")), 1); // 紧挨着「移到最顶」
const go = (ctx, extra = {}, page = "/") => { pushed.length = notes.length = 0; loc.pathname = page; Player.data = { item: { uri: "spotify:track:a" }, context: { uri: ctx }, ...extra }; btn(); return pushed[0]; };

assert.equal(go("spotify:playlist:P1"), "/playlist/P1");
assert.equal(go("spotify:user:bob:playlist:P1"), "/playlist/P1");
assert.equal(go("spotify:user:bob:collection"), "/collection/tracks");
assert.equal(go("spotify:album:A1"), "/album/A1");
assert.equal(go("spotify:artist:R1"), "/artist/R1");
// 从排序 / 筛选后的列表放的：回到真实的那一页
const AIF = "spotify:internal:ai-filter";
assert.equal(go(AIF, { index: { pageURI: "spotify:playlist:P2" } }), "/playlist/P2");
state = { index: { pageURI: "spotify:user:@me:collection" } }; assert.equal(go(AIF), "/collection/tracks");
state = { index: { pageURI: "spotify:list:x:artist_R2" } }; assert.equal(go(AIF), "/artist/R2");
state = null; assert.equal(go(AIF), undefined); assert.match(notes[0], /不是从歌单里放的/);

assert.equal(go("spotify:search:abc"), undefined); assert.match(notes[0], /不是从歌单里放的/);
assert.equal(go("spotify:playlist:P1", {}, "/playlist/P1"), undefined); assert.match(notes[0], /已经在/);
Player.data = null; btn(); assert.match(notes.at(-1), /没有在放歌/);
console.log("GOTO: all passed");
process.exit(0);
