const decodeSong = (h) => JSON.parse(Buffer.from(h.slice(3), "base64url").toString()); // 和 music-stems 的 dsp.js 同样的格式
import { JSDOM } from "jsdom";
import "fake-indexeddb/auto";
import fs from "fs";
const dom = new JSDOM(`<body><footer class="Root__now-playing-bar"><div data-testid="now-playing-widget"></div></footer><div class="main-view-container"><div data-testid="action-bar-row"><div><div role="search"></div></div></div></div></body>`, { url: "https://xpui.app.spotify.com/playlist/PL1", runScripts: "outside-only" });
const w = dom.window;
w.indexedDB = globalThis.indexedDB;
const items = [];
for (let i = 0; i < 30; i++) items.push({ uri: `spotify:track:T${i}`, uid: "u" + i, name: "Song " + i, artists: [{ name: "Art" + (i % 3), uri: "spotify:artist:A" + (i % 3) }], album: { name: "Alb", uri: "spotify:album:X", images: [] }, duration: { milliseconds: 200000 } });
let listeners = [];
let mbCalls = 0; const oaCalls = []; let cloudCalls = 0; const dbCalls = []; const notes = []; const gemCalls = []; let ctxItem = null; let songListener = null;
const original = async (uri, opts) => { const o = opts?.offset || 0, l = opts?.limit ?? items.length; return { items: items.slice(o, o + l), totalLength: items.length }; };
w.Spicetify = {
  Player: { data: { item: { uri: "spotify:track:T3", name: "Song 3", artists: [{ name: "Art0" }] } }, addEventListener: (e, fn) => { if (e === "songchange") { const prev = songListener; songListener = prev ? (() => { prev(); fn(); }) : fn; } }, playUri: async () => {} },
  ContextMenu: { Item: class { constructor(n, fn, sh) { ctxItem = { n, fn, sh }; } register() {} } },
  showNotification: (m, e) => notes.push(m),
  CosmosAsync: { get: async (u) => { if (u.includes("/v1/artists")) return { artists: ["A0","A1","A2"].map((id,i)=>({id, genres: [["tech house","house"],["melodic techno"],["k-pop"]][i]})) }; return null; } },
  Platform: {
    History: { location: { pathname: "/playlist/PL1" }, listen: () => {} },
    PlaylistAPI: { getContents: original, getEvents: () => ({ addListener: () => {}, emit: () => {} }),
      _metadataExtensionsAPI: { _metadataServiceClient: { fetch: async (q) => ({ extension: [{ extensionKind: 6, entityExtension: q.extensionQuery[0].entityUri.map((u) => {
        const i = +u.split(":T")[1]; const names = i % 2 ? ["spotify:concept:afro_house", "deep house"] : ["peak time techno"];
        const parts = []; for (const n of names) { const nb = [...Buffer.from(n)]; const sc = Buffer.alloc(4); sc.writeFloatLE(0.8);
          const inner = [0x0a, nb.length, ...nb, 0x15, ...sc]; parts.push(0x0a, inner.length, ...inner); }
        return { entityUri: u, header: { statusCode: 200 }, extensionData: { value: new Uint8Array(parts) } }; }) }] }) } } },
    PlayerAPI: { play: async (ctx, o, opts) => ({ ctx, opts }) },
    AuthorizationAPI: { getState: async () => ({ token: { accessToken: "tok", accessTokenExpirationTimestampMs: Date.now() + 1e6 } }) },
  },
};
w.fetch = async (url, opts) => {
  const m = String(url).match(/metadata\/4\/track\/([0-9a-f]+)/);
  const mk = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => "" });
  if (m) return mk({ name: "Song", artist: [{ name: "Art0" }], duration: 200000, preview: [{ file_id: "abc123", format: "MP3_96" }], album: { date: { year: 2020 + (parseInt(m[1].slice(-2), 16) % 7), month: 3 } }, popularity: 40, external_id: [{ type: "isrc", id: "I" + m[1].slice(-6) }] });
  if (String(url).includes("p.scdn.co/mp3-preview")) return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array(20000).buffer };
  if (String(url).includes("generativelanguage")) { gemCalls.push(String(url)); if (gemCalls.length <= 2) return { ok: false, status: 503, json: async () => ({}), text: async () => "overloaded" }; return mk({ candidates: [{ content: { parts: [{ text: JSON.stringify({ moods: ["忧郁", "梦幻"], scenes: ["深夜开车", "下雨天窗边"], vibe: "凌晨空荡的高架上，路灯一盏盏掠过", genres: ["Melodic Techno"], instruments: ["合成器 pad"], vocal: "无人声", energy: 55 }) }] } }] }); }
  if (String(url).includes("musicbrainz.org/ws/2/recording")) { mbCalls++; const q = decodeURIComponent(String(url).split("query=")[1].split("&")[0]); const isrcs = [...q.matchAll(/isrc:(\w+)/g)].map(x=>x[1]); return mk({ recordings: isrcs.map(i => ({ isrcs: [i], tags: [{ name: "minimal techno", count: 2 }] })) }); }
  if (String(url).includes("volces.com") && global.quotaOut) return { ok: false, status: 429, json: async () => ({}), text: async () => JSON.stringify({ error: { code: "SetLimitExceeded", message: "Your account has reached the set inference limit" } }) };
  if (String(url).includes("volces.com/api/v3/responses")) { const b = JSON.parse(opts.body); dbCalls.push(b.input[0].content.map(c=>c.type).join("+") + (b.thinking ? ":think-" + b.thinking.type : ""));
    if (b.instructions.includes("提炼出能概括")) return mk({ output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ keywords: ["唱片店","书店"] }) }] }] });
    if (b.instructions.includes("DJ 和音乐编辑")) return mk({ usage: { input_tokens: 900, output_tokens: b.reasoning ? 3000 : 250, output_tokens_details: { reasoning_tokens: b.reasoning ? 2700 : 0 } }, output: [{ type: "reasoning", content: [{ type: "summary_text", text: "SHOULD NOT APPEAR" }] }, { type: "message", content: [{ type: "output_text", text: JSON.stringify({ moods: ["亢奋","躁动","狂热"], scenes: ["地下派对","健身冲刺","在书店角落翻唱片"], sceneKeys: ["书店","派对"], vibe: "豆包：重低音拉满", genres: ["electro house"], instruments: { Drums: ["Punchy Kick（短促底鼓）", "Hi-Hat（踩镲）"], Bass: ["Gritty Synth Bass（颗粒合成贝斯）"], Vocal: [], Melody: ["Crisp Electronic Pluck（清脆电子拨弦）"] }, vocal: "男声", energy: 91 }) }] }] }); return mk({ output: [{ type: "message", content: [{ type: "output_text", text: "### 一句话总结\n**Melodic techno**，滚动贝斯\n### 节奏与律动\n- 124 BPM 四四拍\n- 开放镲在反拍" }] }] }); }
  if (String(url).includes("api.openai.com/v1/responses")) { const b = JSON.parse(opts.body); oaCalls.push(b.model + ":" + b.input[0].content.map(c=>c.type).join("+") + (b.reasoning ? ":" + b.reasoning.effort : "")); return mk({ usage: { input_tokens: 700, output_tokens: 300 }, output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ moods: ["冷峻"], scenes: ["凌晨地下仓库"], vibe: "OpenAI：工业感的低频推着人往前走", genres: ["techno"], energy: 80 }) }] }] }); }
  if (String(url).includes("turso-genre-proxy")) { cloudCalls++; return mk({ A0: { spotify_genres: ["tech house","house"], genres: ["afro tech"], lastfm_genres: ["chill","house"] }, A1: { spotify_genres: ["melodic techno"] }, A2: { spotify_genres: ["k-pop"] } }); }
  if (String(url).includes("everynoise")) return mk(Object.fromEntries(["A0","A1","A2"].map((a,i)=>[a, [["afro tech"],["organic house"],["k-pop girl group"]][i]])));
  const f = String(url).match(/audio-features\/T(\d+)/);
  if (f) { const i = +f[1]; return mk({ tempo: 110 + i, energy: (i % 10) / 10, valence: i % 2 ? 0.8 : 0.2, danceability: 0.8, instrumentalness: i % 3 ? 0.9 : 0.01, acousticness: (i%5)/5, key: i % 12, mode: i % 2 }); }
  return { ok: false, status: 404, json: async () => ({}), text: async () => "" };
};
w.localStorage.setItem("aif:settings:v1", JSON.stringify({ srcMusicBrainz: true, srcEssentia: false }));
const progressSeen = [];
w.tf = { setBackend: async()=>{}, ready: async()=>{}, getBackend: ()=>"webgl" };
w.EssentiaWASM = async () => ({});
w.EssentiaModel = { EssentiaTFInputExtractor: class { constructor(){ this.essentia = { FrameGenerator: () => ({ size: () => 300, get: () => [], delete(){} }) }; } vectorToArray(){ return []; } compute(){ return { melSpectrum: new Array(96).fill(0) }; } },
  TensorflowMusiCNN: class { constructor(tf, url){ this.url = url; } async initialize(){} async predict(f){ const n = this.url.includes("discogs") ? 400 : 2; return [Array.from({length:n},(_,i)=> this.url.includes("discogs") ? (i===150?0.7:i===151?0.3:0.01) : (i===0?0.8:0.2))]; } } };
w.OfflineAudioContext = class { async decodeAudioData(){ const d = new Float32Array(16000*30); return { numberOfChannels:1, length:d.length, getChannelData:()=>d }; } };
w.eval(fs.readFileSync(new URL("../ai-filter.js", import.meta.url), "utf8"));
await new Promise(r => setTimeout(r, 800));
const btn = w.document.querySelector(".aif-btn");
console.log("button injected:", !!btn, btn?.parentElement?.innerHTML.slice(0, 60));
btn.click();
for (let i = 0; i < 40 && !w.AIFilter.analyses.size; i++) await new Promise(r => setTimeout(r, 200));
for (let i = 0; i < 40 && !w.AIFilter.analyses.get("spotify:playlist:PL1")?.facets.genres.some(g=>g[0]==="minimal techno"); i++) await new Promise(r => setTimeout(r, 300));
const a = w.AIFilter.analyses.get("spotify:playlist:PL1");
console.log("MB batch calls:", mbCalls, "minimal techno facet:", JSON.stringify(a.facets.genres.find(g=>g[0]==="minimal techno")));
console.log("CLOUD calls:", cloudCalls, "| sources:", JSON.stringify(Object.keys(a.records[0].genreSrc)), "| moods has 放松:", a.facets.moods.some(m=>m[0]==="放松"));
console.log("analyzed:", a?.records.length, "coverage", JSON.stringify(a?.facets.coverage));
console.log("genres", JSON.stringify(a.facets.genres), "moods", JSON.stringify(a.facets.moods.slice(0,5)), "keys", a.facets.keys.length, "bpm", a.facets.bpm, "year", a.facets.year);
console.log("sample rec", JSON.stringify({g:a.records[1].genres,m:a.records[1].moods,c:a.records[1].camelot,v:a.records[1].vocal,y:a.records[1].meta.year}));
console.log("SRC chips:", [...w.document.querySelectorAll(".aif-srcchip")].map(c=>c.textContent+(c.classList.contains("inc")?"✓":"")).join(" | "));
[...w.document.querySelectorAll(".aif-srcchip")].find(c=>c.dataset.src==="spotifyTrack").click();
await new Promise(r=>setTimeout(r,200));
console.log("SRC after off:", [...w.document.querySelectorAll(".aif-srcchip")].map(c=>c.dataset.src+(c.classList.contains("inc")?"✓":"")).join(" "), "| genres:", [...w.document.querySelectorAll('.aif-chip[data-k="genre"]')].map(c=>c.dataset.v).join(","));
w.document.querySelector('[data-src="__all"]').click();
await new Promise(r=>setTimeout(r,200));
console.log("SRC after all:", w.AIFilter.settings.genreSources, [...w.document.querySelectorAll('.aif-chip[data-k="genre"]')].length);
// click genre chip "melodic techno"
const chip = [...w.document.querySelectorAll(".aif-chip")].find(c => c.dataset.v === "melodic techno");
chip.click();
await new Promise(r => setTimeout(r, 600));
const res = await w.Spicetify.Platform.PlaylistAPI.getContents("spotify:playlist:PL1", { offset: 0, limit: 50 });
console.log("view filtered:", res.totalLength, res.items.map(i => i.uri).slice(0, 4));
console.log("count text:", w.document.querySelector(".aif-count").textContent);
// simulate Sort-Play overriding play with a wrapper that calls the original directly
const origPlay = async (ctx, o, opts) => ({ ctx, opts });
w.Spicetify.Platform.PlayerAPI.play = async function (c, o, opts) { return origPlay(c, o, opts); };
await new Promise(r => setTimeout(r, 1800));
console.log("HOOK restored:", !!w.Spicetify.Platform.PlayerAPI.play.__aif);
let lastPlayed = null; const prevOrig = origPlay;
const play = await w.Spicetify.Platform.PlayerAPI.play({ uri: "spotify:playlist:PL1" }, {}, { skipTo: { uri: "spotify:track:T4" } });
console.log("PLAYBTN enabled:", !w.document.querySelector('[data-a="playf"]').disabled);
w.document.querySelector('[data-a="shuf"]').click(); await new Promise(r=>setTimeout(r,400));
console.log("PLAYBTN note:", notes.filter(n=>String(n).includes("正在播放")));
console.log("play pages:", play.ctx.pages[0].items.length, "skipTo index", play.opts.skipTo.index);
// BPM range input
const bpmIn = w.document.querySelector('.aif-range[data-key="bpm"] input[data-i="0"]'); bpmIn.value = "125"; bpmIn.dispatchEvent(new w.Event("input"));
console.log("bpm label:", w.document.querySelector('[data-val="bpm"]').textContent);
const ac = w.document.querySelector('.aif-range[data-key="acoustic"] input[data-i="1"]'); console.log("acoustic slider exists:", !!ac, "label:", w.document.querySelector('[data-val="acoustic"]').textContent);
await new Promise(r => setTimeout(r, 600));
console.log("after bpm>=125 count:", w.document.querySelector(".aif-count").textContent);
// genre search rerender keeps value
const gs = w.document.querySelector('[data-a="gsearch"]'); gs.value = "house"; gs.dispatchEvent(new w.Event("input"));
await new Promise(r => setTimeout(r, 400));
w.document.querySelector('[data-sel="genre:all"]').click(); await new Promise(r=>setTimeout(r,400));
console.log("SELALL inc chips:", [...w.document.querySelectorAll('.aif-chip.inc[data-k="genre"]')].map(c=>c.dataset.v).join(","), "|", w.document.querySelector(".aif-count").textContent);
w.document.querySelector('[data-sel="genre:none"]').click(); await new Promise(r=>setTimeout(r,400));
console.log("SELNONE inc:", w.document.querySelectorAll('.aif-chip.inc[data-k="genre"]').length, "| key section gone:", !w.document.body.textContent.includes("调性（Camelot"), "| artist input gone:", !w.document.querySelector('[data-a="artists"]'));
w.document.querySelector('[data-sel="mood:all"]').click(); await new Promise(r=>setTimeout(r,300));
console.log("MOOD all inc:", w.document.querySelectorAll('.aif-chip.inc[data-k="mood"]').length);
w.document.querySelector('[data-sel="mood:none"]').click(); await new Promise(r=>setTimeout(r,300));
console.log("genre search kept:", w.document.querySelector('[data-a="gsearch"]').value, [...w.document.querySelectorAll('.aif-chip[data-k="genre"]')].map(c=>c.dataset.v));
w.document.querySelector('[data-a="reset"]').click();
await new Promise(r => setTimeout(r, 300));
const res2 = await w.Spicetify.Platform.PlaylistAPI.getContents("spotify:playlist:PL1");
console.log("after reset:", res2.totalLength, "notes:", notes);
w.AIFilter.settings.geminiKey="g"; w.AIFilter.settings.doubaoKey="d"; w.AIFilter.settings.tagProvider="gemini";
w.document.querySelector('[data-tab="tag"]').click();
await new Promise(r=>setTimeout(r,300));
w.document.querySelector('.aif-foot [data-a="now"]').click();
for (let i=0;i<40 && !w.document.querySelector(".aif-vibe");i++) await new Promise(r=>setTimeout(r,300));
console.log("TAG card:", w.document.querySelector(".aif-vibe")?.textContent, "| gemini calls", gemCalls.length);
console.log("TAG src note:", [...w.document.querySelectorAll(".aif-body .aif-note")].map(n=>n.textContent.trim()).find(t=>t.includes("试听")));
w.AIFilter.settings.doubaoKey = "d"; w.document.querySelector('[data-tab="filter"]').click(); w.document.querySelector('[data-tab="tag"]').click();
await new Promise(r=>setTimeout(r,200));
w.document.querySelector('[data-a="prod"]').click();
await new Promise(r=>setTimeout(r,800));
console.log("DOUBAO:", dbCalls, "|", w.document.querySelector(".aif-md")?.innerHTML.slice(0,140), "|", [...w.document.querySelectorAll(".aif-body .aif-note")].map(n=>n.textContent.trim()).find(t=>t.includes("豆包听")));
w.AIFilter.settings.tagProvider="auto"; w.document.querySelector('[data-tab="filter"]').click(); w.document.querySelector('[data-tab="tag"]').click();
w.document.querySelector('.aif-foot [data-a="now"]').click();
for (let i=0;i<20 && !(w.document.querySelector(".aif-vibe")?.textContent||"").includes("豆包");i++) await new Promise(r=>setTimeout(r,200));
console.log("DOUBAO TAG:", w.document.querySelector(".aif-vibe")?.textContent, "| note:", [...w.document.querySelectorAll(".aif-body .aif-note")].map(n=>n.textContent.trim()).find(t=>t.includes("试听")));
console.log("DB CALLS ALL:", JSON.stringify(dbCalls));
console.log("NOWBAR:", w.document.querySelector(".aif-nowbar")?.textContent);
console.log("ctx menu:", ctxItem?.n, ctxItem?.sh(["spotify:track:T5"]));
await ctxItem.fn(["spotify:track:T5"]);
w.document.querySelector('[data-tab="filter"]').click();
console.log("scene chips:", [...w.document.querySelectorAll('.aif-chip[data-k="scene"]')].map(c=>c.textContent));
const sc=[...w.document.querySelectorAll('.aif-chip[data-k="scene"]')].find(c=>c.dataset.v==="派对"); sc.click();
await new Promise(r=>setTimeout(r,500));
console.log("LEARNED:", JSON.stringify(w.AIFilter.settings.learnedScenes), "| learned chips:", [...w.document.querySelectorAll('.aif-chip[data-learned]')].map(c=>c.textContent).join(","), "| uncovered note:", !!w.document.querySelector('[data-a="orgscene"]'));
{ const an = w.AIFilter.analyses.get("spotify:playlist:PL1"); const r = an.records[7]; r.aiTags = { scenes: ["在唱片店淘碟"], moods: [] }; w.AIFilter.finalizeRecord(r); an.facets = w.AIFilter.facetsOf(an.records);
  w.document.querySelector('[data-tab="ai"]').click(); w.document.querySelector('[data-tab="filter"]').click();
  console.log("UNCOVERED btn:", !!w.document.querySelector('[data-a="orgscene"]'));
  w.document.querySelector('[data-a="orgscene"]').click(); await new Promise(r=>setTimeout(r,500));
  console.log("ORGANIZED:", JSON.stringify(w.AIFilter.settings.learnedScenes), "| chips:", [...w.document.querySelectorAll('.aif-chip[data-learned]')].map(c=>c.textContent).join(","), "| btn gone:", !w.document.querySelector('[data-a="orgscene"]'));
  const lc=[...w.document.querySelectorAll('.aif-chip[data-learned]')].find(c=>c.dataset.v==="唱片店"); lc.dispatchEvent(new w.MouseEvent("contextmenu",{bubbles:true}));
  console.log("DELETED:", JSON.stringify(w.AIFilter.settings.learnedScenes)); }
console.log("scene filter count:", w.document.querySelector(".aif-count").textContent);
w.document.querySelector('[data-a="reset"]').click();
w.document.querySelector('[data-tab="tag"]').click();
console.log("batch btn:", w.document.querySelector('.aif-foot [data-a="batch"]')?.textContent);
w.AIFilter.settings.aiKey="k"; w.AIFilter.settings.aiProvider="openai";
const of=w.fetch; w.fetch=async(url,opts)=>{ if(String(url).includes("chat/completions")){ const body=JSON.parse(opts.body); const sys=body.messages[0].content;
  const content = sys.includes("筛选条件") ? '```json\n{"genres":["melodic techno"],"bpm":[null,130],"needPick":true,"explain":"暗一点的 techno"}\n```' : '{"pick":[0,1]}';
  return {ok:true,status:200,json:async()=>({choices:[{message:{content}}]})}; } return of(url,opts); };
w.document.querySelector('[data-tab="ai"]').click();
const q=w.document.querySelector('[data-a="q"]'); q.value="暗一点的 techno"; q.dispatchEvent(new w.Event("input"));
w.document.querySelector('.aif-foot [data-a="go"]').click();
await new Promise(r=>setTimeout(r,1200));
console.log("AI result count:", w.document.querySelector(".aif-count")?.textContent, "notes", notes);
const r3 = await w.Spicetify.Platform.PlaylistAPI.getContents("spotify:playlist:PL1");
console.log("AI view:", r3.totalLength);
global.quotaOut = true; w.AIFilter.settings.tagProvider = "doubao";
w.document.querySelector('[data-tab="filter"]').click(); w.document.querySelector('[data-tab="tag"]').click();
const t0 = Date.now(); w.document.querySelector('.aif-foot [data-a="batch"]').click();
for (let i=0;i<30 && !notes.some(n=>String(n).includes("批量打标签结束"));i++) await new Promise(r=>setTimeout(r,200));
console.log("QUOTA stop:", notes.filter(n=>String(n).includes("批量打标签")).map(n=>String(n).slice(0,70)), "in", Date.now()-t0, "ms");
try { const t = await w.AIFilter.tagTrack("spotify:track:T21", { force: true }); console.log("QUOTA direct: no error?", JSON.stringify(t).slice(0,120), w.AIFilter.settings.tagProvider, w.AIFilter.settings.doubaoKey); } catch (e) { console.log("QUOTA direct:", e.code, "|", e.message.slice(0, 60)); }
global.quotaOut = false;
w.document.querySelector('[data-tab="filter"]').click(); w.document.querySelector('[data-tab="tag"]').click();
console.log("NOWBAR roles:", [...w.document.querySelectorAll(".aif-nb-roles > .aif-nb-row")].map(x=>x.querySelector(".aif-nb-role").textContent+"="+x.querySelectorAll(".aif-nb-chip").length).join(" "));
{ const nb = w.document.querySelector(".aif-nowbar"), l = nb.querySelector("a.aif-snd"); const tab = () => w.document.querySelector(".aif-tab.on")?.dataset.tab;
  w.document.querySelector('[data-tab="filter"]').click(); l.addEventListener("click", (e) => e.preventDefault()); l.click(); const a1 = tab(); nb.querySelector(".aif-nb-vibe").click();
  console.log("NOWBAR splice:", l.href, "| click link:", a1, "| click card:", tab()); }
if (process.env.DUMP) fs.writeFileSync(process.env.DUMP, w.document.head.innerHTML + w.document.querySelector(".aif-nowbar").outerHTML);
w.AIFilter.settings.openaiKey = "sk-test";
w.document.querySelector('[data-a="cmp"]').click();
[...w.document.querySelectorAll(".aif-modal label.aif-chip")].find(l=>l.textContent.includes("Astra · 少量"))?.click();
console.log("CMP chips:", [...w.document.querySelectorAll(".aif-modal label.aif-chip")].map(l=>l.textContent+(l.classList.contains("inc")?"✓":"")).join(" | "));
w.document.querySelector('[data-a="mrun"]').click();
for (let i=0;i<40 && w.document.querySelector('[data-a="mrun"]')?.disabled;i++) await new Promise(r=>setTimeout(r,200));
console.log("CMP cards:", [...w.document.querySelectorAll(".aif-mcard")].map(c=>c.querySelector(".aif-mtitle").textContent+" => "+c.querySelector(".aif-note").textContent).join("\n   "));
w.document.querySelector('[data-use="t22-high"]').click();
console.log("CMP splice:", [...w.document.querySelectorAll(".aif-mcard a.aif-snd")].map(a=>decodeURIComponent(a.hash)).join(" "));
if (process.env.DUMP) fs.writeFileSync(process.env.DUMP+".cmp", w.document.head.innerHTML + w.document.querySelector(".aif-modal").outerHTML);
console.log("CMP ess card:", [...w.document.querySelectorAll(".aif-mcard")].find(c=>c.textContent.includes("Essentia"))?.textContent.replace(/\s+/g," ").slice(0,200));
console.log("OA calls:", oaCalls, "| card:", [...w.document.querySelectorAll(".aif-mcard")].find(c=>c.textContent.includes("Astra"))?.querySelector(".aif-vibe")?.textContent);
w.document.querySelector('[data-use="oa-astra-low"]').click();
console.log("OA set:", w.AIFilter.settings.tagProvider, w.AIFilter.settings.openaiAudioModel, w.AIFilter.settings.openaiTagEffort);
w.AIFilter.settings.tagProvider = "doubao";
console.log("CMP set:", w.AIFilter.settings.tagProvider, w.AIFilter.settings.doubaoTagModel, w.AIFilter.settings.doubaoTagEffort, w.AIFilter.settings.doubaoTagNoThinking);
w.document.querySelector('[data-a="mclose"]').click();
w.AIFilter.settings.tagProvider = "doubao";
w.document.querySelector('[data-tab="filter"]').click(); w.document.querySelector('[data-a="reset"]').click(); w.document.querySelector('[data-tab="tag"]').click();
console.log("RETAG dbg: tagged", w.AIFilter.analyses.get("spotify:playlist:PL1").records.filter(r=>r.aiTags).length, "| sec:", [...w.document.querySelectorAll(".aif-sec")].map(x=>x.querySelector(".aif-lbl")?.textContent).join(","));
const rb = () => w.document.querySelector('[data-a="retagAll"]');
console.log("RETAG btn:", rb()?.textContent, "| other:", w.document.querySelector('[data-a="retagOther"]')?.textContent);
rb().click(); console.log("RETAG confirm:", rb()?.textContent);
const before = dbCalls.length; const nb = notes.length; rb().click();
for (let i=0;i<60 && !notes.slice(nb).some(n=>String(n).includes("批量打标签结束："));i++) await new Promise(r=>setTimeout(r,300));
console.log("RETAG calls:", dbCalls.length - before, "| last note:", notes.filter(n=>String(n).includes("批量打标签结束")).at(-1));
w.document.querySelector('[data-tab="filter"]').click(); w.document.querySelector('[data-tab="tag"]').click();
w.AIFilter.refreshNowTag ? await w.AIFilter.refreshNowTag() : 0;
console.log("NOWBAR:", w.document.querySelector(".aif-nowbar")?.className, "|", w.document.querySelector(".aif-nowbar")?.textContent.replace(/\s+/g," ").slice(0,160));
w.AIFilter.settings.openaiKey = "sk-test";
const ps = w.document.querySelector('[data-a="prodprov"]'); ps.value = "openai:"; ps.dispatchEvent(new w.Event("change"));
console.log("PROD prov:", w.AIFilter.settings.prodProvider, JSON.stringify(w.AIFilter.settings.openaiProdEffort), "| btn:", w.document.querySelector('[data-a="prod"]')?.disabled);
const oa0 = oaCalls.length; w.document.querySelector('[data-a="prod"]').click();
for (let i=0;i<40 && oaCalls.length===oa0;i++) await new Promise(r=>setTimeout(r,200));
await new Promise(r=>setTimeout(r,500));
console.log("PROD oa calls:", oaCalls.slice(oa0), "| md:", w.document.querySelector(".aif-md")?.nextElementSibling?.textContent.trim().slice(0,80));
{ const h = w.document.querySelector('[data-a="stems"]')?.href || ""; const o = decodeSong(h.slice(h.indexOf("#"))); console.log("STEMS link:", h.split("#")[0], "| song:", o?.t, "-", o?.a, "| analysis chars:", o?.p?.length); }
w.document.querySelector('[data-tab="filter"]').click();
const msc = () => [...w.document.querySelectorAll("[data-msrc]")].map(x=>x.dataset.msrc+(x.classList.contains("inc")?"+":"-")+x.querySelector("small").textContent).join(",");
console.log("MOODSRC:", msc(), "| moods:", w.AIFilter.analyses.get("spotify:playlist:PL1").facets.moods.length);
for (const k of ["data","tags"]) w.document.querySelector(`[data-msrc="${k}"]`)?.click();
console.log("MOODSRC ai only:", msc(), "| moods:", w.AIFilter.analyses.get("spotify:playlist:PL1").facets.moods.map(x=>x[0]).join("/"));
w.document.querySelector('[data-msrc="ai"]')?.click(); console.log("MOODSRC last:", notes.at(-1));
w.AIFilter.settings.moodSources = null;
w.document.querySelector('[data-tab="tag"]').click(); w.document.querySelector('[data-tab="filter"]').click();
const ic = [...w.document.querySelectorAll('.aif-chip')].filter(x=>x.dataset.k==="inst" || x.getAttribute("data-kind")==="inst");
console.log("INST facets:", JSON.stringify(w.AIFilter.analyses.get("spotify:playlist:PL1").facets.instruments), "| chips:", ic.length, "| html has:", w.document.body.innerHTML.includes("音色 / 乐器"));
if (ic[0]) { ic[0].click(); await new Promise(r=>setTimeout(r,1200)); console.log("INST f:", JSON.stringify(w.AIFilter.filters?.get?.("spotify:playlist:PL1")?.instruments)); const v = await w.Spicetify.Platform.PlaylistAPI.getContents("spotify:playlist:PL1"); console.log("INST view:", v.totalLength, "| detail chips:", w.document.querySelectorAll(".aif-detail .aif-chip").length); w.document.querySelector('[data-a="reset"]').click(); }
w.document.querySelector('[data-tab="tag"]').click();
{ const PA = w.Spicetify.Platform.PlaylistAPI; let calls = 0;
  for (let k=0;k<8;k++) { const inner = PA.getContents; PA.getContents = async function(u,o){ calls++; return inner.call(this,u,o); }; await new Promise(r=>setTimeout(r,1600)); }
  calls = 0; const t0=Date.now(); await PA.getContents("spotify:playlist:PL1"); console.log("CHAIN wrapper calls per getContents:", calls, "ms", Date.now()-t0); }
w.AIFilter.settings.autoTagPlaying = true; w.AIFilter.settings.autoTagAfterSec = 30;
w.Spicetify.Player.data.item = { uri: "spotify:track:T40", name: "Song 40", artists: [{ name: "Art0" }] }; songListener();
await new Promise(r=>setTimeout(r,300));
console.log("NB dbg:", JSON.stringify(await (async()=>{ return null; })()), w.Spicetify.Player.data.item.uri); console.log("NB pending:", w.document.querySelector(".aif-nowbar")?.textContent);
const oa1 = oaCalls.length + dbCalls.length; w.document.querySelector(".aif-nowbar [data-go]").click();
for (let i=0;i<40 && w.document.querySelector(".aif-nowbar")?.textContent.includes("没有");i++) await new Promise(r=>setTimeout(r,200));
await new Promise(r=>setTimeout(r,300));
console.log("NB after click:", oaCalls.length + dbCalls.length - oa1, "|", w.document.querySelector(".aif-nowbar")?.textContent.replace(/\s+/g," ").slice(0,100));
w.AIFilter.settings.autoTagPlaying = false;
w.Spicetify.Player.data.item = { uri: "spotify:local:Artist:Album:No+One+Noticed:245", name: "No One Noticed", artists: [{ name: "x" }] }; const tl=Date.now(); songListener(); await new Promise(r=>setTimeout(r,1500));
console.log("LOCAL songchange ok in", Date.now()-tl, "ms | bar:", !!w.document.querySelector(".aif-nowbar"));
w.document.querySelector('[data-tab="tag"]').click();
let rc=0; const mo=new w.MutationObserver(()=>rc++); mo.observe(w.document.querySelector(".aif-panel"),{childList:true,subtree:true});
const tt=Date.now(); await new Promise(r=>setTimeout(r,800)); mo.disconnect();
console.log("LOCAL tag tab: mutations", rc, "| waited", Date.now()-tt, "ms (would never return if looping)");
w.document.querySelector('[data-tab="set"]').click();
console.log("DIAG:", w.document.querySelector(".aif-body .aif-sec")?.textContent.replace(/\s+/g," ").slice(0,200));
console.log("DIAG ls:", (w.localStorage.getItem("aif:diag:v1")||"").slice(0,150));
console.log("RETAG other after:", w.document.querySelector('[data-a="retagOther"]')?.textContent);
{ // 发行日期列

  const mv = w.document.querySelector(".main-view-container");
  const g = w.document.createElement("div"); g.className = "main-trackList-indexable"; g.setAttribute("role","grid"); g.setAttribute("aria-colcount","5");
  let html = `<div role="row"><div class="main-trackList-trackListHeaderRow"><div role="columnheader" class="main-trackList-rowSectionIndex">#</div><div role="columnheader">标题</div><div role="columnheader">专辑</div><div role="columnheader">添加日期</div><div role="columnheader" class="main-trackList-rowSectionEnd">时长</div></div></div>`;
  for (let i=0;i<5;i++) html += `<div role="row"><div class="main-trackList-trackListRow"><div role="gridcell">${i+1}</div><div role="gridcell"><a href="/track/T${i}">Song ${i}</a></div><div role="gridcell">Alb</div><div role="gridcell">x</div><div role="gridcell" class="main-trackList-rowSectionEnd">3:00</div></div></div>`;
  g.innerHTML = html; mv.appendChild(g);
  await new Promise(r=>setTimeout(r,1500));
  const hdr = g.querySelector('.aif-colh[data-k="date"]');
  console.log("COL header:", hdr?.textContent, "| before end:", hdr?.nextElementSibling?.textContent, "| tpl:", g.style.getPropertyValue("--aif-grid"));
  console.log("COL cells:", [...g.querySelectorAll(".main-trackList-trackListRow .aif-col[data-k=date]")].map(c=>c.textContent).join(","));
  hdr.click(); await new Promise(r=>setTimeout(r,1500));
  const v = await w.Spicetify.Platform.PlaylistAPI.getContents("spotify:playlist:PL1");
  const ds = v.items.map(it=>w.AIFilter.analyses.get("spotify:playlist:PL1")?.records.find(r=>r.uri===it.uri)?.meta?.date||"?");
  console.log("COL sorted desc first5:", ds.slice(0,5).join(","), "| total", v.totalLength, "| hdr:", g.querySelector('.aif-colh[data-k="date"]').textContent);
  g.querySelector('.aif-colh[data-k="date"]').click(); await new Promise(r=>setTimeout(r,300));
  const v2 = await w.Spicetify.Platform.PlaylistAPI.getContents("spotify:playlist:PL1");
  console.log("COL asc first:", w.AIFilter.analyses.get("spotify:playlist:PL1")?.records.find(r=>r.uri===v2.items[0].uri)?.meta?.date);
  g.querySelector('.aif-colh[data-k="date"]').click(); await new Promise(r=>setTimeout(r,300));
  const v3 = await w.Spicetify.Platform.PlaylistAPI.getContents("spotify:playlist:PL1");
  console.log("COL off order:", v3.items.slice(0,3).map(i=>i.uri).join(","), "| hdr:", g.querySelector('.aif-colh[data-k="date"]').textContent);
  // 播放栏
  const wd = w.document.querySelector('[data-testid="now-playing-widget"]');
  wd.innerHTML = `<div class="X"><div class="T"><a data-testid="context-item-info-title" href="/track/T3">Song 3</a></div><div class="A"><span data-testid="context-item-info-subtitles"><a href="/artist/A0">Art0</a></span></div></div>`;
  w.Spicetify.Player.data.item = { uri: "spotify:track:T3", name: "Song 3", artists: [{ name: "Art0", uri: "spotify:artist:A0" }] }; songListener();
  await new Promise(r=>setTimeout(r,2500));
  console.log("NP layout:", [...wd.querySelector(".X").children].map(c=>c.className+":"+c.textContent.slice(0,30)).join(" | "), "| nowbar pos:", w.document.querySelector(".aif-nowbar")?.style.bottom);
  console.log("NP:", w.document.querySelector(".aif-np")?.textContent, "| genres:", w.document.querySelector(".aif-npg")?.textContent);
  // 本地歌打标签
  w.Spicetify.Player.data.item = { uri: "spotify:local:Art0:Alb:Song+5:200", name: "Song 5", artists: [{ name: "Art0" }] }; songListener();
  await new Promise(r=>setTimeout(r,300));
  w.Spicetify.GraphQL = { Definitions: { searchTracks: {} }, Request: async () => ({ data: { searchV2: { tracksV2: { items: [{ item: { data: { uri: "spotify:track:T5", name: "Song 5 (Extended Mix)", artists: { items: [{ profile: { name: "Art0" }, uri: "spotify:artist:A0" }] } } } }] } } } }) };
  try { const t = await w.AIFilter.tagTrack("spotify:local:Art0:Alb:Song+5:200", { force: true }); console.log("LOCALTAG:", t.vibe, "| matched:", JSON.stringify(t.matched), "| src:", t.src); } catch (e) { console.log("LOCALTAG err:", e.message); }
}
for (const t of ["ai","tag","rec","set"]) { w.document.querySelector(`[data-tab="${t}"]`).click(); console.log("tab", t, "ok", w.document.querySelector(".aif-body").textContent.trim().slice(0,30)); }
process.exit(0);
