// 按发行日期排序后，双击播放要按排好的顺序往下放（断言式）
// 模拟真实 Spotify 的行为：上下文是真实歌单地址、或带 url 时，它自己重读歌单，忽略 pages
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import "fake-indexeddb/auto";
import fs from "fs";
const dom = new JSDOM(`<body><div class="main-view-container"><div role="grid" aria-colcount="4"><div class="main-trackList-trackListHeader"><div role="row" class="main-trackList-trackListHeaderRow"><div role="columnheader" class="main-trackList-rowSectionIndex">#</div><div role="columnheader">标题</div><div role="columnheader">专辑</div><div role="columnheader" class="main-trackList-rowSectionEnd">时长</div></div></div></div></div></body>`, { url: "https://xpui.app.spotify.com/playlist/PL1", runScripts: "outside-only" });
const w = dom.window; w.indexedDB = globalThis.indexedDB;
const PL = "spotify:playlist:PL1", notes = [];
const id = (n) => String(n).padStart(22, "0");
const years = [2021, 2026, 2019, 2025, 2023];
const songs = years.map((y, i) => ({ uri: `spotify:track:${id(i + 1)}`, uid: "u" + (i + 1), name: "S" + i, artists: [{ name: "A", uri: "spotify:artist:A" }], album: { name: "X", uri: "spotify:album:X" } }));
let state = null, queue = [], shuffle = false, plays = 0;
const play = async (c, o, opts = {}) => {
  plays++;
  const real = c.url || /^spotify:(playlist|user|list)/.test(c.uri) || !c.pages;
  const list = real ? songs : c.pages[0].items;
  let i = opts.skipTo?.uid ? list.findIndex((t) => t.uid === opts.skipTo.uid) : (opts.skipTo?.index || 0);
  if (opts.shuffle !== undefined) shuffle = opts.shuffle;
  queue = list.slice(i + 1); state = { item: list[i], context: { uri: c.uri }, shuffle, index: { pageURI: real ? null : c.pages[0].metadata?.page_uri ?? null } };
};
w.Spicetify = { showNotification: (m) => notes.push(m), CosmosAsync: { get: async () => null }, Player: { data: null, addEventListener() {} },
  Platform: { History: { location: { pathname: "/playlist/PL1" }, listen() {} },
    AuthorizationAPI: { getState: async () => ({ token: { accessToken: "t", accessTokenExpirationTimestampMs: Date.now() + 1e6 } }) },
    PlayerAPI: { play, getState: () => state, getQueue: () => ({ nextUp: queue }) },
    PlaylistAPI: { getEvents: () => ({ addListener() {}, emit() {} }), getContents: async (u, o) => { const off = o?.offset || 0; return { items: songs.slice(off, off + (o?.limit ?? 999)), totalLength: songs.length }; } } } };
w.fetch = async (url) => {
  const m = String(url).match(/metadata\/4\/track\/([0-9a-f]+)/);
  if (!m) return { ok: false, status: 404, json: async () => ({}), text: async () => "" };
  return { ok: true, status: 200, text: async () => "", json: async () => ({ name: "S", artist: [{ name: "A" }], duration: 1, album: { date: { year: years[parseInt(m[1], 16) - 1], month: 1, day: 1 } } }) };
};
w.eval(fs.readFileSync(new URL("../ai-filter.js", import.meta.url), "utf8"));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, what) => { for (let i = 0; i < 100; i++) { if (f()) return; await wait(100); } assert.fail("等不到：" + what); };
const P = w.Spicetify.Platform;
const head = () => w.document.querySelector('.aif-colh[data-k="date"]');
await wait(500); w.document.querySelector(".main-view-container").append(w.document.createElement("i")); // 页面有变化插件才会加列
await until(head, "发行日期表头");
const view = async () => (await P.PlaylistAPI.getContents(PL, { offset: 0, limit: 100 })).items.map((t) => t.uid).join();
head().click();
await until(() => head().textContent.includes("↓"), "排好序");
assert.equal(await view(), "u2,u4,u5,u1,u3");
const click = (n, index) => P.PlayerAPI.play({ uri: PL }, { featureIdentifier: "playlist" }, { skipTo: { uid: "u" + n, uri: `spotify:track:${id(n)}`, index } });
const next = () => queue.map((t) => t.uid).join();

await click(4, 1); // 双击第 2 首
assert.equal(state.item.uid, "u4"); assert.equal(next(), "u5,u1,u3", "接下来跟着列表走");
assert.equal(state.index.pageURI, PL, "Spotify 能认出是这个歌单在放");
await P.PlayerAPI.play({ uri: PL }, { featureIdentifier: "your_library" }, {}); // 歌单上方的播放按钮
assert.equal(state.item.uid, "u2"); assert.equal(next(), "u4,u5,u1,u3");

shuffle = true; await click(2, 0); await wait(2800); // 随机开着要说清楚
assert.ok(notes.some((n) => String(n).includes("随机播放开着"))); shuffle = false;

head().click(); await until(() => head().textContent.includes("↑"), "倒序"); assert.equal(await view(), "u3,u1,u5,u4,u2");
await click(1, 1); assert.equal(next(), "u5,u4,u2");
head().click(); await wait(500); assert.equal(await view(), "u1,u2,u3,u4,u5"); // 恢复原顺序后交还给 Spotify
await click(2, 1); assert.equal(state.context.uri, PL); assert.equal(next(), "u3,u4,u5");
console.log("ORDER: all passed"); process.exit(0);
