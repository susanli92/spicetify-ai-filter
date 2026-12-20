import { JSDOM } from "jsdom";
import "fake-indexeddb/auto";
import fs from "fs";
const dom = new JSDOM(`<body><div class="main-view-container"><div data-testid="action-bar-row"><div><div role="search"></div></div></div></div></body>`, { url: "https://xpui.app.spotify.com/collection/tracks", runScripts: "outside-only" });
const w = dom.window; w.indexedDB = globalThis.indexedDB;
const items = Array.from({length: 12}, (_, i) => ({ uri: `spotify:track:L${i}`, uid: "u"+i, name: "Liked "+i, artists: [{ name: "Art", uri: "spotify:artist:A0" }], album: { name: "A", uri: "spotify:album:X" } }));
const calls = [];
w.Spicetify = { showNotification(){}, CosmosAsync:{get:async()=>null}, Player:{data:{item:{uri:"spotify:track:ZZ",name:"Radio song",artists:[{name:"X"}]}},addEventListener(e,fn){ if (e==="songchange") { const p=global.songFn; global.songFn = p ? (()=>{p();fn();}) : fn; } }},
  Platform: { username: "bob", LibraryAPI:{ contains: async()=>[false], getTracks: async (o) => { const off=o?.offset||0, lim=Math.min(o?.limit??items.length, 1e9); return { items: items.slice(off, off+lim).map(i=>({...i, type:"track"})), totalLength: items.length, offset: off, limit: lim }; } }, RootlistAPI:{ getContents: async()=>({items:[{type:"playlist",uri:"spotify:playlist:P9"}]}) }, AuthorizationAPI:{ getState: async()=>({token:{accessToken:"t",accessTokenExpirationTimestampMs:Date.now()+1e6}}) }, History:{location:{pathname:"/collection/tracks"},listen(){}},
    PlaylistAPI:{ getContents: async (u, o) => { calls.push(u); if (!/collection/.test(u)) return {items:[]}; const off=o?.offset||0, lim=o?.limit??items.length; return { items: items.slice(off, off+lim), totalLength: items.length }; }, getEvents:()=>({addListener(){},emit(){}}) },
    PlayerAPI:{ play: async (c,o,opts) => ({ c, opts }) } } };
w.fetch = async (url) => { const f = String(url).match(/audio-features\/L(\d+)/); if (f) return { ok:true,status:200,json:async()=>({ tempo: 100+ +f[1]*3, energy: 0.5, valence: 0.5, danceability: 0.5 }) }; return { ok:false,status:404,json:async()=>({}),text:async()=>"" }; };
w.eval(fs.readFileSync(new URL("../ai-filter.js", import.meta.url), "utf8"));
await new Promise(r=>setTimeout(r,600));
const btn = w.document.querySelector(".aif-btn"); console.log("button on liked page:", !!btn);
btn.click();
for (let i=0;i<30 && !w.AIFilter.analyses.size;i++) await new Promise(r=>setTimeout(r,200));
console.log("analyses key:", [...w.AIFilter.analyses.keys()], "count:", w.AIFilter.analyses.get("spotify:user:@me:collection")?.records.length);
const lo = w.document.querySelector('.aif-range[data-key="bpm"] input[data-i="0"]'); lo.value = "120"; lo.dispatchEvent(new w.Event("input"));
await new Promise(r=>setTimeout(r,600));
const viaReal = await w.Spicetify.Platform.PlaylistAPI.getContents("spotify:user:bob:collection", { offset: 0, limit: 50 });
console.log("native view via real uri:", viaReal.totalLength, viaReal.items.map(i=>i.uri).join(","));
const lib = await w.Spicetify.Platform.LibraryAPI.getTracks({ offset: 0, limit: 50 });
console.log("LIB view:", lib.totalLength, lib.items.map(i=>i.uri).join(","));
const p = await w.Spicetify.Platform.PlayerAPI.play({ uri: "spotify:user:bob:collection" }, {}, {});
console.log("play pages:", p.c.pages?.[0].items.length);
w.document.querySelector('[data-a="playf"]').click(); await new Promise(r=>setTimeout(r,300));
w.AIFilter.settings.doubaoKey="d"; w.AIFilter.settings.autoTagAfterSec=3;
let tagCalls=0; const of=w.fetch; w.fetch=async(u,o)=>{ if(String(u).includes("volces")) tagCalls++; return of(u,o); };
global.songFn(); await new Promise(r=>setTimeout(r,3800));
w.document.querySelector('[data-tab="tag"]').click();
console.log("UNSAVED: tag calls", tagCalls, "| note:", [...w.document.querySelectorAll(".aif-note")].map(n=>n.textContent).find(t=>t.includes("没有收藏")) ? "shown" : "missing");
w.Spicetify.Player.data.item.uri = "spotify:track:L3"; global.songFn(); await new Promise(r=>setTimeout(r,3800));
console.log("SAVED (in liked analysis): tag calls", tagCalls);
process.exit(0);
