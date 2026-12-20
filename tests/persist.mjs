import { JSDOM } from "jsdom";
import "fake-indexeddb/auto";
import fs from "fs";
const code = fs.readFileSync(new URL("../ai-filter.js", import.meta.url), "utf8");
async function boot(ls) {
  const dom = new JSDOM(`<body></body>`, { url: "https://xpui.app.spotify.com/", runScripts: "outside-only" });
  const w = dom.window; w.indexedDB = globalThis.indexedDB;
  if (ls) w.localStorage.setItem("aif:settings:v1", JSON.stringify(ls));
  w.Spicetify = { showNotification(){}, CosmosAsync:{get:async()=>null}, Player:{data:null,addEventListener(){}},
    Platform:{ History:{location:{pathname:"/"},listen(){}}, PlaylistAPI:{getContents:async()=>({items:[]}),getEvents:()=>({addListener(){}})}, PlayerAPI:{play:async()=>{}} } };
  w.eval(code);
  for (let i=0;i<30 && !w.AIFilter;i++) await new Promise(r=>setTimeout(r,100));
  return w;
}
const w1 = await boot({ doubaoKey: "ark-123", geminiKey: "g-1" });
console.log("first boot:", w1.AIFilter.settings.doubaoKey);
await new Promise(r=>setTimeout(r,300));
const w2 = await boot(null); // localStorage wiped
console.log("after localStorage wiped:", w2.AIFilter.settings.doubaoKey, w2.AIFilter.settings.geminiKey);
process.exit(0);
