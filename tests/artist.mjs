// 音乐人主页「热门」列表的发行日期（结构照 2026-12 的 Spotify 网页版：没有表头）。断言式。
import { JSDOM } from "jsdom";
import "fake-indexeddb/auto";
import assert from "assert";
import fs from "fs";
const dom = new JSDOM(`<body><div class="main-view-container"></div></body>`, { url: "https://xpui.app.spotify.com/", runScripts: "outside-only", pretendToBeVisual: true });
const w = dom.window; w.indexedDB = globalThis.indexedDB;
const id = (n) => String(n).padStart(22, "0");
const loc = { pathname: "/artist/A1" }; const nav = []; let asked = 0;
w.Spicetify = { showNotification() {}, CosmosAsync: { get: async () => null }, Player: { data: null, addEventListener() {} },
  Platform: { History: { location: loc, listen: (f) => nav.push(f) },
    AuthorizationAPI: { getState: async () => ({ token: { accessToken: "tok", accessTokenExpirationTimestampMs: Date.now() + 1e6 } }) },
    PlaylistAPI: { getContents: async () => ({ items: [] }), getEvents: () => ({ addListener() {} }) }, PlayerAPI: { play: async () => {} } } };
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
const dates = (g) => [...g.querySelectorAll(".aif-col")].map((c) => c.textContent).join();

let g = show(rowHtml(1) + rowHtml(2)); await wait(1200);
assert.equal(dates(g), "2021-03-07,2022-03-07");
assert.equal(g.querySelector(".aif-col").nextElementSibling.textContent, "3:00", "在时长前面");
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
console.log("artist: 全部通过"); process.exit(0);
