import { JSDOM } from "jsdom";
import "fake-indexeddb/auto";
import fs from "fs";
const dom = new JSDOM(`<body></body>`, { url: "https://xpui.app.spotify.com/", runScripts: "outside-only" });
const w = dom.window; w.indexedDB = globalThis.indexedDB;
let btn = null, removed = null; const notes = [];
w.Spicetify = { showNotification: (m)=>notes.push(m), CosmosAsync:{get:async()=>null}, Player:{data:null,addEventListener(){}},
  Playbar: { Button: class { constructor(l, i, fn) { if (l.includes("清空")) btn = { l, fn }; } } },
  Platform:{ History:{location:{pathname:"/"},listen(){}}, PlaylistAPI:{getContents:async()=>({items:[]}),getEvents:()=>({addListener(){}})},
    PlayerAPI:{ play: async()=>{}, getQueue: async()=>({ queued:[{uri:"spotify:track:a",uid:"1"},{uri:"spotify:track:b",uid:"2"}], nextUp:[{uri:"spotify:track:c"}] }), removeFromQueue: async(x)=>{ removed = x; } } } };
w.eval(fs.readFileSync(new URL("../ai-filter.js", import.meta.url), "utf8"));
for (let i=0;i<30 && !w.AIFilter;i++) await new Promise(r=>setTimeout(r,100));
console.log("button:", btn?.l); await btn.fn(); console.log("removed:", JSON.stringify(removed), "|", notes.at(-1));
process.exit(0);
