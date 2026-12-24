// 音乐人主页「热门」列表的发行日期和排序（结构、接口照 2026-12 的 Spotify 网页版：没有表头）。断言式。
import { JSDOM } from "jsdom";
import "fake-indexeddb/auto";
import assert from "assert";
import fs from "fs";
const dom = new JSDOM(`<body><div class="main-view-container"></div></body>`, { url: "https://xpui.app.spotify.com/", runScripts: "outside-only", pretendToBeVisual: true });
const w = dom.window; w.indexedDB = globalThis.indexedDB;
const id = (n) => String(n).padStart(22, "0");
const loc = { pathname: "/artist/A1" }; const nav = []; let asked = 0; const plays = [];
const LIST = "spotify:list:popular:artist_A1";
const songs = [4, 6, 5, 9, 7, 8].map((n) => ({ uri: `spotify:track:${id(n)}`, uid: "u" + n }));
const listApi = { getListContents: async (u, o) => ({ data: songs.slice(o.offset, o.offset + o.limit), offset: o.offset, limit: o.limit, totalLength: songs.length }) };
w.Spicetify = { showNotification() {}, CosmosAsync: { get: async () => null }, Player: { data: null, addEventListener() {} },
  Platform: { History: { location: loc, listen: (f) => nav.push(f) },
    AuthorizationAPI: { getState: async () => ({ token: { accessToken: "tok", accessTokenExpirationTimestampMs: Date.now() + 1e6 } }) },
    PlaylistAPI: { getContents: async () => ({ items: [] }), getEvents: () => ({ addListener() {} }) }, PlayerAPI: { play: async (...a) => { plays.push(a); } } } };
w.fetch = async (url) => {
  const m = String(url).match(/metadata\/4\/track\/([0-9a-f]+)/);
  if (!m) return { ok: false, status: 404, json: async () => ({}), text: async () => "" };
  asked++;
  return { ok: true, status: 200, text: async () => "", json: async () => ({ album: { date: { year: 2020 + parseInt(m[1], 16), month: 3, day: 7 } } }) };
};
w.eval(fs.readFileSync(new URL("../ai-filter.js", import.meta.url), "utf8"));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 30 && !w.AIFilter; i++) await wait(100);
const mv = w.document.querySelector(".main-view-container");
const rowHtml = (n, plays = true, link = true) => `<div role="row"><div data-testid="tracklist-row" role="presentation"><div role="gridcell">${n}</div><div role="gridcell">${link ? `<a href="/track/${id(n)}">Song ${n}</a>` : `Song ${n}`}</div>${plays ? `<div role="gridcell">1,000</div>` : ""}<div role="gridcell">3:00</div></div></div>`;
const show = (rows, head = "") => { mv.innerHTML = `<div role="grid" aria-colcount="4">${head}<div class="rows">${rows}</div></div>`; return mv.firstChild; };
const dates = (g) => [...g.querySelectorAll('[role="row"] .aif-col')].map((c) => c.textContent).join();

let g = show(rowHtml(1) + rowHtml(2)); await wait(1200);
assert.equal(dates(g), "2021-03-07,2022-03-07");
assert.equal(g.querySelector('[role="row"] .aif-col').nextElementSibling.textContent, "3:00", "在时长前面");
assert.equal((g.style.getPropertyValue("--aif-grid").match(/\[/g) || []).length, 5, "五列");
// 「显示更多」后新出现的行；行里没有歌曲链接时从 React 数据里认
const box = w.document.createElement("div"); box.innerHTML = rowHtml(3, true, false);
box.querySelector('[data-testid="tracklist-row"]').__reactFiber$x = { memoizedProps: {}, return: { memoizedProps: { uri: `spotify:track:${id(3)}` } } };
g.querySelector(".rows").appendChild(box.firstChild); await wait(1000);
assert.equal(dates(g), "2021-03-07,2022-03-07,2023-03-07");
assert.equal(asked, 3, "每首只问一次");
// 稳定后不再反复改页面
let muts = 0; const mo = new w.MutationObserver(() => muts++); mo.observe(mv, { childList: true, subtree: true, attributes: true }); await wait(500); mo.disconnect();
assert.equal(muts, 0);
// 窄窗口（没有播放次数那列）
g = show(rowHtml(1, false)); await wait(300);
assert.equal(dates(g), "2021-03-07");
assert.equal((g.style.getPropertyValue("--aif-grid").match(/\[/g) || []).length, 4);
// 在设置里关掉
w.AIFilter.settings.showDateColumn = false; nav.forEach((f) => f(loc)); await wait(500);
assert.equal(dates(g), ""); assert.ok(!g.hasAttribute("data-aif-grid"));
w.AIFilter.settings.showDateColumn = true;
// 作品列表页不处理
loc.pathname = "/artist/A1/discography/all"; g = show(rowHtml(1)); await wait(400);
assert.equal(dates(g), "");
// 点表头排序：在整个热门列表里排（不只是显示出来的几首），按 新→旧、旧→新、原顺序 轮换
loc.pathname = "/artist/A1";
let refreshed = 0; const registry = { _map: new Map([[Symbol("ListPlatformAPI"), 1]]), resolve: () => listApi };
const mount = async () => { // 模拟 Spotify：页面只显示前 5 首；刷新缓存时重新读列表
  const grid = show(""); const paint = async () => { const r = await listApi.getListContents(LIST, { offset: 0, limit: 50 }); grid.querySelector(".rows").innerHTML = r.data.slice(0, 5).map((t) => rowHtml(+t.uri.split(":")[2])).join(""); };
  grid.__reactFiber$x = { memoizedProps: { itemsCache: { invalidateCache: () => { refreshed++; paint(); } } }, dependencies: { firstContext: { memoizedValue: registry } }, return: { memoizedProps: { value: { list: { uri: LIST } } } } };
  grid.querySelector(".rows").innerHTML = songs.slice(0, 5).map((t) => rowHtml(+t.uri.split(":")[2])).join("");
  await wait(1000); return grid;
};
const years = (x) => dates(x).replace(/-03-07/g, "");
const head = (x) => x.querySelector(".aif-colh");
g = await mount();
assert.equal(head(g).textContent, "发行日期 ⇅"); assert.equal(years(g), "2024,2026,2025,2029,2027");
head(g).click(); await wait(1200);
assert.equal(head(g).textContent, "发行日期 ↓"); assert.equal(years(g), "2029,2028,2027,2026,2025");
// 播放顺序跟着排序走
await w.Spicetify.Platform.PlayerAPI.play({ uri: LIST }, {}, { skipTo: { uri: `spotify:track:${id(8)}`, uid: "u8" } });
assert.equal(plays.at(-1)[0].pages[0].items.map((t) => t.uid).join(), "u9,u8,u7,u6,u5,u4"); assert.equal(plays.at(-1)[2].skipTo.index, 1);
assert.equal(plays.at(-1)[0].pages[0].metadata.page_uri, LIST);
// 离开再回来：仍是排好的，而且只补刷新一次
refreshed = 0; g = await mount(); await wait(500);
assert.equal(years(g), "2029,2028,2027,2026,2025"); assert.equal(refreshed, 1);
head(g).click(); await wait(500); assert.equal(head(g).textContent, "发行日期 ↑"); assert.equal(years(g), "2024,2025,2026,2027,2028");
head(g).click(); await wait(500); assert.equal(head(g).textContent, "发行日期 ⇅"); assert.equal(years(g), "2024,2026,2025,2029,2027");
await w.Spicetify.Platform.PlayerAPI.play({ uri: LIST }, {}, {}); assert.ok(!plays.at(-1)[0].pages, "恢复后按 Spotify 自己的顺序播放");
console.log("artist: 全部通过"); process.exit(0);
