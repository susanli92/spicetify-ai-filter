// 播放量列和排序、添加日期格式（结构照用户电脑上 2026-12 的 Spotify：xpui-modules.js）。断言式。
// 列表组件用真的 React 渲染，存歌的 ref 和重画方式跟 Spotify 的旧列表一样，确认换顺序后页面真的跟着变。
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import "fake-indexeddb/auto";
import fs from "fs";
const dom = new JSDOM(`<body><div class="main-view-container"></div></body>`, { url: "https://xpui.app.spotify.com/", runScripts: "outside-only", pretendToBeVisual: true });
const w = dom.window; w.indexedDB = globalThis.indexedDB;
globalThis.window = w; globalThis.document = w.document;
const { default: React } = await import("react");
const { createRoot } = await import("react-dom/client");
const h = React.createElement;
const id = (n) => String(n).padStart(22, "0"), U = (n) => `spotify:track:${id(n)}`;
const PL = "spotify:playlist:PL1", notes = [], asked = [], nav = [], plays = [];
// 第 3 个字段是播放量，前面混一个别的字段；歌 4 没有数据
const COUNT = { 1: 1500, 2: 3000000000, 3: 20, 5: 999999 };
const varint = (n) => { const o = []; do { const b = n % 128; n = Math.floor(n / 128); o.push(n ? b | 128 : b); } while (n); return o; };
const pb = (n) => Uint8Array.from([0x08, ...varint(77), 0x18, ...varint(n)]);
let down = false;
const client = { fetch: async ({ extensionQuery: [q] }) => {
  if (q.extensionKind !== 185) return { extension: [] };
  if (down) throw new Error("down");
  asked.push(q.entityUri.length);
  return { extension: [{ extensionKind: 185, entityExtension: q.entityUri.map((u) => { const n = COUNT[+u.split(":")[2]]; return { entityUri: u, header: { statusCode: n ? 200 : 404 }, extensionData: n ? { value: pb(n) } : undefined }; }) }] };
} };
const songs = [1, 2, 3, 4, 5].map((n) => ({ uri: U(n), uid: "u" + n, name: "S" + n, artists: [], album: { name: "X", uri: "spotify:album:X" } }));
const loc = { pathname: "/playlist/PL1" };
w.Spicetify = { showNotification: (m) => notes.push(m), CosmosAsync: { get: async () => null }, Player: { data: null, addEventListener() {} },
  Platform: { History: { location: loc, listen: (f) => nav.push(f) }, AuthorizationAPI: { getState: async () => ({ token: null }) },
    PlayerAPI: { play: async (...a) => { plays.push(a); }, getState: () => null },
    PlaylistAPI: { _metadataExtensionsAPI: { _metadataServiceClient: client }, getEvents: () => ({ addListener() {}, emit() {} }), getContents: async (u, o) => { const off = o?.offset || 0; return { items: songs.slice(off, off + (o?.limit ?? 999)), totalLength: songs.length }; } } } };
w.fetch = async () => ({ ok: false, status: 404, json: async () => ({}), text: async () => "" });
w.eval(fs.readFileSync(new URL("../ai-filter.js", import.meta.url), "utf8"));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, what) => { for (let i = 0; i < 60; i++) { if (f()) return; await wait(50); } assert.fail("等不到：" + what); };
await until(() => w.AIFilter, "插件启动");
const mv = w.document.querySelector(".main-view-container");
let root = null;
const mount = (el) => { root?.unmount(); mv.innerHTML = "<section></section>"; root = createRoot(mv.firstChild); root.render(el); };
const $ = (s) => mv.querySelector(s), $$ = (s) => [...mv.querySelectorAll(s)];
const P = w.Spicetify.Platform;

// ---- 歌单 ----
const Added = ({ dateAdded }) => h("span", null, dateAdded > Date.now() - 864e5 * 7 ? "3 天前" : "2026年11月18日"); // 相对时间也要换掉
const Head = ({ children }) => h("div", { role: "columnheader" }, children);
const local = new Date(2025, 9, 20, 0, 30), recent = new Date(Date.now() - 864e5 * 3); // 半夜加的歌按电脑时区算
const Row = ({ n, i }) => h("div", { role: "row" }, h("div", { className: "main-trackList-trackListRow" },
  h("div", { role: "gridcell" }, i + 1), h("div", { role: "gridcell" }, h("a", { href: `/track/${id(n)}` }, "Song " + n)),
  h("div", { role: "gridcell" }, h(Added, { dateAdded: n === 1 ? recent : local })), h("div", { role: "gridcell" }, "3:00")));
const Playlist = ({ chart }) => h("div", { role: "grid", "aria-colcount": 4 },
  h("div", { role: "row", className: "main-trackList-trackListHeaderRow" }, h(Head, { key: "INDEX" }, "#"), h(Head, { key: "TITLE_AND_ARTIST" }, "x"), chart && h(Head, { key: "PLAYS" }, "再生回数"), h(Head, { key: "ADDED_AT" }, "追加日"), h(Head, { key: "DURATION" }, "t")),
  chart ? null : songs.map((s, i) => h(Row, { key: s.uid, n: i + 1, i })));
mount(h(Playlist)); 
const col = (k) => $$(`[role=gridcell][data-k="${k}"]`).map((c) => c.textContent).join("|");
await until(() => col("plays").includes("1,500"), "播放量");
assert.equal(col("plays"), "1,500|3,000,000,000|20||999,999");
assert.deepEqual(asked, [5], "一次要完，不逐首请求");
assert.deepEqual($$(".main-trackList-trackListHeaderRow > *").map((c) => c.textContent), ["#", "x", "追加日", "播放量", "发行日期", "t"]);
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
assert.deepEqual($$(".main-trackList-trackListRow > :nth-child(3)").map((c) => c.textContent), [ymd(recent), ...Array(4).fill("2025-10-20")]);
let muts = 0; const mo = new w.MutationObserver(() => muts++); mo.observe(mv, { childList: true, subtree: true, attributes: true, characterData: true }); await wait(400); mo.disconnect();
assert.equal(muts, 0, "稳定后不再反复改页面");
const head = () => $('.aif-colh[data-k="plays"]');
const view = async () => (await P.PlaylistAPI.getContents(PL, { offset: 0, limit: 100 })).items.map((t) => t.uid).join();
head().click(); await until(() => head().textContent === "播放量 ↓", "多→少");
assert.equal(await view(), "u2,u5,u1,u3,u4", "没有播放量的排最后");
await P.PlayerAPI.play({ uri: PL }, {}, { skipTo: { uid: "u5", uri: U(5), index: 4 } });
assert.equal(plays.at(-1)[0].pages[0].items.map((t) => t.uid).join(), "u2,u5,u1,u3,u4"); assert.equal(plays.at(-1)[2].skipTo.index, 1);
head().click(); await until(() => head().textContent === "播放量 ↑", "少→多"); assert.equal(await view(), "u3,u1,u5,u2,u4");
$('.aif-colh[data-k="date"]').click(); await until(() => $('.aif-colh[data-k="date"]').textContent.includes("↓"), "换成日期排序");
assert.equal(head().textContent, "播放量");
head().click(); await until(() => head().textContent === "播放量 ↓", "再换回播放量"); head().click(); await wait(100); head().click(); await wait(200);
assert.equal(await view(), "u1,u2,u3,u4,u5", "恢复原顺序");
w.AIFilter.settings.showPlaysColumn = false; nav.forEach((f) => f(loc)); await wait(500);
assert.equal($$('[data-k="plays"]').length, 0); assert.equal($$('[data-k="date"]').length, 6);
w.AIFilter.settings.showPlaysColumn = true;
// 排行榜歌单自带播放量：不重复加，点它自己的表头排序
mount(h(Playlist, { chart: true })); await until(() => $("[data-aif-plays]"), "自带的播放量表头");
assert.equal(head(), null);
$("[data-aif-plays] ").click(); await until(() => $('[data-aif-plays="desc"]'), "自带表头排序"); assert.equal(await view(), "u2,u5,u1,u3,u4");
$("[data-aif-plays]").click(); await wait(100); $("[data-aif-plays]").click(); await until(() => $('[data-aif-plays="none"]'), "恢复");

// ---- 旧的列表组件：歌曲存在组件的 ref 里 ----
function useCache({ items, nr, fetch }) {
  const busy = React.useRef(false);
  const ref = React.useRef(null);
  const build = (list, total) => { const a = Array.from({ length: total }, (_, index) => ({ value: list[index], index })); return { items: a, validItems: a, invalid: false, id: 0 }; };
  if (!ref.current) ref.current = build(items, nr);
  const [, tick] = React.useState(0);
  const last = React.useRef(items);
  if (last.current !== items) { last.current = items; ref.current = build(items, nr); }
  void busy;
  return { getItems: () => ref.current.validItems.map((x) => x.value), nrValidItems: ref.current.validItems.length, invalidateCache: () => tick((x) => x + 1), cacheAll: async () => { if (fetch) ref.current = build(await fetch(), nr); } };
}
const Table = ({ itemsCache, renderRow, header }) => h("div", { role: "grid", "aria-colcount": 4 }, header, itemsCache.getItems().map((t, i) => (t ? renderRow(t, i) : h("div", { key: "p" + i }, "…"))));
const S4 = React.memo(function S4({ tracks, nrTracks, fetchTracks, ...rest }) { return h(Table, { ...rest, itemsCache: useCache({ items: tracks, nr: nrTracks, fetch: fetchTracks }) }); });
const TRow = ({ t, i }) => h("div", { role: "row" }, h("div", { className: "main-trackList-trackListRow" }, h("div", { role: "gridcell" }, i + 1), h("div", { role: "gridcell" }, h("a", { href: `/track/${t.uri.split(":")[2]}` }, t.uri)), h("div", { role: "gridcell" }, t.playcount), h("div", { role: "gridcell" }, "3:00")));
const MemoRow = React.memo(TRow, (a, b) => a.t.uri === b.t.uri); // 音乐人热门的行只认地址，序号不会自己更新
const shown = () => $$(".main-trackList-trackListRow").map((r) => r.children[0].textContent + ":" + +r.querySelector("a").textContent.split(":")[2]).join();

// 专辑：多碟分隔行、没读完的歌、换版本的歌（linkedUri）
loc.pathname = "/album/ALB1"; const AL = "spotify:album:ALB1";
const T = (n, playcount, extra) => ({ type: "track", uri: U(n), uid: "a" + n, playcount, ...extra });
const album = [{ type: "AlbumDisc", discNumber: 1 }, T(11, "50"), T(12, "7000"), { type: "AlbumDisc", discNumber: 2 }, T(13, "900", { linkedUri: U(99) }), T(14, "0")];
const albumHead = h("div", { role: "row", className: "main-trackList-trackListHeaderRow" }, h(Head, { key: "INDEX" }, "#"), h(Head, { key: "TITLE_AND_ARTIST" }, "x"), h(Head, { key: "PLAYS" }, "再生回数"), h(Head, { key: "DURATION" }, "t"));
const albumRow = (t, i) => (t.type === "AlbumDisc" ? h("div", { key: "d" + i, className: "disc" }, "碟") : h(TRow, { key: i + t.uri, t, i }));
const Album = () => h(S4, { tracks: album.slice(0, 3), nrTracks: 6, fetchTracks: async () => album, renderRow: albumRow, header: albumHead });
mount(h(Album)); await until(() => $('[data-aif-plays="none"]'), "专辑表头");
assert.equal($$(".aif-col").length, 0, "专辑不加列");
const ap = () => $("[data-aif-plays]");
ap().click(); await until(() => shown() === "1:12,2:13,3:11,4:14", "专辑多→少"); assert.equal($$(".disc").length, 0);
await P.PlayerAPI.play({ uri: AL }, {}, { skipTo: { uid: "a13", uri: U(99), index: 4 } });
assert.equal(plays.at(-1)[0].pages[0].items.map((t) => +t.uri.split(":")[2]).join(), "12,99,11,14"); assert.equal(plays.at(-1)[2].skipTo.index, 1);
ap().click(); await until(() => shown() === "1:11,2:13,3:12,4:14", "专辑少→多");
mount(h(Album)); await until(() => shown() === "1:11,2:13,3:12,4:14", "重新打开专辑仍是排好的");
ap().click(); await until(() => shown() === "2:11,3:12,5:13,6:14", "专辑恢复"); assert.equal($$(".disc").length, 2);

// 音乐人热门：没有表头，先显示 3 首，点「显示更多」后全部显示
loc.pathname = "/artist/A1"; const AR = "spotify:artist:A1"; let more = null;
const pop = [T(21, 5), T(22, 40), T(23, 30), T(24, 99), T(25, 1)];
const row2 = (t, i) => h(MemoRow, { key: t.uri, t, i });
const Popular = ({ initialTracks }) => { const [all, set] = React.useState(false); more = () => set((x) => !x); const list = React.useMemo(() => (all ? initialTracks : initialTracks.slice(0, 3)), [all]); return h(S4, { tracks: list, nrTracks: list.length, renderRow: row2 }); };
mount(h(Popular, { uri: AR, nrTracks: 5, initialTracks: pop })); await until(head, "音乐人播放量表头");
assert.equal(head().textContent, "播放量 ⇅"); assert.equal(shown(), "1:21,2:22,3:23");
head().click(); await until(() => shown() === "1:24,2:22,3:23", "热门多→少，序号跟着变");
await until(() => head()?.textContent === "播放量 ↓", "热门表头箭头");
more(); await until(() => shown() === "1:24,2:22,3:23,4:21,5:25", "展开后仍是排好的");
await P.PlayerAPI.play({ uri: AR }, {}, { skipTo: { uri: U(22), index: 9 } });
assert.equal(plays.at(-1)[0].pages[0].items.length, 5); assert.equal(plays.at(-1)[2].skipTo.index, 1);
head().click(); await until(() => shown() === "1:25,2:21,3:23,4:22,5:24", "热门少→多"); await wait(150);
head().click(); await until(() => shown() === "1:21,2:22,3:23,4:24,5:25", "热门恢复");
await wait(300); muts = 0; mo.observe(mv, { childList: true, subtree: true, attributes: true, characterData: true }); await wait(400); mo.disconnect(); assert.equal(muts, 0);

// 接口坏了：说清楚，不乱排，也不一直重试
down = true; loc.pathname = "/playlist/PL2"; songs.splice(0, 5, { uri: U(31), uid: "x1" }, { uri: U(32), uid: "x2" });
mount(h("div", { role: "grid", "aria-colcount": 4 }, h("div", { role: "row", className: "main-trackList-trackListHeaderRow" }, ["#", "a", "b", "c"].map((x) => h("div", { role: "columnheader", key: x }, x))), h(Row, { n: 31, i: 0 })));
await until(head, "歌单 2 表头"); head().click(); await until(() => notes.some((n) => String(n).includes("没能拿到播放量")), "失败提示");
assert.equal(head().textContent, "播放量");
console.log("plays: 全部通过"); process.exit(0);
