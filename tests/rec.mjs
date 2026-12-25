// 播放栏「AI 推荐」按钮 + 推荐页的发行年份：没打开歌单也能用，默认当前歌曲、默认 2026
import { JSDOM } from "jsdom";
import "fake-indexeddb/auto";
import fs from "fs";
const dom = new JSDOM(`<body></body>`, { url: "https://xpui.app.spotify.com/", runScripts: "outside-only" });
const w = dom.window; w.indexedDB = globalThis.indexedDB;
const btns = {}, notes = [], radios = [], song = []; let analyzed = 0;
// 歌曲 T(n) 的电台是 T(n*10+1)…T(n*10+9)；个位数是 9 的歌是 2026 年，其余是 2016–2023 年
const tr = (n) => ({ uri: `spotify:track:${String(n).padStart(22, "0")}`, name: "Song " + n, artists: [{ name: "Art" + n, uri: "spotify:artist:A" + n }], album: null });
const numOf = (u) => +u.split(":").pop();
const yearOf = (n) => (n % 10 === 9 ? 2026 : 2015 + (n % 10));
const b62 = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const hexToNum = (h) => { let v = BigInt("0x" + h), s = ""; while (v) { s = b62[Number(v % 62n)] + s; v /= 62n; } return +s; };
const loc = { pathname: "/" };
w.Spicetify = { showNotification: (m) => notes.push(m), CosmosAsync: { get: async () => null },
  Player: { data: { item: tr(3) }, addEventListener: (e, fn) => { if (e === "songchange") song.push(fn); } },
  Playbar: { Button: class { constructor(l, i, fn) { btns[l.slice(0, 5)] = fn; } } },
  Platform: { History: { location: loc, listen() {} },
    LibraryAPI: { contains: async (...u) => u.map((x) => numOf(x) === 39) },
    AuthorizationAPI: { getState: async () => ({ token: { accessToken: "tok", accessTokenExpirationTimestampMs: Date.now() + 1e6 } }) },
    PlaylistAPI: { getEvents: () => ({ addListener() {} }), getContents: async (u) => {
      if (!u.includes("RADIO")) { if (!u.includes("collection")) analyzed++; return { items: [], totalLength: 0 }; }
      const n = +u.split("RADIO")[1]; radios.push(n);
      return { items: [tr(n), ...Array.from({ length: 9 }, (_, i) => tr(n * 10 + i + 1))] };
    } },
    PlayerAPI: { play: async () => {} } } };
w.fetch = async (url) => {
  const mk = (b) => ({ ok: true, status: 200, json: async () => b, text: async () => "" });
  let m = String(url).match(/seed_to_playlist\/spotify:track:(\d+)/);
  if (m) return mk({ mediaItems: [{ uri: "spotify:playlist:RADIO" + +m[1] }] });
  m = String(url).match(/metadata\/4\/track\/([0-9a-f]+)/);
  if (m) return mk({ album: { date: { year: yearOf(hexToNum(m[1])) } } });
  return { ok: false, status: 404, json: async () => ({}), text: async () => "" };
};
w.eval(fs.readFileSync(new URL("../ai-filter.js", import.meta.url), "utf8"));
for (let i = 0; i < 30 && !w.AIFilter; i++) await new Promise((r) => setTimeout(r, 100));
const $ = (s) => w.document.querySelector(s);
const seed = () => $('[data-a="seed"]'), ranges = () => [...w.document.querySelectorAll('[data-a="recyear"] input')];
const find = async () => { radios.length = 0; $('[data-a="go"]').click(); for (let i = 0; i < 100 && $('[data-a="go"]').disabled; i++) await new Promise((r) => setTimeout(r, 50));
  return [...w.document.querySelectorAll(".aif-track")].map((x) => numOf(x.dataset.u)); };
console.log("REC buttons:", Object.keys(btns).join(" | "));
btns["AI 推荐"]();
console.log("REC open:", $(".aif-tab.on")?.textContent, "| seed:", seed().value, seed().selectedOptions[0].textContent, "| year:", $('[data-a="recyval"]').textContent, "| old checkbox:", !!$('[data-a="apf"]'));
let got = await find();
console.log("REC 2026:", got.length, "all 2026:", got.every((n) => yearOf(n) === 2026), "| no liked/seed:", !got.includes(39) && !got.includes(3), "| radios:", radios.length, "| analyzed:", analyzed);
const drag = (i, v) => { const el = ranges()[i]; el.value = v; el.oninput(); el.onchange(); };
drag(0, 2020); console.log("REC drag:", $('[data-a="recyval"]').textContent);
got = await find(); console.log("REC 2020-2026:", got.length, "in range:", got.every((n) => yearOf(n) >= 2020));
drag(1, 2018); console.log("REC push:", $('[data-a="recyval"]').textContent, ranges().map((r) => r.value).join());
drag(0, 1980); drag(1, 2026); console.log("REC any:", $('[data-a="recyval"]').textContent);
got = await find(); console.log("REC any found:", got.length, "| radios:", radios.length);
w.Spicetify.Player.data.item = tr(5); song.forEach((f) => { try { f(); } catch (_) {} });
console.log("REC songchange:", seed().selectedOptions[0].textContent);
btns["AI 推荐"](); console.log("REC toggle closed:", !$(".aif-panel"));
w.Spicetify.Player.data = null; btns["AI 推荐"](); await find(); console.log("REC nothing playing:", notes.at(-1));
process.exit(0);
