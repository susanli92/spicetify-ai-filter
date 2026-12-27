// NAME: AI Filter（AI 歌单筛选）
// AUTHOR: made with Claude
// DESCRIPTION: 在歌单页加一个「AI 筛选」按钮：按风格/氛围/情绪/BPM/能量/年份/人声/调性筛选并直接在原歌单里显示，
//              支持自然语言 AI 筛选、按歌单或筛选结果推荐没听过的新歌。
// VERSION: 0.9.38

(async function AIFilterExtension() {
  "use strict";
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  while (
    !window.Spicetify ||
    !Spicetify.Platform ||
    !Spicetify.Platform.PlaylistAPI ||
    !Spicetify.Platform.History ||
    !Spicetify.CosmosAsync ||
    !Spicetify.showNotification
  ) {
    await sleep(300);
  }

  const { Platform } = Spicetify;
  const PlaylistAPI = Platform.PlaylistAPI;
  const VERSION = "0.9.38";
  const LOG = (...a) => console.log("[AI Filter]", ...a);
  const WARN = (...a) => console.warn("[AI Filter]", ...a);
  const notify = (msg, isError = false) => {
    try { Spicetify.showNotification(msg, isError); } catch (_) {}
  };

  /* ------------------------------------------------------------------ *
   * 设置
   * ------------------------------------------------------------------ */
  const SETTINGS_KEY = "aif:settings:v1";
  const DEFAULT_SETTINGS = {
    // 数据源
    srcSpotifyFeatures: true,   // Spotify 内部音频特征（BPM/能量/情绪/人声/调性）
    srcReccoBeats: true,        // Spotify 拿不到时用 ReccoBeats 补
    srcSpotifyTrack: true,      // Spotify 单曲风格（客户端内部的歌曲分类）
    srcSpotifyArtist: true,     // Spotify 艺人风格
    srcEveryNoise: true,        // EveryNoise 艺人细分风格（经 Sort-Play 作者的公开服务）
    srcLastfmArtist: true,      // Last.fm 艺人标签（需要 API Key）
    srcLastfmTrack: false,      // Last.fm 单曲标签（更准但更慢）
    srcDeezer: false,           // Deezer 专辑风格 + BPM 补充（经 Spicetify CORS 代理）
    srcMusicBrainz: false,      // MusicBrainz 社区风格（很慢：1 次/秒）
    srcDiscogs: false,          // Discogs 细分风格（电子乐很准，需要 Token，很慢）
    lastfmKey: "",
    discogsToken: "",
    // AI
    aiProvider: "gemini",       // gemini | anthropic | openai
    aiKey: "",
    aiModel: "",
    aiBaseUrl: "https://api.deepseek.com/v1",
    // 推荐
    recSeedCount: 8,
    recPerSeed: 25,
    recUseSpotify: true,
    recUseLastfm: true,
    recExcludeLiked: true,
    // AI 听歌打标签
    autoTagPlaying: true,       // 听歌时自动分析正在播放的歌
    autoTagAfterSec: 15,        // 播放多少秒后才分析（跳过的歌不浪费额度）
    autoTagOnlySaved: true,     // 只自动分析已收藏的歌（点赞过，或在你的歌单里）
    geminiKey: "",              // 听音频用的 Gemini Key（AI 服务商选 Gemini 时可留空，直接用上面的 Key）
    audioModel: "",             // 听音频用的模型，留空默认
    youtubeKey: "",             // YouTube Data API Key（试听片段拿不到时去 YouTube 找）
    tagKnowledgeFallback: true, // 音频都拿不到时，按歌名/艺人/音频数据推测（会标明是推测）
    genreSources: null,         // 风格列表只用哪些来源（null = 全部）
    moodSources: null,
    showDateColumn: true,       // 歌单列表和音乐人主页加「发行日期」列
    showPlaysColumn: true,      // 歌单列表加「播放量」列
    foldedSecs: {},             // 筛选页里收起的大类 { genre: true, ... }
    showNpInfo: true,           // 播放栏显示 发行日期 · BPM · 能量 + 风格          // 情绪列表只用哪些来源：ai / data / tags（null = 全部）
    // 豆包（火山方舟）音色乐器分析
    doubaoKey: "",
    doubaoModel: "",
    doubaoBaseUrl: "https://ark.cn-beijing.volces.com/api/v3",
    doubaoViaProxy: false,      // 浏览器直连被拦时，经 Spicetify CORS 代理转发（Key 会经过代理服务器）
    doubaoTagNoThinking: true,  // 打标签时关掉豆包的「深度思考」（思考过程按输出计费，打标签用不上）
    doubaoTagModel: "",         // 打标签用的豆包模型（空 = 2.1 Lite）
    doubaoTagEffort: "",        // 打标签开思考时的强度 low/medium/high（空 = 模型默认）
    prodProvider: "doubao",     // 音色乐器分析用哪家：doubao / openai / gemini
    openaiProdModel: "",        // 音色乐器分析用的 OpenAI 模型（空 = GPT-6.3 Astra）
    openaiProdEffort: "",       // OpenAI 音色乐器分析的思考强度（空 = 不传，接口默认 medium；GPT-6.3 Astra 不支持关掉思考）
    geminiProdModel: "",        // 音色乐器分析用的 Gemini 模型（空 = 默认）
    doubaoProdModel: "",        // 音色乐器分析用的豆包模型（空 = 2.2 Turbo）
    doubaoProdEffort: "high",   // 音色乐器分析的思考强度
    tagProvider: "auto",        // 听歌打标签用谁：auto（有豆包 Key 就用豆包）| doubao | gemini | openai
    openaiKey: "",              // OpenAI API Key（听音频用）
    openaiAudioModel: "",       // 留空 = gpt-6.3-astra
    openaiTagEffort: "",        // 打标签的思考强度 low/medium/high（空 = 不传，接口默认 medium）
    showNowBar: true,           // 在播放栏上方固定显示当前歌的标签
    nowBarFull: true,           // 标签条显示完整内容（情绪/场景/风格/音色），关掉只显示一行
    learnedScenes: {},          // 自动学到的场景关键词 { 关键词: [同义词...] }
  };
  const DEFAULT_MODELS = {
    gemini: "gemini-3.8-flash",
    anthropic: "claude-sonnet-5-5",
    openai: "deepseek-chat",
  };
  // 设置同时存两处：localStorage + 独立的 IndexedDB。Spotify 更新/清缓存有时会清掉 localStorage，IndexedDB 更稳
  const SETTINGS_DB = "ai-filter-settings";
  function settingsDb() {
    return new Promise((resolve) => {
      try {
        const req = indexedDB.open(SETTINGS_DB, 1);
        req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains("kv")) req.result.createObjectStore("kv"); };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (_) { resolve(null); }
    });
  }
  async function idbSettingsGet() {
    const db = await settingsDb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const r = db.transaction("kv", "readonly").objectStore("kv").get("settings");
        r.onsuccess = () => resolve(r.result || null);
        r.onerror = () => resolve(null);
      } catch (_) { resolve(null); }
    });
  }
  async function idbSettingsPut(val) {
    const db = await settingsDb();
    if (!db) return;
    try { db.transaction("kv", "readwrite").objectStore("kv").put(val, "settings"); } catch (_) {}
  }
  let settings = { ...DEFAULT_SETTINGS };
  let lsSettings = null, idbSettings = null;
  try { const raw = localStorage.getItem(SETTINGS_KEY); if (raw) lsSettings = JSON.parse(raw); } catch (_) {}
  try { idbSettings = await idbSettingsGet(); } catch (_) {}
  {
    // 用较新的一份；如果其中一份的 Key 是空的、另一份有，就把 Key 补回来
    const pick = [lsSettings, idbSettings].filter(Boolean).sort((x, y) => (y._savedAt || 0) - (x._savedAt || 0));
    if (pick.length) {
      settings = { ...DEFAULT_SETTINGS, ...pick[0] };
      for (const other of pick.slice(1)) {
        for (const k of ["lastfmKey", "discogsToken", "aiKey", "geminiKey", "youtubeKey", "doubaoKey"]) {
          if (!settings[k] && other[k]) settings[k] = other[k];
        }
      }
      // 以前点 × 会把标签条永久关掉，很多人找不回来：这次升级重新打开一次
      if (!settings._nbFix1) { settings.showNowBar = true; settings._nbFix1 = true; }
    }
  }
  const saveSettings = () => {
    settings._savedAt = Date.now();
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (_) {}
    idbSettingsPut(JSON.parse(JSON.stringify(settings)));
  };
  saveSettings();

  /* ------------------------------------------------------------------ *
   * 工具
   * ------------------------------------------------------------------ */
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const idOf = (uri) => (typeof uri === "string" ? uri.split(":").pop() : "");
  const isTrackUri = (uri) => typeof uri === "string" && uri.startsWith("spotify:track:");
  const isLocalUri = (uri) => typeof uri === "string" && uri.startsWith("spotify:local:");
  const isTaggable = (uri) => isTrackUri(uri) || isLocalUri(uri);
  // 标签存储的键：Spotify 歌用歌曲 ID，本地歌用完整的 local 地址
  const tagKeyOf = (uri) => (isTrackUri(uri) ? uri.split(":")[2] : uri);
  // spotify:local:艺人:专辑:歌名:秒数（URL 编码，空格是 +）
  function parseLocalUri(uri) {
    const dec = (x) => { try { return decodeURIComponent(String(x || "").replace(/\+/g, " ")); } catch (_) { return String(x || ""); } };
    const parts = uri.split(":");
    return { artist: dec(parts[2]), album: dec(parts[3]), title: dec(parts[4]), durationMs: (Number(parts[5]) || 0) * 1000 };
  }
  const isPlaylistUri = (uri) => typeof uri === "string" && /^spotify:(user:[^:]+:)?playlist:/.test(uri);
  const B62 = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
  function base62ToHex(s) {
    let v = 0n;
    for (const ch of s) {
      const i = B62.indexOf(ch);
      if (i < 0) return null;
      v = v * 62n + BigInt(i);
    }
    return v.toString(16).padStart(32, "0");
  }
  function chunk(arr, n) {
    const out = [];
    for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
    return out;
  }
  async function pool(items, limit, worker, isCancelled = () => false) {
    let i = 0;
    const runners = Array(Math.min(limit, items.length)).fill(0).map(async () => {
      while (i < items.length && !isCancelled()) {
        const idx = i++;
        try { await worker(items[idx], idx); } catch (e) { /* 单个失败不影响整体 */ }
      }
    });
    await Promise.all(runners);
  }
  /* ---------- 卡顿诊断：记录插件自己的哪一步慢、卡住时正在做什么 ---------- */
  const DIAG_KEY = "aif:diag:v1";
  const diag = (() => { try { return JSON.parse(localStorage.getItem(DIAG_KEY)) || {}; } catch (_) { return {}; } })();
  const diagPrev = { inflight: diag.inflight || [], hb: diag.hb || 0, ver: diag.ver || "" }; // 上次 Spotify 关掉/卡死前的状态
  diag.slow = (diag.slow || []).slice(-30);
  const inflight = new Map(); let inflightSeq = 0;
  const diagSave = () => { try { localStorage.setItem(DIAG_KEY, JSON.stringify({ slow: diag.slow, hb: Date.now(), ver: (typeof VERSION === "string" ? VERSION : ""), inflight: [...inflight.values()] })); } catch (_) {} };
  setInterval(diagSave, 1000);
  const hookHits = {};
  function hookHit(k) { hookHits[k] = (hookHits[k] || 0) + 1; }
  function traced(name, fn) {
    const w = function (...args) {
      const id = ++inflightSeq, t0 = performance.now();
      const info = (() => { try { const a0 = args[0]; return typeof a0 === "string" ? a0.slice(0, 80) : ""; } catch (_) { return ""; } })();
      inflight.set(id, { name, info, at: Date.now() });
      if (inflight.size > 200) inflight.delete(inflight.keys().next().value);
      try { localStorage.setItem(DIAG_KEY + ":cur", `${name} ${info} @${Date.now()}`); } catch (_) {}
      const end = (sync) => {
        const ms = performance.now() - t0;
        inflight.delete(id);
        if (sync && ms > 150) { diag.slow.push({ name, info, ms: Math.round(ms), at: Date.now() }); diag.slow = diag.slow.slice(-30); diagSave(); }
      };
      let r;
      try { r = fn.apply(this, args); }
      catch (e) { end(true); throw e; }
      const ms = performance.now() - t0;
      if (ms > 150) { diag.slow.push({ name, info, ms: Math.round(ms), at: Date.now() }); diag.slow = diag.slow.slice(-30); diagSave(); }
      if (r && typeof r.then === "function") r.then(() => end(false), () => end(false));
      else inflight.delete(id);
      return r;
    };
    return w;
  }
  function debounce(fn, ms) {
    let t = null;
    return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  }
  async function fetchJson(url, opts = {}, timeoutMs = 15000) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...opts, signal: ctrl.signal });
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status}`);
        err.status = res.status;
        try { err.body = await res.text(); } catch (_) {}
        throw err;
      }
      return await res.json();
    } finally {
      clearTimeout(t);
    }
  }
  // 不支持 CORS 的公开接口（Deezer）走 Spicetify 官方 CORS 代理，只发公开请求，不带任何账号信息
  const viaCorsProxy = (url) => `https://cors-proxy.spicetify.app/${url}`;

  /* ------------------------------------------------------------------ *
   * IndexedDB 缓存（分析过的歌第二次秒开）
   * ------------------------------------------------------------------ */
  const DB_NAME = "ai-filter-cache";
  const STORES = ["tracks", "artists", "albums", "tags"];
  let dbPromise = null;
  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (_) { resolve(null); }
    });
    return dbPromise;
  }
  async function dbGetMany(store, keys) {
    const db = await openDB();
    const out = new Map();
    if (!db || !keys.length) return out;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(store, "readonly");
        const os = tx.objectStore(store);
        let left = keys.length;
        for (const k of keys) {
          const r = os.get(k);
          r.onsuccess = () => { if (r.result !== undefined) out.set(k, r.result); if (--left === 0) resolve(out); };
          r.onerror = () => { if (--left === 0) resolve(out); };
        }
      } catch (_) { resolve(out); }
    });
  }
  async function dbSetMany(store, entries) {
    const db = await openDB();
    if (!db || !entries.length) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(store, "readwrite");
        const os = tx.objectStore(store);
        for (const [k, v] of entries) os.put(v, k);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch (_) { resolve(); }
    });
  }
  async function dbClear() {
    const db = await openDB();
    if (!db) return;
    await Promise.all(STORES.map((s) => new Promise((resolve) => {
      try {
        const tx = db.transaction(s, "readwrite");
        tx.objectStore(s).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch (_) { resolve(); }
    })));
  }
  // 缓存写入攒批
  const pendingWrites = { tracks: [], artists: [], albums: [], tags: [] };
  const flushWrites = async () => {
    for (const s of STORES) {
      const list = pendingWrites[s];
      if (list.length) { pendingWrites[s] = []; await dbSetMany(s, list); }
    }
  };

  /* ------------------------------------------------------------------ *
   * Spotify 内部接口
   * ------------------------------------------------------------------ */
  let tokenCache = { token: null, exp: 0 };
  async function getSpotifyToken(force = false) {
    if (!force && tokenCache.token && Date.now() < tokenCache.exp - 30000) return tokenCache.token;
    try {
      const auth = Platform.AuthorizationAPI;
      const st = auth?.getState ? await auth.getState() : auth?._state;
      const t = st?.token;
      if (t?.accessToken) {
        tokenCache = { token: t.accessToken, exp: t.accessTokenExpirationTimestampMs || Date.now() + 5 * 60000 };
        return tokenCache.token;
      }
    } catch (_) {}
    try {
      const t = await Spicetify.CosmosAsync.get("sp://auth/v2/token");
      if (t?.accessToken) {
        tokenCache = { token: t.accessToken, exp: t.expiresAtTime || Date.now() + 5 * 60000 };
        return tokenCache.token;
      }
    } catch (_) {}
    return null;
  }
  async function spFetchJson(url, timeoutMs = 12000) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await getSpotifyToken(attempt > 0);
      if (!token) return null;
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, signal: ctrl.signal });
        if (res.status === 401) { tokenCache = { token: null, exp: 0 }; continue; }
        if (!res.ok) return null;
        return await res.json();
      } catch (_) {
        return null;
      } finally {
        clearTimeout(t);
      }
    }
    return null;
  }

  async function fetchTrackMeta(trackId) {
    const hex = base62ToHex(trackId);
    if (!hex) return null;
    const b = await spFetchJson(`https://spclient.wg.spotify.com/metadata/4/track/${hex}?market=from_token&alt=json`);
    if (!b) return null;
    const d = b.album?.date;
    let date = null;
    if (d?.year) date = `${d.year}${d.month ? "-" + String(d.month).padStart(2, "0") : ""}${d.day ? "-" + String(d.day).padStart(2, "0") : ""}`;
    return {
      date,
      year: d?.year || null,
      popularity: typeof b.popularity === "number" ? b.popularity : null,
      isrc: Array.isArray(b.external_id) ? (b.external_id.find((x) => x.type === "isrc")?.id || null) : null,
      explicit: !!b.explicit,
    };
  }

  async function fetchSpotifyFeatures(trackId) {
    const f = await spFetchJson(`https://spclient.wg.spotify.com/audio-attributes/v1/audio-features/${trackId}`);
    if (!f || (f.tempo == null && f.energy == null)) return null;
    return normFeatures(f, "spotify");
  }
  function normFeatures(f, source) {
    const pct = (x) => (typeof x === "number" ? Math.round(x * 100) : null);
    return {
      tempo: typeof f.tempo === "number" && f.tempo > 0 ? Math.round(f.tempo) : null,
      energy: pct(f.energy),
      dance: pct(f.danceability),
      valence: pct(f.valence),
      instr: pct(f.instrumentalness),
      acoustic: pct(f.acousticness),
      speech: pct(f.speechiness),
      live: pct(f.liveness),
      key: typeof f.key === "number" ? f.key : -1,
      mode: typeof f.mode === "number" ? f.mode : -1,
      src: source,
    };
  }
  async function fetchReccoFeaturesBatch(ids) {
    const out = new Map();
    for (const part of chunk(ids, 40)) {
      try {
        const j = await fetchJson(`https://api.reccobeats.com/v1/audio-features?ids=${part.join(",")}`, {}, 15000);
        const list = j?.content || j?.data || [];
        for (const f of list) {
          const sid = (f.href || f.spotifyId || "").split("/").pop()?.split("?")[0];
          if (sid) out.set(sid, normFeatures(f, "reccobeats"));
        }
      } catch (e) {
        if (e.status === 429) await sleep(3000);
      }
      await sleep(250);
    }
    return out;
  }

  // Spotify 艺人风格：通过客户端自带权限调用 Web API。拿不到就自动停用并提示一次。
  let spotifyArtistGenresBroken = false;
  async function fetchSpotifyArtistGenres(artistIds) {
    const out = new Map();
    if (spotifyArtistGenresBroken) return out;
    for (const part of chunk(artistIds, 50)) {
      try {
        const j = await Spicetify.CosmosAsync.get(`https://api.spotify.com/v1/artists?ids=${part.join(",")}`);
        const arr = j?.artists || [];
        if (!arr.length && part.length) throw new Error("empty");
        for (const a of arr) if (a?.id) out.set(a.id, Array.isArray(a.genres) ? a.genres : []);
      } catch (e) {
        spotifyArtistGenresBroken = true;
        WARN("Spotify 艺人风格获取失败，已停用这个来源", e);
        notify("Spotify 艺人风格这个来源目前用不了，已自动跳过。可以在设置里打开 Last.fm 作为风格来源。", true);
        break;
      }
    }
    return out;
  }

  // Spotify 单曲风格：客户端内部 metadata 扩展（和 Sort-Play 的 "Spotify (Track)" 同一数据）
  const toU8 = (raw) => {
    if (!raw) return new Uint8Array(0);
    if (raw instanceof Uint8Array) return raw;
    if (ArrayBuffer.isView(raw)) return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
    if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
    if (typeof raw === "string") {
      try { return Uint8Array.from(atob(raw), (c) => c.charCodeAt(0)); } catch (_) { return new Uint8Array(0); }
    }
    return new Uint8Array(Array.isArray(raw) ? raw : Object.values(raw));
  };
  function getWebpackService(id) {
    const ch = window.rspackChunk ?? window.webpackChunkclient_web ?? window.rspackChunkclient_web;
    if (!ch) return null;
    let req = null;
    try {
      const ret = ch.push([[Symbol()], {}, (r) => { req = r; return r; }]);
      if (!req && typeof ret === "function") req = ret;
    } catch (_) { return null; }
    if (!req?.m) return null;
    for (const k of Object.keys(req.m)) {
      if (!String(req.m[k]).includes(id)) continue;
      try {
        const mod = req(k);
        const svc = mod && typeof mod === "object" && Object.values(mod).find((c) => c?.SERVICE_ID === id);
        if (svc) return svc;
      } catch (_) {}
    }
    return null;
  }
  let mdClient = null;
  function getMetadataClient() {
    if (mdClient) return mdClient;
    try {
      const pl = Platform;
      const existing = pl?.PlaylistAPI?._metadataExtensionsAPI?._metadataServiceClient
        || pl?.RecentsAPI?.metadataExtensionsAPI?._metadataServiceClient
        || pl?.CurationAPI?._metadataExtensionsAPI?._metadataServiceClient
        || pl?.ShowAPI?._metadataExtensionsAPI?._metadataServiceClient
        || pl?.SmartShuffleEligibilityAPI?._metadataExtensionsAPI?._metadataServiceClient
        || pl?.PlaylistMixingAPI?._metadataExtensionsAPI?._metadataServiceClient;
      if (existing && typeof existing.fetch === "function") return (mdClient = existing);
      const Svc = getWebpackService("spotify.mdata_esperanto.proto.MetadataService");
      const transport = pl?.ProductStateAPI?.productStateApi?.transport || pl?.Transport || pl?.PlayerAPI?._queue?._client?._transport;
      if (Svc && transport) mdClient = new Svc(transport);
    } catch (e) { WARN("MetadataService 初始化失败", e); }
    return mdClient;
  }
  const utf8 = new TextDecoder();
  function parseConcepts(raw) {
    const b = toU8(raw), len = b.byteLength;
    if (!len) return [];
    const view = new DataView(b.buffer, b.byteOffset, len);
    let pos = 0;
    const varint = (lim) => {
      let v = 0, mul = 1;
      while (pos < lim) {
        const x = b[pos++];
        v += (x & 0x7f) * mul;
        if (!(x & 0x80)) return v;
        mul *= 128;
        if (mul > 2 ** 56) return null;
      }
      return null;
    };
    const skip = (wire, lim) => {
      if (wire === 0) return varint(lim) !== null;
      if (wire === 1) { pos += 8; return pos <= lim; }
      if (wire === 5) { pos += 4; return pos <= lim; }
      if (wire === 2) { const l = varint(lim); if (l === null || pos + l > lim) return false; pos += l; return true; }
      return false;
    };
    const out = new Map();
    while (pos < len) {
      const tag = varint(len);
      if (!tag) break;
      const field = Math.floor(tag / 8), wire = tag & 7;
      if (field === 1 && wire === 2) {
        const l = varint(len);
        if (l === null || pos + l > len) break;
        const end = pos + l;
        let name = "", score = 0.5;
        while (pos < end) {
          const st = varint(end);
          if (!st) break;
          const sf = Math.floor(st / 8), sw = st & 7;
          if (sf === 1 && sw === 2) {
            const sl = varint(end);
            if (sl === null || pos + sl > end) break;
            name = utf8.decode(b.subarray(pos, pos + sl)).toLowerCase().trim();
            pos += sl;
          } else if (sf === 2 && sw === 5 && pos + 4 <= end) { score = view.getFloat32(pos, true); pos += 4; }
          else if (sf === 2 && sw === 1 && pos + 8 <= end) { score = view.getFloat64(pos, true); pos += 8; }
          else if (!skip(sw, end)) break;
        }
        pos = end;
        if (name.startsWith("spotify:concept:")) name = name.slice(16);
        name = name.replace(/_/g, " ").trim();
        if (name && name !== "track") out.set(name, Math.max(out.get(name) || 0, Number.isFinite(score) ? score : 0.5));
      } else if (!skip(wire, len)) break;
    }
    return [...out.entries()].sort((x, y) => y[1] - x[1]).map(([n]) => n);
  }
  // 播放量：同一个接口的 ON_PLATFORM_REPUTATION_TRAIT（185），第 3 个字段是 totalPlays。返回 Map，没有数据的歌是 0
  function parseTotalPlays(raw) {
    const b = toU8(raw);
    let i = 0;
    const varint = () => { let v = 0, mul = 1; while (i < b.length) { const x = b[i++]; v += (x & 0x7f) * mul; if (!(x & 0x80)) return v; mul *= 128; } return NaN; };
    while (i < b.length) {
      const tag = varint(), field = Math.floor(tag / 8), wire = tag & 7;
      if (wire === 0) { const v = varint(); if (field === 3) return v || 0; }
      else if (wire === 1) i += 8;
      else if (wire === 5) i += 4;
      else if (wire === 2) { const l = varint(); if (!(l >= 0)) break; i += l; }
      else break;
    }
    return 0;
  }
  async function fetchPlayCounts(uris) {
    const client = getMetadataClient();
    if (!client) throw new Error("找不到 Spotify MetadataService");
    const res = await Promise.race([
      client.fetch({ extensionQuery: [{ extensionKind: 185, entityUri: uris }] }),
      sleep(20000).then(() => { throw new Error("timeout"); }),
    ]);
    const out = new Map();
    const ext = res?.extension?.find((e) => e.extensionKind === 185) || res?.extension?.[0];
    for (const item of ext?.entityExtension || []) {
      const code = item?.header?.statusCode;
      if (!item?.entityUri || (code !== undefined && code !== 200 && code !== 404)) continue;
      out.set(item.entityUri, item.extensionData?.value ? parseTotalPlays(item.extensionData.value) : 0);
    }
    return out;
  }
  let spotifyTrackGenresBroken = false;
  async function fetchSpotifyTrackGenres(uris) {
    const out = new Map();
    if (spotifyTrackGenresBroken) return out;
    const client = getMetadataClient();
    if (!client) {
      spotifyTrackGenresBroken = true;
      WARN("找不到 Spotify MetadataService，单曲风格来源停用");
      return out;
    }
    for (const part of chunk(uris, 500)) {
      try {
        const res = await Promise.race([
          client.fetch({ extensionQuery: [{ extensionKind: 6, entityUri: part }] }),
          sleep(20000).then(() => { throw new Error("timeout"); }),
        ]);
        const ext = res?.extension?.find((e) => e.extensionKind === 6) || res?.extension?.[0];
        for (const item of ext?.entityExtension || []) {
          if (!item?.entityUri) continue;
          const code = item.header?.statusCode;
          if (code !== undefined && code !== 200 && code !== 404) continue;
          out.set(item.entityUri, code === 404 || item.header?.isEmpty || !item.extensionData?.value ? [] : parseConcepts(item.extensionData.value).slice(0, 10));
        }
      } catch (e) { WARN("Spotify 单曲风格一批失败", e); }
    }
    return out;
  }

  // Sort-Play 社区云端缓存：Spotify 艺人风格（Spotify 已不直接提供）+ EveryNoise + Last.fm 艺人标签。只发送 Spotify 艺人 ID
  const SORTPLAY_CLOUD = "https://turso-genre-proxy.niko2nio2.workers.dev/artists/read";
  async function fetchArtistCloud(artistIds, isCancelled = () => false) {
    const out = new Map();
    await pool(chunk(artistIds, 400), 3, async (ids) => {
      try {
        const res = await fetch(SORTPLAY_CLOUD, {
          method: "POST",
          headers: { "Content-Type": "text/plain" },
          body: JSON.stringify({ ids, include_everynoise: true, include_lastfm: true, include_spotify: true }),
        });
        if (!res.ok) return;
        const data = await res.json();
        for (const id of ids) {
          const v = data?.[id] || {};
          out.set(id, {
            spotify: Array.isArray(v.spotify_genres) ? v.spotify_genres : null,
            everynoise: Array.isArray(v.genres) ? v.genres : null,
            lastfm: Array.isArray(v.lastfm_genres) ? v.lastfm_genres : null,
          });
        }
      } catch (e) { WARN("社区缓存查询失败", e); }
    }, isCancelled);
    return out;
  }

  // EveryNoise 艺人细分风格。EveryNoise 已停止更新，这里用 Sort-Play 作者公开的查询服务（只发送 Spotify 艺人 ID）
  const EVERYNOISE_API = "https://everynoise.niko2nio2.workers.dev/api/";
  async function fetchEveryNoise(artistIds, isCancelled) {
    const out = new Map();
    await pool(chunk(artistIds, 50), 4, async (part) => {
      const ids = [...part].sort();
      try {
        const j = await fetchJson(EVERYNOISE_API + ids.join(","), {}, 16000);
        for (const id of ids) {
          const g = ids.length === 1 && Array.isArray(j) ? j : (j && !Array.isArray(j) && j[id]) || [];
          out.set(id, Array.isArray(g) ? g : []);
        }
      } catch (_) {}
    }, isCancelled);
    return out;
  }

  // 播放 / 队列 / 收藏 / 新建歌单
  async function playTracks(uris) {
    if (!uris.length) return;
    try {
      await Spicetify.Player.playUri(uris[0]);
      if (uris.length > 1) await Spicetify.addToQueue(uris.slice(1).map((uri) => ({ uri })));
    } catch (e) { notify("播放失败：" + e.message, true); }
  }
  async function queueTracks(uris) {
    try {
      await Spicetify.addToQueue(uris.map((uri) => ({ uri })));
      notify(`已加入播放队列：${uris.length} 首`);
    } catch (e) { notify("加入队列失败：" + e.message, true); }
  }
  async function likedFlags(uris) {
    const res = new Map();
    const lib = Platform.LibraryAPI;
    if (!lib?.contains) return res;
    for (const part of chunk(uris, 50)) {
      try {
        const r = await lib.contains(...part);
        const arr = Array.isArray(r) ? r : [r];
        part.forEach((u, i) => res.set(u, !!arr[i]));
      } catch (_) {}
    }
    return res;
  }
  async function createPlaylistWith(name, uris) {
    const uri = await Platform.RootlistAPI.createPlaylist(name, { before: "start" });
    for (const part of chunk(uris, 100)) await PlaylistAPI.add(uri, part, { after: "end" });
    return uri;
  }

  /* ------------------------------------------------------------------ *
   * 外部风格来源
   * ------------------------------------------------------------------ */
  async function lastfm(params) {
    if (!settings.lastfmKey) return null;
    const qs = new URLSearchParams({ ...params, api_key: settings.lastfmKey, format: "json", autocorrect: "1" });
    try { return await fetchJson(`https://ws.audioscrobbler.com/2.0/?${qs}`, {}, 12000); } catch (_) { return null; }
  }
  const lfTags = (j) => {
    const list = j?.toptags?.tag || [];
    return (Array.isArray(list) ? list : [list])
      .filter((t) => t && t.name && (t.count === undefined || Number(t.count) >= 15))
      .slice(0, 8)
      .map((t) => t.name);
  };
  async function lastfmArtistTags(name) { return lfTags(await lastfm({ method: "artist.gettoptags", artist: name })); }
  async function lastfmTrackTags(artist, track) { return lfTags(await lastfm({ method: "track.gettoptags", artist, track })); }

  async function deezerByIsrc(isrc) {
    try {
      const j = await fetchJson(viaCorsProxy(`https://api.deezer.com/track/isrc:${isrc}`), {}, 12000);
      if (!j || j.error) return null;
      return { bpm: j.bpm && j.bpm > 0 ? Math.round(j.bpm) : null, albumId: j.album?.id || null };
    } catch (_) { return null; }
  }
  async function deezerAlbumGenres(albumId) {
    try {
      const j = await fetchJson(viaCorsProxy(`https://api.deezer.com/album/${albumId}`), {}, 12000);
      return (j?.genres?.data || []).flatMap((g) => String(g.name).split("/").map((s) => s.trim())).filter(Boolean);
    } catch (_) { return []; }
  }

  let mbLast = 0;
  async function musicbrainzByIsrc(isrc) {
    const wait = 1100 - (Date.now() - mbLast);
    if (wait > 0) await sleep(wait);
    mbLast = Date.now();
    try {
      const j = await fetchJson(`https://musicbrainz.org/ws/2/isrc/${isrc}?inc=genres+tags&fmt=json`, {}, 15000);
      const rec = j?.recordings?.[0];
      if (!rec) return [];
      const g = (rec.genres || []).map((x) => x.name);
      const t = (rec.tags || []).filter((x) => (x.count || 0) >= 1).map((x) => x.name);
      return [...new Set([...g, ...t])].slice(0, 8);
    } catch (_) { return []; }
  }

  let dcLast = 0;
  async function discogsStyles(artist, album) {
    if (!settings.discogsToken) return [];
    const wait = 1100 - (Date.now() - dcLast);
    if (wait > 0) await sleep(wait);
    dcLast = Date.now();
    const qs = new URLSearchParams({ artist, release_title: album, type: "release", per_page: "3", token: settings.discogsToken });
    try {
      const j = await fetchJson(`https://api.discogs.com/database/search?${qs}`, {}, 15000);
      const r = j?.results?.[0];
      if (!r) return [];
      return [...(r.style || []), ...(r.genre || [])];
    } catch (_) { return []; }
  }

  /* ------------------------------------------------------------------ *
   * 标签整理：风格 / 情绪
   * ------------------------------------------------------------------ */
  const MOOD_TAGS = {
    chill: "放松", chillout: "放松", "chill out": "放松", relaxing: "放松", relax: "放松", mellow: "放松", calm: "平静", peaceful: "平静",
    dark: "暗黑", melancholic: "伤感", melancholy: "伤感", sad: "伤感", depressing: "伤感", emotional: "情绪化",
    happy: "欢快", uplifting: "欢快", "feel good": "欢快", fun: "欢快", cheerful: "欢快",
    energetic: "高能", "high energy": "高能", euphoric: "兴奋", aggressive: "激烈", intense: "激烈", angry: "激烈",
    dreamy: "梦幻", atmospheric: "氛围感", ethereal: "梦幻", hypnotic: "催眠", trippy: "迷幻", psychedelic: "迷幻",
    relaxed: "放松", groovy: "律动", funky: "律动", bouncy: "律动", romantic: "浪漫", love: "浪漫", sexy: "性感", sensual: "性感",
    summer: "夏日", night: "深夜", "late night": "深夜", nocturnal: "深夜", party: "派对", workout: "运动", gym: "运动",
    epic: "史诗", nostalgic: "怀旧", nostalgia: "怀旧", driving: "驾驶", sunset: "日落", beach: "海滩", sleep: "助眠", focus: "专注",
  };
  const JUNK_TAG = /^(seen live|favou?rites?|favou?rite songs|my .*|spotify|albums i own|awesome|best|love it|beautiful|amazing|great|cool|check out|good|catchy)$|under \d+|listeners|^\d{2,4}s?$|^\d+$/i;
  const GENRE_ALIASES = {
    "hip hop": "hip-hop", "hiphop": "hip-hop", "rnb": "r&b", "rhythm and blues": "r&b", "electronica": "electronic",
    "techhouse": "tech house", "deephouse": "deep house", "drum n bass": "drum and bass", "dnb": "drum and bass", "drum & bass": "drum and bass",
    "dance": "dance", "edm": "edm", "electro house": "electro house", "k-pop": "k-pop", "kpop": "k-pop", "j-pop": "j-pop", "jpop": "j-pop",
    "c-pop": "c-pop", "mandopop": "mandopop", "lo-fi": "lo-fi", "lofi": "lo-fi",
  };
  function normTag(t) {
    let s = String(t || "").toLowerCase().trim().replace(/\s+/g, " ").replace(/_/g, " ");
    if (!s || s.length < 2 || s.length > 32) return null;
    if (JUNK_TAG.test(s)) return null;
    return GENRE_ALIASES[s] || s;
  }
  const CAMELOT_MAJOR = ["8B", "3B", "10B", "5B", "12B", "7B", "2B", "9B", "4B", "11B", "6B", "1B"];
  const CAMELOT_MINOR = ["5A", "12A", "7A", "2A", "9A", "4A", "11A", "6A", "1A", "8A", "3A", "10A"];
  const PITCH = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];
  function camelotOf(f) {
    if (!f || f.key < 0 || f.key > 11 || (f.mode !== 0 && f.mode !== 1)) return null;
    return f.mode === 1 ? CAMELOT_MAJOR[f.key] : CAMELOT_MINOR[f.key];
  }
  function moodsFromFeatures(f) {
    const out = [];
    if (!f || f.energy == null || f.valence == null) return out;
    const e = f.energy, v = f.valence;
    if (e >= 60 && v >= 50) out.push("欢快激昂");
    else if (e >= 60 && v < 50) out.push("暗黑躁动");
    else if (e < 60 && v >= 50) out.push("轻松愉悦");
    else out.push("忧郁深沉");
    if (e < 35) out.push("安静");
    if (e >= 80) out.push("高能");
    if (f.dance != null && f.dance >= 75) out.push("适合跳舞");
    if (f.acoustic != null && f.acoustic >= 60) out.push("原声感");
    if (f.live != null && f.live >= 80) out.push("现场感");
    return out;
  }

  /* ------------------------------------------------------------------ *
   * 分析：把一批歌补全成可筛选的记录
   * ------------------------------------------------------------------ */
  // record: { uri, id, name, artists:[{name,uri}], album:{name,uri}, durationMs, uid,
  //           meta:{date,year,popularity,isrc}, f:{...}, genresBy:{src:[...]}, genres:[], moods:[], camelot, vocal }
  function rawToRecord(it) {
    return {
      uri: it.uri,
      id: idOf(it.uri),
      uid: it.uid,
      name: it.name || "",
      artists: (it.artists || []).map((a) => ({ name: a.name, uri: a.uri })),
      album: it.album ? { name: it.album.name, uri: it.album.uri, image: it.album.images?.[0]?.url || null } : null,
      durationMs: it.duration?.milliseconds ?? it.duration_ms ?? 0,
      meta: null,
      f: null,
      genresBy: {},
      genres: [],
      moods: [],
      scenes: [],
      aiTags: null,
      camelot: null,
      vocal: null,
    };
  }
  // 场景关键词表：AI 写的场景千变万化，筛选时按关键词归类（场景里含有任一同义词就算）
  const SCENE_GROUPS = [
    ["时间", [
      ["清晨", ["清晨", "早晨", "早上", "晨"]], ["午后", ["午后", "下午", "午间", "中午", "午睡"]],
      ["傍晚", ["傍晚", "黄昏", "日落", "夕阳", "晚霞", "晚风"]], ["深夜", ["深夜", "午夜", "夜晚", "晚上", "夜里", "夜色", "夜"]],
      ["凌晨", ["凌晨", "破晓", "天亮前"]], ["周末", ["周末", "假日", "假期", "休息日"]],
    ]],
    ["天气 / 季节", [
      ["雨天", ["雨"]], ["晴天", ["晴", "阳光", "烈日", "暖阳"]], ["雪天", ["雪"]], ["阴天 / 雾", ["阴天", "阴沉", "雾"]],
      ["夏天", ["夏"]], ["冬天", ["冬"]], ["春秋", ["春", "秋", "落叶"]],
    ]],
    ["地点", [
      ["家里 / 卧室", ["家里", "在家", "卧室", "床", "房间", "被窝"]], ["沙发", ["沙发"]], ["阳台 / 窗边", ["阳台", "窗"]],
      ["咖啡馆", ["咖啡"]], ["酒吧 / 夜店", ["酒吧", "夜店", "club", "俱乐部", "Club"]], ["派对", ["派对", "party", "Party", "狂欢", "after"]],
      ["音乐节 / 现场", ["音乐节", "现场", "舞台", "演出", "livehouse", "Livehouse"]], ["地下 / 仓库", ["地下", "仓库", "地库", "废弃"]],
      ["海边", ["海", "沙滩", "海滩", "岛"]], ["户外 / 山林", ["山", "森林", "户外", "露营", "公园", "草地", "田野"]],
      ["城市 / 街头", ["城市", "街", "都市", "霓虹", "高架", "天台", "楼顶"]], ["车上 / 公路", ["车", "公路", "高速", "环路", "隧道"]],
      ["健身房", ["健身房"]], ["办公室", ["办公", "工位", "公司"]],
    ]],
    ["活动", [
      ["开车", ["开车", "驾驶", "兜风", "飙车", "自驾", "夜驾"]], ["散步", ["散步", "漫步", "闲逛", "溜达"]],
      ["跑步", ["跑步", "慢跑", "夜跑", "晨跑"]], ["健身运动", ["健身", "运动", "冲刺", "训练", "撸铁", "燃脂"]],
      ["跳舞 / 蹦迪", ["跳舞", "蹦迪", "舞池", "摇摆", "起舞"]], ["学习工作", ["学习", "工作", "写代码", "编程", "专注", "加班", "效率"]],
      ["阅读写作", ["阅读", "看书", "翻书", "杂志", "写作", "日记"]], ["放空发呆", ["发呆", "放空", "冥想", "躺平", "瘫"]],
      ["睡前", ["睡前", "入睡", "助眠", "失眠", "睡"]], ["通勤", ["通勤", "地铁", "公交", "上班", "下班"]],
      ["约会 / 恋爱", ["约会", "恋", "情侣", "暧昧", "心动", "浪漫"]], ["独处 / 回忆", ["独处", "一个人", "独自", "回忆", "想念", "思念"]],
      ["旅行", ["旅行", "旅途", "出发", "飞机", "火车", "远行"]], ["做饭 / 洗澡", ["做饭", "厨房", "家务", "打扫", "澡", "浴"]],
      ["喝酒 / 聚会", ["喝酒", "微醺", "小酌", "聚会", "朋友"]],
    ]],
  ];
  const SCENE_KEY_LIST = SCENE_GROUPS.flatMap(([, keys]) => keys);
  const learnedList = () => Object.entries(settings.learnedScenes || {});
  const allSceneKeys = () => [...SCENE_KEY_LIST, ...learnedList()];
  // 一个词已经被某个关键词覆盖了吗？返回那个关键词
  function coveredBy(word) {
    for (const [key, words] of allSceneKeys()) {
      if (key === word || words.some((w) => word.includes(w) || (w.length >= 2 && w.includes(word)))) return key;
    }
    return null;
  }
  function sceneKeysOf(scenes, aiKeys = []) {
    const out = new Set();
    for (const [key, words] of allSceneKeys()) {
      if ((scenes || []).some((sc) => words.some((w) => sc.includes(w)))) out.add(key);
    }
    for (const k of aiKeys || []) { const c = coveredBy(k); if (c) out.add(c); }
    return [...out];
  }
  // 把新关键词加进词表；返回真正新增的
  function learnSceneKeys(keys) {
    const added = [];
    for (let k of keys || []) {
      k = String(k || "").trim().replace(/[，。、,.\s]/g, "");
      if (k.length < 2 || k.length > 6 || coveredBy(k)) continue;
      settings.learnedScenes = { ...(settings.learnedScenes || {}), [k]: [k] };
      added.push(k);
    }
    if (added.length) { saveSettings(); refreshSceneKeys(); }
    return added;
  }
  function refreshSceneKeys() {
    for (const a of analyses.values()) {
      for (const r of a.records) r.sceneKeys = sceneKeysOf(r.scenes, r.aiTags?.sceneKeys);
      a.facets = facetsOf(a.records);
    }
  }

  // 风格来源（显示名）
  const GENRE_SOURCES = [
    ["spotifyTrack", "Spotify（单曲）"], ["spotifyArtist", "Spotify（艺人）"], ["everynoise", "EveryNoise（艺人）"],
    ["lastfmTrack", "Last.fm（单曲）"], ["lastfmArtist", "Last.fm（艺人）"], ["deezer", "Deezer（专辑）"],
    ["musicbrainz", "MusicBrainz"], ["discogs", "Discogs"], ["ai", "AI 听歌"],
  ];
  // 按当前勾选的来源算出这首歌的风格
  function recomputeGenres(r) {
    const sel = Array.isArray(settings.genreSources) && settings.genreSources.length ? settings.genreSources : null;
    const tagSet = new Map();
    for (const [src, list] of Object.entries(r.genreSrc || {})) {
      if (sel && !sel.includes(src)) continue;
      for (const n of list) tagSet.set(n, (tagSet.get(n) || 0) + (src === "ai" ? 2 : 1));
    }
    r.genres = [...tagSet.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k).slice(0, 12);
  }

  // 音色/乐器：按编曲角色分四组。每项是 [英文名, 中文名, 匹配写法]，越具体的越靠前，最后是笼统的
  const SOUND_ROLES = [
    ["Drums", "鼓与打击乐", "#c94a63", [
      ["Kick", "底鼓", /kick|底鼓|踢鼓|大鼓|低音鼓|bass drum/], ["Snare", "军鼓", /snare|军鼓/], ["Rimshot", "鼓边", /rim ?shot|鼓边/],
      ["Clap", "拍手", /clap|拍手|掌声/], ["Snap", "响指", /\bsnaps?\b|响指/], ["Hi-Hat", "踩镲", /hi-? ?hat|踩镲|闭镲|开镲/],
      ["Cymbal", "镲片", /cymbal|crash|\bride\b|镲/], ["Shaker", "沙锤", /shaker|沙锤|沙槌/], ["Tambourine", "铃鼓", /tambourine|铃鼓/],
      ["Cowbell", "牛铃", /cowbell|牛铃/], ["Tom", "通鼓", /\btoms?\b|通鼓|嗵鼓/], ["Conga", "康加鼓", /conga|康加/], ["Bongo", "邦戈鼓", /bongo|邦戈/],
      ["Breakbeat", "碎拍", /break ?beat|\bbreaks?\b|碎拍/], ["Percussion", "打击乐", /percussi|打击乐|手鼓|djembe|木鱼/],
      ["Drum Machine", "鼓机", /drum machine|鼓机|电子鼓|\b[89]0[89]\b.*(drum|鼓)|\b909\b/], ["Drum Kit", "鼓组", /(?<!steel |hang |钢)(drum|鼓)|\bbeats?\b|节拍/],
    ]],
    ["Bass", "贝斯", "#8b5fd6", [
      ["Sub Bass", "超低音", /\bsub|超低/], ["Reese Bass", "Reese 贝斯", /reese/], ["808", "808 低音", /808/], ["Acid Bass", "酸性贝斯", /acid|303|酸性/],
      ["Slap Bass", "击勾弦贝斯", /slap|击勾弦|击弦/], ["Double Bass", "低音提琴", /double bass|upright|低音提琴|原声贝/],
      ["Electric Bass", "电贝斯", /electric bass|bass guitar|电贝|低音吉他/], ["Synth Bass", "合成贝斯", /synth|合成|moog/], ["Bass", "贝斯", /bass(?!oon)|贝斯|贝司|低音/],
    ]],
    ["Vocal", "人声", "#4f7fd9", [
      ["Vocal Chop", "人声切片", /chop|切片|采样|sample/], ["Choir", "合唱", /choir|合唱|唱诗/], ["Harmony", "和声", /harmon|和声|叠录|叠唱/],
      ["Rap", "说唱", /\brap|说唱/], ["Vocoder", "声码器", /vocoder|talk ?box|声码/], ["Spoken Word", "念白", /spoken|念白|独白|说话/],
      ["Beatbox", "口技", /beat ?box|口技/], ["Child Vocal", "童声", /child|kid|童声/], ["Female Vocal", "女声", /female|女/], ["Male Vocal", "男声", /\bmale|男/],
      ["Vocal", "人声", /vocal|voice|人声|歌声|演唱|吟唱|哼唱/],
    ]],
    ["Melody", "旋律与和声", "#5fb878", [
      ["Electric Piano", "电钢琴", /electric piano|\be-?piano|rhodes|wurli|电钢/], ["Piano", "钢琴", /piano|钢琴/], ["Accordion", "手风琴", /accordion|手风琴/],
      ["Organ", "风琴", /\borgans?\b|风琴/], ["Harpsichord", "羽管键琴", /harpsichord|羽管键琴|大键琴/], ["Clavinet", "击弦古钢琴", /clavinet|\bclav\b/],
      ["Acoustic Guitar", "木吉他", /acoustic guitar|nylon|木吉他|原声吉他|民谣吉他|古典吉他|尼龙/], ["Electric Guitar", "电吉他", /electric guitar|电吉他|失真吉他/], ["Guitar", "吉他", /guitar|吉他/],
      ["Kalimba", "卡林巴", /kalimba|卡林巴|拇指琴/], ["Marimba", "马林巴", /marimba|xylophone|马林巴|木琴/], ["Vibraphone", "颤音琴", /vibraphone|颤音琴/], ["Steel Pan", "钢鼓", /steel ?(pan|drum)|hang ?drum|钢鼓|手碟/],
      ["Harmonica", "口琴", /harmonica|口琴/], ["Harp", "竖琴", /\bharp\b|竖琴/], ["Sitar", "西塔琴", /sitar|西塔/], ["Guzheng", "古筝", /guzheng|古筝/], ["Erhu", "二胡", /erhu|二胡/],
      ["Pipa", "琵琶", /\bpipa\b|琵琶/], ["Koto", "日本筝", /\bkoto\b|日本筝/],
      ["Saxophone", "萨克斯", /\bsax|萨克斯/], ["Flute", "长笛", /flute|笛|箫/], ["Brass", "铜管", /brass|trumpet|trombone|\bhorns?\b|铜管|小号|长号|圆号/], ["Woodwind", "木管", /woodwind|clarinet|oboe|bassoon|木管|单簧|双簧|管乐/],
      ["Bell", "铃音", /bell|glocken|music box|铃|钟琴|八音盒/], ["Pluck", "拨弦", /pluck|拨弦|拨奏/], ["Strings", "弦乐", /string|violin|cello|viola|弦乐|提琴/],
      ["FX", "音效", /\bfx\b|riser|sweep|impact|noise|field record|音效|环境声|环境音|白噪|噪音|噪声/], ["Pad", "铺底", /\bpads?\b|drone|ambien|铺底|氛围/],
      ["Arp", "琶音", /\barp|琶音/], ["Lead", "主音", /\bleads?\b|主音|主旋律/], ["Stab", "短促和弦", /\bstabs?\b|短促和弦/], ["Chord", "和弦", /chord|和弦/],
      ["Sample", "采样", /sampl|采样/], ["Synth", "合成器", /synth|合成/],
    ]],
  ];
  // 笼统的叫法：同一个音色里已经认出更具体的，就不再算它
  const SOUND_GENERIC = { "Drum Kit": null, Bass: null, Vocal: null, Guitar: ["Acoustic Guitar", "Electric Guitar"], Piano: ["Electric Piano"] };
  const soundBase = (d) => `${d[0]}（${d[1]}）`;
  // 这个写法里含有哪些乐器，按出现先后排。认出一个就从文字里去掉，「电钢琴」不会再算成钢琴，「铜管质感合成器」则铜管和合成器都算
  function soundsIn(role, text) {
    const out = [];
    let t = text.toLowerCase();
    for (const d of SOUND_ROLES.find(([r]) => r === role)[3]) {
      const at = t.search(d[2]);
      if (at < 0) continue;
      t = t.replace(new RegExp(d[2].source, "g"), (x) => " ".repeat(x.length));
      out.push({ d, at });
    }
    const has = (n) => out.some((o) => o.d[0] === n);
    return out.filter(({ d }) => !(d[0] in SOUND_GENERIC) || !(SOUND_GENERIC[d[0]] ? SOUND_GENERIC[d[0]].some(has) : out.length > 1))
      .sort((a, b) => a.at - b.at).map((o) => o.d);
  }
  const SOUND_OTHER = "Other（其他）";
  // bases = 含有的乐器（筛选里只列这些，不带特点），full = 带特点的完整写法，如「Crisp Electronic Pluck（清脆电子拨弦）」。
  // plain = 英文名是我们按乐器补的，没有带特点。只有中文的（旧标签）补英文名，只有英文的补中文名
  function soundOf(role, raw) {
    const s = String(raw).replace(/·/g, " ").trim();
    let ds = soundsIn(role, s);
    if (!ds.length) ds = SOUND_ROLES.map(([r]) => soundsIn(r, s)).filter((l) => l.length).pop() || [];
    const cjk = (x) => /[\u4e00-\u9fff]/.test(x);
    const m = s.match(/^(.+?)\s*[（(]\s*(.+?)\s*[）)]$/), en = ds.map((d) => d[0]).join(" ");
    let full = s, plain = false;
    if (m) full = cjk(m[1]) && !cjk(m[2]) ? `${m[2]}（${m[1]}）` : `${m[1]}（${m[2]}）`;
    else if (ds.length) {
      if (ds.length === 1 && (s === ds[0][1] || s.toLowerCase() === en.toLowerCase())) full = soundBase(ds[0]);
      else if (cjk(s)) { full = `${en}（${s}）`; plain = true; }
      else full = `${s}（${ds.map((d) => d[1]).join("")}）`;
    }
    return { bases: ds.length ? ds.map(soundBase) : [SOUND_OTHER], full, plain };
  }
  // 旧标签只有乐器名，没有角色：按名称推一个
  function guessRole(t) {
    if (/vocal|voice|人声|男声|女声|童声|歌声|合唱(?!效果)|唱诗|choir|和声|说唱|\brap\b|吟唱|哼唱|beat ?box|口技|vocoder|talk ?box|声码/.test(t)) return "Vocal";
    if (soundsIn("Drums", t).length) return "Drums";
    if (/bass(?!oon)|贝斯|贝司|低音|超低|\b808\b|\bsub\b|reese/.test(t)) return "Bass";
    return "Melody";
  }
  const hasSoundRoles = (tags) => !!tags?.instruments && !Array.isArray(tags.instruments);
  // 一首歌的音色 -> [[角色, [{ bases, full, plain }...]], ...]，只返回有内容的组
  function soundsOf(tags) {
    if (!tags) return [];
    const by = Object.fromEntries(SOUND_ROLES.map(([r]) => [r, new Map()]));
    const add = (role, x) => { const o = soundOf(role, x); by[role].set(o.full, o); };
    if (hasSoundRoles(tags)) {
      for (const [role] of SOUND_ROLES) for (const x of tags.instruments[role] || []) add(role, x);
    } else {
      for (const raw of tags.instruments || []) {
        for (const x of String(raw).split(/[\/、,，&+＋；;]|与|(?<![柔温平缓饱祥暖谦调])和(?!声|弦|音|谐|缓|煦)/)) if (x.trim()) add(guessRole(x.toLowerCase()), x);
      }
    }
    // 「人声」字段（男声 / 女声 / 说唱…）也算进 Vocal；新标签的 Vocal 组已经有内容就不用补
    if (tags.vocal && !/^无|没有|纯音乐/.test(tags.vocal) && !(hasSoundRoles(tags) && by.Vocal.size)) {
      for (const x of tags.vocal.split(/[\/、,，|]/)) { const d = soundsIn("Vocal", x)[0]; if (d) by.Vocal.set(soundBase(d), { bases: [soundBase(d)], full: soundBase(d), plain: false }); }
    }
    return SOUND_ROLES.map(([role]) => {
      const l = [...by[role].values()], bare = (o) => o.bases.length === 1 && o.full === o.bases[0];
      // 已经有更具体的，就不再列没写特点的同类，也不列笼统的「人声」「贝斯」等
      return [role, l.filter((o) => !bare(o) || !l.some((p) => p !== o && (p.bases.includes(o.bases[0]) || SOUND_GENERIC[o.bases[0].split("（")[0]] === null)))];
    }).filter(([, l]) => l.length);
  }
  // 旧标签里只差「质感 / 感 / 式」这种字的算同一种，如 铜管质感合成器 = 铜管感合成器 = 铜管式合成器
  const soundVariant = (o) => (o.plain ? o.full.replace(/（(.+)）$/, (_, z) => `（${z.replace(/质感|风格|般的?|(?<![老旧新])式的?|(?<![性动])感的?(?![性伤觉])|的/g, "") || z}）`) : o.full);
  // 筛选用的键带上角色：乐器「Melody · Pluck（拨弦）」，含它的具体音色再接一段「 · Crisp Electronic Pluck（清脆电子拨弦）」
  const instrKeysOf = (tags) => [...new Set(soundsOf(tags).flatMap(([role, l]) => l.flatMap((o) => o.bases.flatMap((b) => [`${role} · ${b}`, `${role} · ${b} · ${soundVariant(o)}`]))))];
  const isSoundDetail = (k) => k.split(" · ").length > 2;
  // 去 Splice 搜索用的英文词。英文名里没带特点的（多半是旧标签），按对照表把中文特点译过来，不用重新打标签
  const SOUND_WORDS = [
    ["清脆", "crisp"], ["明亮", "bright"], ["清亮", "bright"], ["温暖", "warm"], ["暖", "warm"], ["柔和", "soft"], ["柔软", "soft"], ["轻柔", "soft"], ["圆润", "round"],
    ["厚重", "heavy"], ["厚实", "thick"], ["浑厚", "thick"], ["肥厚", "fat"], ["深沉", "deep"], ["低沉", "deep"], ["重型", "heavy"], ["强劲", "punchy"], ["有力", "punchy"], ["短促", "short"], ["紧实", "tight"], ["紧凑", "tight"],
    ["干净", "clean"], ["清澈", "clear"], ["空灵", "ethereal"], ["梦幻", "dreamy"], ["缥缈", "airy"], ["飘渺", "airy"], ["气声", "breathy"], ["空气感", "airy"], ["宽广", "wide"], ["宽阔", "wide"], ["氛围", "ambient"],
    ["失真", "distorted"], ["粗糙", "gritty"], ["颗粒", "gritty"], ["沙哑", "raspy"], ["尖锐", "sharp"], ["刺耳", "harsh"], ["暗黑", "dark"], ["黑暗", "dark"], ["阴暗", "dark"], ["暗", "dark"], ["复古", "retro"], ["老式", "vintage"], ["低保真", "lofi"],
    ["模拟", "analog"], ["数字", "digital"], ["电子", "electronic"], ["原声", "acoustic"], ["酸性", "acid"], ["金属", "metallic"], ["木质", "wooden"], ["玻璃", "glassy"], ["铜管", "brass"], ["弦乐", "string"],
    ["弹跳", "bouncy"], ["律动", "groovy"], ["滚动", "rolling"], ["滑音", "glide"], ["脉冲", "pulsing"], ["摇摆", "swing"], ["四拍", "four on the floor"], ["四四拍", "four on the floor"], ["切分", "syncopated"], ["切片", "chopped"], ["上升", "riser"], ["下坠", "downlifter"], ["冲击", "impact"],
    ["变调", "pitched"], ["叠加", "layered"], ["混响", "reverb"], ["延迟", "delay"], ["侧链", "sidechain"], ["闷", "muted"], ["湿润", "wet"], ["干声", "dry"], ["史诗", "epic"], ["欢快", "happy"], ["忧郁", "sad"], ["激昂", "energetic"], ["迷幻", "psychedelic"], ["合成", "synth"],
  ];
  function spliceQuery({ full, plain }) {
    const m = full.match(/^(.+?)（(.+)）$/);
    const en = (m ? m[1] : full).replace(/[\u3000-\u9fff\uff00-\uffef]+/g, " ").replace(/\s+/g, " ").trim();
    if (!plain) return en;
    const have = en.toLowerCase(), add = [];
    let rest = m[2];
    for (const [z, w] of SOUND_WORDS) if (rest.includes(z)) { rest = rest.split(z).join(" "); if (!have.includes(w) && !add.includes(w)) add.push(w); }
    return [...add.slice(0, 3), en].join(" ").trim();
  }
  // Splice 不能嵌进 Spotify，Spotify 又只能把网址交给系统浏览器、每次开新标签页，所以经过中转页 splice/index.html，
  // 由它让同一个 Splice 标签页跳转。搜索词放在 # 后面
  const spliceLink = (q) => `https://susanli92.github.io/spicetify-ai-filter/splice/#q=${encodeURIComponent(q)}`;
  const MOOD_SOURCES = [["ai", "AI 听歌"], ["data", "Spotify 音频数据"], ["tags", "平台标签"]];
  function recomputeMoods(r) {
    const sel = Array.isArray(settings.moodSources) && settings.moodSources.length ? settings.moodSources : null;
    const set = new Set();
    for (const [k] of MOOD_SOURCES) if (!sel || sel.includes(k)) for (const m of r.moodsBy?.[k] || []) set.add(m);
    r.moods = [...set];
  }
  function finalizeRecord(r) {
    const moodData = moodsFromFeatures(r.f), moodTags = new Set(), moodAi = new Set();
    const enabled = {
      spotifyTrack: settings.srcSpotifyTrack, spotifyArtist: settings.srcSpotifyArtist, everynoise: settings.srcEveryNoise,
      lastfmArtist: settings.srcLastfmArtist, lastfmTrack: settings.srcLastfmTrack, deezer: settings.srcDeezer,
      musicbrainz: settings.srcMusicBrainz, discogs: settings.srcDiscogs, essentia: false,
    };
    r.genreSrc = {};
    for (const [srcName, list] of Object.entries(r.genresBy)) {
      if (enabled[srcName] === false) continue;
      const out = [];
      for (const t of list || []) {
        const n = normTag(t);
        if (!n) continue;
        if (MOOD_TAGS[n]) { moodTags.add(MOOD_TAGS[n]); continue; }
        if (r.artists.some((a) => (a.name || "").toLowerCase() === n)) continue;
        if (!out.includes(n)) out.push(n);
      }
      if (out.length) r.genreSrc[srcName] = out;
    }
    if (r.aiTags) {
      const ai = (r.aiTags.genres || []).map(normTag).filter(Boolean);
      if (ai.length) r.genreSrc.ai = [...new Set(ai)];
      for (const m of r.aiTags.moods || []) moodAi.add(m);
    }
    r.scenes = r.aiTags?.scenes ? [...r.aiTags.scenes] : [];
    r.sceneKeys = sceneKeysOf(r.scenes, r.aiTags?.sceneKeys);
    r.instrKeys = instrKeysOf(r.aiTags);
    recomputeGenres(r);
    r.moodsBy = { ai: [...moodAi], data: moodData, tags: [...moodTags] };
    recomputeMoods(r);
    r.camelot = camelotOf(r.f);
    r.vocal = r.f?.instr == null ? null : r.f.instr >= 50 ? "instrumental" : "vocal";
    return r;
  }

  // 进度汇总：多个来源同时跑时合并显示
  function makeTracker(onProgress) {
    const tasks = new Map();
    let last = 0, timer = null;
    const emit = () => {
      timer = null; last = Date.now();
      let tot = 0, d = 0;
      const parts = [];
      for (const [n, t] of tasks) {
        tot += t.total; d += Math.min(t.done, t.total);
        if (!t.finished && t.total) parts.push(`${n} ${Math.min(t.done, t.total)}/${t.total}`);
      }
      onProgress(parts.join(" · ") || "整理中…", tot ? d / tot : 1);
    };
    const ping = () => { if (!timer) timer = setTimeout(emit, Math.max(0, 250 - (Date.now() - last))); };
    return {
      start(n, total) { tasks.set(n, { done: 0, total, finished: !total }); ping(); },
      tick(n, k = 1) { const t = tasks.get(n); if (t) { t.done += k; ping(); } },
      finish(n) { const t = tasks.get(n); if (t) { t.done = t.total; t.finished = true; ping(); } },
      reset() { tasks.clear(); },
    };
  }

  const RETRY_MS = 7 * 24 * 3600 * 1000;
  const fresh = (ts) => !!ts && Date.now() - ts < RETRY_MS;

  // MusicBrainz 批量：一次查 25 个 ISRC（Lucene OR），1 次/秒，比逐首快 20 多倍
  async function musicbrainzBatch(isrcs) {
    const wait = 1100 - (Date.now() - mbLast);
    if (wait > 0) await sleep(wait);
    mbLast = Date.now();
    const q = isrcs.map((x) => `isrc:${x}`).join(" OR ");
    const j = await fetchJson(`https://musicbrainz.org/ws/2/recording?query=${encodeURIComponent(q)}&limit=100&fmt=json`, {}, 20000);
    const out = new Map();
    let sawIsrcField = false;
    for (const rec of j?.recordings || []) {
      if (Array.isArray(rec.isrcs)) sawIsrcField = true;
      const tags = [...(rec.genres || []), ...(rec.tags || [])].filter((t) => (t.count ?? 1) >= 1).map((t) => t.name);
      for (const isrc of rec.isrcs || []) {
        if (!isrcs.includes(isrc)) continue;
        out.set(isrc, [...new Set([...(out.get(isrc) || []), ...tags])].slice(0, 8));
      }
    }
    return { out, ok: sawIsrcField || !(j?.recordings || []).length };
  }

  async function analyzeRecords(records, onProgress = () => {}, isCancelled = () => false, opts = {}) {
    const { onFastDone = null, skipSlow = false } = opts;
    const tracks = records.filter((r) => isTrackUri(r.uri));
    const ids = tracks.map((r) => r.id);
    const byId = new Map(tracks.map((r) => [r.id, r]));

    // 0) 读缓存（之前分析过的来源不会重新请求）
    onProgress("读取缓存…", 0);
    const cached = await dbGetMany("tracks", ids);
    for (const [id, c] of cached) {
      const r = byId.get(id);
      if (!r) continue;
      r.meta = c.meta || null;
      r.f = c.f || null;
      r.metaMiss = c.metaMiss || 0;
      r.fMiss = c.fMiss || 0;
      r.genresBy = { ...(c.genresBy || {}) };
    }
    const tagCache = await dbGetMany("tags", ids);
    for (const [id, t] of tagCache) { const r = byId.get(id); if (r) r.aiTags = t; }
    const save = (r) => pendingWrites.tracks.push([r.id, { meta: r.meta, f: r.f, metaMiss: r.metaMiss || 0, fMiss: r.fMiss || 0, genresBy: r.genresBy, ts: Date.now() }]);
    const flushTimer = setInterval(() => { flushWrites(); }, 3000);
    const T = makeTracker(onProgress);

    // 艺人信息
    const artistIds = [...new Set(tracks.flatMap((r) => r.artists.map((a) => idOf(a.uri))).filter(Boolean))];
    const artistCache = await dbGetMany("artists", artistIds);
    const artistInfo = new Map(artistIds.map((id) => [id, { ...(artistCache.get(id) || {}) }]));
    const artistName = new Map();
    for (const r of tracks) for (const a of r.artists) artistName.set(idOf(a.uri), a.name);
    const saveArtist = (id) => pendingWrites.artists.push([id, artistInfo.get(id)]);

    try {
      /* ---------- 快速来源：同时跑 ---------- */
      const fast = [];
      // 元数据（年份、ISRC、热度）
      fast.push((async () => {
        const need = tracks.filter((r) => !r.meta && !fresh(r.metaMiss));
        T.start("年份", need.length);
        await pool(need, 16, async (r) => {
          const m = await fetchTrackMeta(r.id);
          if (m) r.meta = m; else r.metaMiss = Date.now();
          save(r); T.tick("年份");
        }, isCancelled);
        T.finish("年份");
      })());
      // 音频特征
      fast.push((async () => {
        let need = tracks.filter((r) => !r.f && !fresh(r.fMiss));
        if (settings.srcSpotifyFeatures && need.length) {
          T.start("BPM/能量", need.length);
          await pool(need, 16, async (r) => {
            const f = await fetchSpotifyFeatures(r.id);
            if (f) { r.f = f; save(r); }
            T.tick("BPM/能量");
          }, isCancelled);
          T.finish("BPM/能量");
        }
        need = need.filter((r) => !r.f);
        if (settings.srcReccoBeats && need.length && !isCancelled()) {
          T.start("ReccoBeats", need.length);
          const m = await fetchReccoFeaturesBatch(need.map((r) => r.id));
          for (const [id, f] of m) { const r = byId.get(id); if (r) { r.f = f; save(r); } }
          T.finish("ReccoBeats");
        }
        for (const r of need) if (!r.f) { r.fMiss = Date.now(); save(r); }
      })());
      // Spotify 单曲风格
      if (settings.srcSpotifyTrack) fast.push((async () => {
        const need = tracks.filter((r) => !r.genresBy.spotifyTrack);
        if (!need.length) return;
        T.start("Spotify 单曲风格", need.length);
        const m = await fetchSpotifyTrackGenres(need.map((r) => r.uri));
        for (const r of need) if (m.has(r.uri)) { r.genresBy.spotifyTrack = m.get(r.uri); save(r); }
        T.finish("Spotify 单曲风格");
      })());
      // 艺人风格：先一次性查社区缓存（Spotify 艺人 / EveryNoise / Last.fm），缺的再分别补
      fast.push((async () => {
        const wantSp = settings.srcSpotifyArtist, wantEn = settings.srcEveryNoise, wantLf = settings.srcLastfmArtist;
        const missing = (id) => {
          const i = artistInfo.get(id);
          return (wantSp && !i.spotify) || (wantEn && !i.everynoise) || (wantLf && !i.lastfm);
        };
        const needCloud = artistIds.filter((id) => missing(id) && !fresh(artistInfo.get(id).cloudTs));
        if (needCloud.length && (wantSp || wantEn || wantLf)) {
          T.start("艺人风格（社区缓存）", needCloud.length);
          const m = await fetchArtistCloud(needCloud, isCancelled);
          for (const [id, v] of m) {
            const i = artistInfo.get(id);
            if (v.spotify && !i.spotify) i.spotify = v.spotify;
            if (v.everynoise && !i.everynoise) i.everynoise = v.everynoise;
            if (v.lastfm && v.lastfm.length && !i.lastfm) i.lastfm = v.lastfm;
            i.cloudTs = Date.now();
            saveArtist(id);
          }
          T.finish("艺人风格（社区缓存）");
        }
        if (isCancelled()) return;
        const sub = [];
        // EveryNoise：缓存里没有的再问一次
        if (wantEn) sub.push((async () => {
          const need = artistIds.filter((id) => !artistInfo.get(id).everynoise);
          if (!need.length) return;
          T.start("EveryNoise", need.length);
          const m = await fetchEveryNoise(need, isCancelled);
          for (const [id, g] of m) { artistInfo.get(id).everynoise = g; saveArtist(id); }
          T.finish("EveryNoise");
        })());
        // Last.fm：有 Key 时，缓存里没有的直接问 Last.fm
        if (wantLf && settings.lastfmKey) sub.push((async () => {
          const need = artistIds.filter((id) => !artistInfo.get(id).lastfm);
          if (!need.length) return;
          T.start("Last.fm 艺人", need.length);
          await pool(need, 5, async (id) => {
            artistInfo.get(id).lastfm = (await lastfmArtistTags(artistName.get(id) || "")) || [];
            saveArtist(id); T.tick("Last.fm 艺人");
          }, isCancelled);
          T.finish("Last.fm 艺人");
        })());
        await Promise.all(sub);
      })());
      await Promise.all(fast);
      if (isCancelled()) return records;

      // 合并艺人风格
      for (const r of tracks) {
        const sp = [], lf = [], en = [];
        for (const a of r.artists) {
          const info = artistInfo.get(idOf(a.uri));
          if (!info) continue;
          if (info.spotify) sp.push(...info.spotify);
          if (info.lastfm) lf.push(...info.lastfm);
          if (info.everynoise) en.push(...info.everynoise.slice(0, 8));
        }
        delete r.genresBy.spotifyArtist; delete r.genresBy.lastfmArtist; delete r.genresBy.everynoise;
        if (sp.length) r.genresBy.spotifyArtist = [...new Set(sp)];
        if (lf.length) r.genresBy.lastfmArtist = [...new Set(lf)];
        if (en.length) r.genresBy.everynoise = [...new Set(en)];
      }
      records.forEach(finalizeRecord);
      await flushWrites();
      if (onFastDone) onFastDone();
      if (skipSlow) return records;

      /* ---------- 慢速来源：后台同时跑，跑完自动更新 ---------- */
      T.reset();
      const slow = [];
      if (settings.srcLastfmTrack && settings.lastfmKey) slow.push((async () => {
        const need = tracks.filter((r) => !r.genresBy.lastfmTrack);
        T.start("Last.fm 单曲", need.length);
        await pool(need, 5, async (r) => {
          r.genresBy.lastfmTrack = await lastfmTrackTags(r.artists[0]?.name || "", r.name);
          save(r); T.tick("Last.fm 单曲");
        }, isCancelled);
        T.finish("Last.fm 单曲");
      })());
      if (settings.srcDeezer) slow.push((async () => {
        const need = tracks.filter((r) => r.meta?.isrc && !r.genresBy.deezer);
        const albumGenre = new Map();
        T.start("Deezer", need.length);
        await pool(need, 6, async (r) => {
          const d = await deezerByIsrc(r.meta.isrc);
          if (d?.bpm && (!r.f || !r.f.tempo)) r.f = { ...(r.f || { key: -1, mode: -1 }), tempo: d.bpm, src: r.f?.src || "deezer" };
          let g = [];
          if (d?.albumId) {
            const k = String(d.albumId);
            if (!albumGenre.has(k)) {
              albumGenre.set(k, (async () => {
                const c = (await dbGetMany("albums", [k])).get(k);
                if (c) return c;
                const v = await deezerAlbumGenres(d.albumId);
                pendingWrites.albums.push([k, v]);
                return v;
              })());
            }
            g = await albumGenre.get(k);
          }
          r.genresBy.deezer = g;
          save(r); T.tick("Deezer");
        }, isCancelled);
        T.finish("Deezer");
      })());
      if (settings.srcMusicBrainz) slow.push((async () => {
        const need = tracks.filter((r) => r.meta?.isrc && !r.genresBy.musicbrainz);
        T.start("MusicBrainz", need.length);
        for (const part of chunk(need, 25)) {
          if (isCancelled()) break;
          try {
            const { out, ok } = await musicbrainzBatch(part.map((r) => r.meta.isrc));
            if (ok) {
              for (const r of part) { r.genresBy.musicbrainz = out.get(r.meta.isrc) || []; save(r); }
            } else {
              for (const r of part) { if (isCancelled()) break; r.genresBy.musicbrainz = await musicbrainzByIsrc(r.meta.isrc); save(r); }
            }
          } catch (e) {
            if (e.status === 503 || e.status === 429) await sleep(3000);
          }
          T.tick("MusicBrainz", part.length);
        }
        T.finish("MusicBrainz");
      })());
      if (settings.srcDiscogs && settings.discogsToken) slow.push((async () => {
        const need = tracks.filter((r) => r.album?.name && !r.genresBy.discogs);
        const groups = new Map();
        for (const r of need) {
          const k = `${r.artists[0]?.name}|${r.album.name}`;
          if (!groups.has(k)) groups.set(k, []);
          groups.get(k).push(r);
        }
        T.start("Discogs（按专辑）", groups.size);
        for (const [k, list] of groups) {
          if (isCancelled()) break;
          const st = await discogsStyles(list[0].artists[0]?.name || "", list[0].album.name);
          for (const r of list) { r.genresBy.discogs = st; save(r); }
          T.tick("Discogs（按专辑）");
        }
        T.finish("Discogs（按专辑）");
      })());
      if (slow.length) {
        await Promise.all(slow);
        records.forEach(finalizeRecord);
      }
    } finally {
      clearInterval(flushTimer);
      await flushWrites();
    }
    onProgress("完成", 1);
    return records;
  }

  /* ------------------------------------------------------------------ *
   * 歌单内容读取 + 原歌单视图替换（直接显示筛选结果，不新建歌单）
   * ------------------------------------------------------------------ */
  // 记住 Spotify 原本的函数，只记一次。之后不管别的插件怎么包装，我们都直接调用原函数，
  // 避免和 Sort-Play 互相一层层套娃（套得越多越卡，最后整个页面无响应）
  const ORIG_GET_CONTENTS = PlaylistAPI.getContents.__aifOrig || PlaylistAPI.getContents.bind(PlaylistAPI);
  const ORIG_GET_PLAYLIST = PlaylistAPI.getPlaylist ? (PlaylistAPI.getPlaylist.__aifOrig || PlaylistAPI.getPlaylist.bind(PlaylistAPI)) : null;
  const ORIG_PLAY = Platform.PlayerAPI?.play ? (Platform.PlayerAPI.play.__aifOrig || Platform.PlayerAPI.play.bind(Platform.PlayerAPI)) : null;
  const LIB = Platform.LibraryAPI;
  const ORIG_LIB_GET_TRACKS = LIB?.getTracks ? (LIB.getTracks.__aifOrig || LIB.getTracks.bind(LIB)) : null;
  const prevGetContents = ORIG_GET_CONTENTS;
  const prevGetPlaylist = ORIG_GET_PLAYLIST;
  const prevPlay = ORIG_PLAY;

  // 「已点赞的歌曲」：Spotify 内部当成一个特殊歌单，编号有好几种写法，统一成一个
  const LIKED = "spotify:user:@me:collection";
  const canon = (u) => (typeof u === "string" && (/^spotify:user:[^:]+:collection$/.test(u) || u === "spotify:collection:tracks") ? LIKED : u);
  async function likedContextUri() {
    try {
      const name = Platform.username || (await Platform.UserAPI?.getUser?.())?.username;
      if (name) return `spotify:user:${name}:collection`;
    } catch (_) {}
    return LIKED;
  }

  fetchAllRaw = traced("读取歌单全部歌曲", fetchAllRaw); filteredItems = traced("计算筛选视图", filteredItems);
  async function fetchAllRaw(uri, options) {
    if (uri === LIKED && !options) {
      try {
        const r = await prevGetContents(LIKED);
        if (Array.isArray(r?.items) && r.items.length) {
          const items = [...r.items];
          const total = typeof r.totalLength === "number" ? r.totalLength : items.length;
          while (items.length < total) {
            const page = await prevGetContents(LIKED, { offset: items.length, limit: 500 });
            if (!page?.items?.length) break;
            items.push(...page.items);
          }
          return items;
        }
      } catch (_) {}
      try {
        const lib = await (ORIG_LIB_GET_TRACKS || Platform.LibraryAPI.getTracks.bind(Platform.LibraryAPI))({ limit: Number.MAX_SAFE_INTEGER });
        return lib?.items || [];
      } catch (_) { return []; }
    }
    const base = options ? { ...options } : null;
    if (base) { delete base.offset; delete base.limit; }
    const first = base ? await prevGetContents(uri, { ...base, offset: 0, limit: 10000 }) : await prevGetContents(uri);
    const items = Array.isArray(first?.items) ? [...first.items] : [];
    const total = typeof first?.totalLength === "number" ? first.totalLength : items.length;
    let offset = items.length;
    while (items.length && offset < total) {
      const page = await prevGetContents(uri, { ...(base || {}), offset, limit: 500 });
      const p = page?.items || [];
      if (!p.length) break;
      items.push(...p);
      offset += p.length;
    }
    return items;
  }

  // 正在生效的筛选：playlistUri -> { allowed:Set<uri>, cache:Map<optionsKey, items>, lastKey, label }
  const viewFilters = new Map();
  const optKey = (o) => {
    if (!o) return "";
    const c = { ...o };
    delete c.offset; delete c.limit;
    try { return JSON.stringify(c); } catch (_) { return "x"; }
  };
  async function filteredItems(uri, options) {
    const st = viewFilters.get(uri);
    const k = optKey(options);
    st.lastKey = k;
    if (!st.cache.has(k)) {
      const raw = await fetchAllRaw(uri, options);
      st.cache.set(k, raw.filter((it) => st.allowed.has(it.uri)));
    }
    return st.cache.get(k);
  }

  // 按发行日期或播放量排序（只改显示顺序，不改歌单本身）：列表地址 -> { key: "date"|"plays", dir: "desc"|"asc", cache: Map }
  const viewSorts = new Map();
  const viewLast = new Map(); // 最近一次显示出来的完整列表，播放时按这个顺序
  const relDates = new Map(); // trackUri -> "YYYY-MM-DD"
  const hasView = (u) => viewFilters.has(u) || viewSorts.has(u);
  function dateOf(uri) {
    if (relDates.has(uri)) return relDates.get(uri);
    for (const a of analyses.values()) { const r = a.records.find((x) => x.uri === uri); if (r?.meta?.date) { relDates.set(uri, r.meta.date); return r.meta.date; } }
    return null;
  }
  const playCounts = new Map(); // trackUri -> 播放量（0 = Spotify 没给）
  const playsOf = (uri) => (playCounts.has(uri) ? playCounts.get(uri) : null);
  const SORT_LABEL = { date: "发行日期", plays: "播放量" };
  // 没有日期 / 播放量的排在最后
  function sortItems(items, { key, dir }) {
    const val = key === "plays" ? (it) => playsOf(it.uri) || "" : (it) => dateOf(it.uri) || "";
    const sign = dir === "asc" ? 1 : -1;
    return items.map((it) => [val(it), it])
      .sort(([a], [b]) => (a === b ? 0 : a === "" ? 1 : b === "" ? -1 : (a < b ? -1 : 1) * sign)).map(([, it]) => it);
  }
  async function viewItems(uri, options) {
    let items;
    if (viewFilters.has(uri)) items = await filteredItems(uri, options);
    else {
      const so = viewSorts.get(uri);
      const k = optKey(options);
      if (!so.cache.has(k)) so.cache.set(k, await fetchAllRaw(uri, options));
      items = so.cache.get(k);
    }
    const so = viewSorts.get(uri);
    if (so) items = sortItems(items, so);
    if (!options || !options.offset) viewLast.set(uri, items);
    return items;
  }
  // 音乐人主页的「热门」列表（spotify:list:…:artist_…）走 ListPlatformAPI.getListContents，页面只显示前 5 或 10 首
  let ORIG_LIST_CONTENTS = null, listApi = Platform.ListPlatformAPI || null;
  const allListItems = async (uri, opts) => (await ORIG_LIST_CONTENTS(uri, { ...(opts || {}), offset: 0, limit: 500 }))?.data || [];
  function hookListApi() {
    if (typeof listApi?.getListContents !== "function") return false;
    if (listApi.getListContents.__aif) return true;
    ORIG_LIST_CONTENTS = ORIG_LIST_CONTENTS || listApi.getListContents.__aifOrig || listApi.getListContents.bind(listApi);
    listApi.getListContents = traced("接管：读音乐人热门", async function (uri, opts) {
      if (viewSorts.has(uri)) {
        try {
          const items = sortItems(await allListItems(uri, opts), viewSorts.get(uri));
          viewLast.set(uri, items); // 播放时按这个顺序
          const offset = opts?.offset || 0, limit = opts?.limit ?? items.length;
          return { data: items.slice(offset, offset + limit), offset, limit, totalLength: items.length };
        } catch (e) { WARN("音乐人热门排序出错，显示原顺序", e); }
      }
      return ORIG_LIST_CONTENTS(uri, opts);
    });
    listApi.getListContents.__aif = true;
    listApi.getListContents.__aifOrig = ORIG_LIST_CONTENTS;
    return true;
  }
  // 按我们给的顺序播放。上下文不能写真实的歌单地址：Spotify 会自己重新读那个歌单，忽略 pages，结果按原顺序放。
  // 所以用自己的地址；真实地址放在 page_uri，歌单页的暂停按钮和正在播放的高亮靠它认（对应 state.index.pageURI）
  const ORDER_CTX = "spotify:internal:ai-filter";
  const orderDiag = { last: null };
  let orderRun = 0;
  async function playInOrder(realUri, items, origin, opts, metadata) {
    const list = items.map((t) => ({ uri: t.uri, uid: t.uid ?? "" }));
    const ctx = { uri: ORDER_CTX, pages: [{ items: list, metadata: { page_uri: realUri } }] };
    if (metadata) ctx.metadata = metadata;
    // 来源是 your_library 时，Spotify 会把序号按每页 150 首拆开，我们只有一页
    const from = origin?.featureIdentifier === "your_library" ? { ...origin, featureIdentifier: "playlist" } : (origin || {});
    const res = await prevPlay(ctx, from, opts);
    const run = ++orderRun, at = opts?.skipTo?.index || 0;
    setTimeout(() => { if (run === orderRun) checkOrder(list, at); }, 2500);
    return res;
  }
  // 播放后核对一次接下来的歌，结果写进诊断信息
  function checkOrder(list, at) {
    try {
      const P = Platform.PlayerAPI, st = P.getState?.();
      if (st?.context?.uri !== ORDER_CTX) { orderDiag.last = { ok: false, ctx: st?.context?.uri || null }; return; }
      const next = (P.getQueue?.()?.nextUp || []).slice(0, 5).map((t) => t.uri);
      const want = list.slice(at + 1, at + 6).map((t) => t.uri);
      orderDiag.last = { ok: !next.some((u, i) => want[i] && u !== want[i]), shuffle: !!st.shuffle, next, want };
      if (st.shuffle) notify("随机播放开着，所以不会按列表顺序放。关掉播放栏的随机播放就行");
    } catch (e) { WARN("核对播放顺序失败", e); }
  }
  function installHooks() {
    hookListApi();
    if (!PlaylistAPI.getContents.__aif) {
    PlaylistAPI.getContents = traced("接管：读歌单", async function (uri, options) {
      hookHit("PlaylistAPI.getContents " + (canon(uri) === LIKED ? "(点赞)" : ""));
      if (typeof uri === "string" && hasView(canon(uri))) {
        try {
          const items = await viewItems(canon(uri), options);
          const offset = typeof options?.offset === "number" ? options.offset : 0;
          const limit = typeof options?.limit === "number" ? options.limit : items.length;
          return { items: items.slice(offset, offset + limit), totalLength: items.length, unfilteredTotalLength: items.length, offset, limit };
        } catch (e) { WARN("筛选视图出错，显示原歌单", e); }
      }
      return options === undefined ? prevGetContents(uri) : prevGetContents(uri, options);
    });
    PlaylistAPI.getContents.__aif = true;
    PlaylistAPI.getContents.__aifOrig = ORIG_GET_CONTENTS;
    }

    if (PlaylistAPI.getPlaylist && !PlaylistAPI.getPlaylist.__aif) {
      PlaylistAPI.getPlaylist = traced("接管：读歌单信息", async function (uri, metaOpts, contentsOpts) {
        hookHit("PlaylistAPI.getPlaylist " + (canon(uri) === LIKED ? "(点赞)" : ""));
        const res = await prevGetPlaylist(uri, metaOpts, contentsOpts);
        if (res?.contents && typeof uri === "string" && hasView(canon(uri))) {
          try {
            const items = await viewItems(canon(uri), contentsOpts);
            const offset = typeof contentsOpts?.offset === "number" ? contentsOpts.offset : 0;
            const limit = typeof contentsOpts?.limit === "number" ? contentsOpts.limit : items.length;
            return { ...res, contents: { ...res.contents, items: items.slice(offset, offset + limit), totalLength: items.length, unfilteredTotalLength: items.length, offset, limit } };
          } catch (_) {}
        }
        return res;
      });
      PlaylistAPI.getPlaylist.__aif = true;
      PlaylistAPI.getPlaylist.__aifOrig = ORIG_GET_PLAYLIST;
    }

    if (Platform.PlayerAPI?.play && !Platform.PlayerAPI.play.__aif) {
      Platform.PlayerAPI.play = traced("接管：播放", async function (context, origin, options) {
        const ctxUri = typeof context === "string" ? context : context?.uri;
        if (typeof ctxUri === "string" && hasView(canon(ctxUri)) && !(typeof context === "object" && context?.pages)) {
          const items = viewLast.get(canon(ctxUri));
          if (items?.length) {
            const opts = options ? { ...options } : {};
            if (opts.skipTo) {
              const { uid, uri: su } = opts.skipTo;
              let idx = uid ? items.findIndex((t) => t.uid === uid) : -1;
              if (idx < 0 && su) idx = items.findIndex((t) => t.uri === su);
              if (idx >= 0) opts.skipTo = { ...opts.skipTo, index: idx };
            }
            return playInOrder(ctxUri, items, origin, opts, typeof context === "object" ? context.metadata : undefined);
          }
        }
        return prevPlay.apply(this, arguments);
      });
      Platform.PlayerAPI.play.__aif = true;
      Platform.PlayerAPI.play.__aifOrig = ORIG_PLAY;
    }

    // 「已点赞的歌曲」页面不走 PlaylistAPI，而是 LibraryAPI.getTracks：同样接管
    if (ORIG_LIB_GET_TRACKS && !LIB.getTracks.__aif) {
      LIB.getTracks = traced("接管：读点赞歌曲", async function (opts) {
        hookHit("LibraryAPI.getTracks");
        if (hasView(LIKED)) {
          try {
            const base = { ...(opts || {}) }; delete base.offset; delete base.limit;
            const all = await ORIG_LIB_GET_TRACKS({ ...base, offset: 0, limit: Number.MAX_SAFE_INTEGER });
            let items = Array.isArray(all?.items) ? all.items : [];
            const st = viewFilters.get(LIKED);
            if (st) items = items.filter((it) => st.allowed.has(it.uri));
            const so = viewSorts.get(LIKED);
            if (so) items = sortItems(items, so);
            if (!base.textFilter && !base.filters) viewLast.set(LIKED, items);
            const off = typeof opts?.offset === "number" ? opts.offset : 0;
            const lim = typeof opts?.limit === "number" ? opts.limit : items.length;
            return { ...all, items: items.slice(off, off + lim), totalLength: items.length, unfilteredTotalLength: items.length, offset: off, limit: lim };
          } catch (e) { WARN("点赞歌曲筛选视图出错，显示原列表", e); }
        }
        return ORIG_LIB_GET_TRACKS.apply(this, arguments);
      });
      LIB.getTracks.__aif = true;
      LIB.getTracks.__aifOrig = ORIG_LIB_GET_TRACKS;
    }
  }

  // 其他插件（比如 Sort-Play）后加载时会把这些接管覆盖掉：有筛选生效时定时检查，被盖掉就重新接上
  let retakes = 0, retakeWin = Date.now();
  setInterval(() => {
    if (!viewFilters.size && !viewSorts.size) return;
    if (Date.now() - retakeWin > 60000) { retakes = 0; retakeWin = Date.now(); }
    if (retakes >= 5) return; // 一分钟内被覆盖太多次，说明在和别的插件抢，先不抢了
    if (!PlaylistAPI.getContents.__aif || (ORIG_LIST_CONTENTS && !listApi.getListContents.__aif) || (ORIG_LIB_GET_TRACKS && !LIB.getTracks.__aif) || (PlaylistAPI.getPlaylist && !PlaylistAPI.getPlaylist.__aif) || (Platform.PlayerAPI?.play && !Platform.PlayerAPI.play.__aif)) {
      WARN("播放/歌单接管被其他插件覆盖，重新接管");
      retakes++;
      installHooks();
    }
  }, 1500);

  // 直接播放筛选结果（不依赖 Spotify 的播放按钮，不受其他插件影响）
  async function playFiltered(uri, shuffle = false) {
    const st = viewFilters.get(uri);
    if (!st) { notify("当前没有生效的筛选", true); return; }
    let items = null;
    try { items = await viewItems(uri, undefined); } catch (_) { items = st.cache.get("") || []; }
    if (!items.length) { notify("筛选结果是空的", true); return; }
    const list = items.map((t) => ({ uri: t.uri, uid: t.uid ?? "" }));
    let order = list;
    if (shuffle) {
      order = [...list];
      for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    }
    try {
      const ctxUri = uri === LIKED ? await likedContextUri() : uri;
      // 顺序（包括随机）已经排好，不要 Spotify 再打乱一次
      await playInOrder(ctxUri, order, { featureIdentifier: "playlist", referrerIdentifier: "your_library" }, { skipTo: { index: 0 }, shuffle: false });
      notify(`正在播放筛选结果：${order.length} 首${shuffle ? "（随机）" : ""}`);
    } catch (e) {
      WARN("播放筛选结果失败", e);
      notify("没能直接播放筛选结果（不会往你的队列里塞歌）。可以试试点歌单里的某首歌开始播放。", true);
    }
  }

  const currentUri = () => {
    const p = Platform.History.location?.pathname || "";
    if (/^\/collection\/tracks/.test(p)) return LIKED;
    const m = p.match(/^\/playlist\/([A-Za-z0-9]+)/);
    return m ? `spotify:playlist:${m[1]}` : null;
  };

  function refreshNativeView(uri) {
    if (currentUri() !== uri) return;
    let invalidated = false;
    try {
      const grid = document.querySelector('.main-view-container .main-trackList-indexable, .main-view-container [role="grid"][aria-rowcount]');
      const probe = grid?.querySelector('[role="row"]') || grid;
      if (probe) {
        const fk = Object.keys(probe).find((k) => k.startsWith("__reactFiber$"));
        let f = fk ? probe[fk] : null;
        for (let d = 0; f && d < 50; d++, f = f.return) {
          if (typeof f.memoizedProps?.itemsCache?.invalidateCache === "function") {
            f.memoizedProps.itemsCache.invalidateCache();
            invalidated = true;
            break;
          }
        }
      }
    } catch (_) {}
    if (!invalidated) {
      try { PlaylistAPI.getEvents?.()?.emit?.("update", { uri }); } catch (_) {}
      if (uri === LIKED) likedContextUri().then((u) => { try { PlaylistAPI.getEvents?.()?.emit?.("update", { uri: u }); } catch (_) {} });
      if (uri === LIKED) { try { Platform.LibraryAPI?.getEvents?.()?.emit?.("update", { list: "tracks" }); } catch (_) {} }
    }
  }

  async function applyViewFilter(uri, uriSet, label) {
    installHooks();
    viewFilters.set(uri, { allowed: uriSet, cache: new Map(), lastKey: "", label });
    try { await filteredItems(uri, undefined); } catch (_) {}
    refreshNativeView(uri);
    updateButtonBadge();
  }
  function clearViewFilter(uri) {
    if (!viewFilters.has(uri)) return;
    viewFilters.delete(uri);
    refreshNativeView(uri);
    updateButtonBadge();
  }
  // 歌单增删歌后让缓存失效
  try {
    PlaylistAPI.getEvents?.()?.addListener?.("operation", (evt) => {
      const uri = canon((evt?.data || evt)?.uri);
      const st = uri && viewFilters.get(uri);
      if (st) st.cache.clear();
      if (uri) viewSorts.get(uri)?.cache.clear();
      if (uri && analyses.has(uri)) analyses.get(uri).stale = true;
    });
  } catch (_) {}

  /* ------------------------------------------------------------------ *
   * 筛选引擎
   * ------------------------------------------------------------------ */
  const emptyFilter = () => ({
    genres: [], genresExclude: [], genreMode: "any",
    moods: [], scenes: [], keys: [], instruments: [],
    bpm: [null, null], bpmHalfDouble: false,
    energy: [null, null], dance: [null, null], valence: [null, null], acoustic: [null, null],
    year: [null, null], popularity: [null, null],
    vocal: "any", text: "", artists: [],
    aiPicked: null, aiLabel: "",
  });
  const inRange = (v, [lo, hi]) => {
    if (lo == null && hi == null) return true;
    if (v == null) return false;
    if (lo != null && v < lo) return false;
    if (hi != null && v > hi) return false;
    return true;
  };
  function isActive(f) {
    return !!(f.genres.length || f.genresExclude.length || f.moods.length || f.scenes.length || f.instruments?.length || f.keys.length || f.text || f.artists.length ||
      f.vocal !== "any" || f.aiPicked ||
      ["bpm", "energy", "dance", "valence", "acoustic", "year", "popularity"].some((k) => f[k][0] != null || f[k][1] != null));
  }
  function matches(r, f) {
    if (f.aiPicked && !f.aiPicked.has(r.uri)) return false;
    if (f.genres.length) {
      const g = r.genres;
      const hit = (want) => g.some((x) => x === want || x.includes(want));
      if (f.genreMode === "all" ? !f.genres.every(hit) : !f.genres.some(hit)) return false;
    }
    if (f.genresExclude.length && r.genres.some((x) => f.genresExclude.some((w) => x === w || x.includes(w)))) return false;
    if (f.moods.length && !f.moods.some((m) => r.moods.includes(m))) return false;
    if (f.scenes.length && !f.scenes.some((m) => (r.sceneKeys || []).includes(m))) return false;
    // 选了某个大类下的具体特点，就只按特点筛，不再算整个大类
    if (f.instruments?.length && !f.instruments.some((m) => (r.instrKeys || []).includes(m) && !f.instruments.some((o) => o.startsWith(`${m} · `)))) return false;
    if (f.keys.length && !f.keys.includes(r.camelot)) return false;
    if (f.vocal !== "any" && r.vocal !== f.vocal) return false;
    const t = r.f?.tempo ?? null;
    if (f.bpm[0] != null || f.bpm[1] != null) {
      const ok = inRange(t, f.bpm) || (f.bpmHalfDouble && t != null && (inRange(t * 2, f.bpm) || inRange(t / 2, f.bpm)));
      if (!ok) return false;
    }
    if (!inRange(r.f?.energy ?? null, f.energy)) return false;
    if (!inRange(r.f?.dance ?? null, f.dance)) return false;
    if (!inRange(r.f?.valence ?? null, f.valence)) return false;
    if (!inRange(r.f?.acoustic ?? null, f.acoustic)) return false;
    if (!inRange(r.meta?.year ?? null, f.year)) return false;
    if (!inRange(r.meta?.popularity ?? null, f.popularity)) return false;
    if (f.artists.length) {
      const names = r.artists.map((a) => (a.name || "").toLowerCase());
      if (!f.artists.some((w) => names.some((n) => n.includes(w.toLowerCase())))) return false;
    }
    if (f.text) {
      const hay = `${r.name} ${r.artists.map((a) => a.name).join(" ")} ${r.album?.name || ""}`.toLowerCase();
      if (!hay.includes(f.text.toLowerCase())) return false;
    }
    return true;
  }
  function facetsOf(records) {
    const genres = new Map(), moods = new Map(), keys = new Map(), scenes = new Map(), instr = new Map();
    let tagged = 0;
    let bpmMin = Infinity, bpmMax = -Infinity, yMin = Infinity, yMax = -Infinity, withF = 0, withG = 0;
    for (const r of records) {
      for (const g of r.genres) genres.set(g, (genres.get(g) || 0) + 1);
      for (const m of r.moods) moods.set(m, (moods.get(m) || 0) + 1);
      for (const sc of r.sceneKeys || []) scenes.set(sc, (scenes.get(sc) || 0) + 1);
      for (const x of r.instrKeys || []) instr.set(x, (instr.get(x) || 0) + 1);
      if (r.aiTags) tagged++;
      if (r.camelot) keys.set(r.camelot, (keys.get(r.camelot) || 0) + 1);
      if (r.f?.tempo) { bpmMin = Math.min(bpmMin, r.f.tempo); bpmMax = Math.max(bpmMax, r.f.tempo); withF++; }
      if (r.meta?.year) { yMin = Math.min(yMin, r.meta.year); yMax = Math.max(yMax, r.meta.year); }
      if (r.genres.length) withG++;
    }
    const sort = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]);
    return {
      genres: sort(genres), moods: sort(moods), scenes: sort(scenes), tagged,
      instruments: SOUND_ROLES.flatMap(([role]) => ((l) => [...l.filter(([k]) => !k.endsWith(SOUND_OTHER)), ...l.filter(([k]) => k.endsWith(SOUND_OTHER))])(sort(instr).filter(([k]) => k.startsWith(`${role} · `) && !isSoundDetail(k)))),
      soundDetails: sort(instr).filter(([k]) => isSoundDetail(k)),
      keys: [...keys.entries()].sort((a, b) => parseInt(a[0]) - parseInt(b[0]) || a[0].localeCompare(b[0])),
      bpm: [isFinite(bpmMin) ? bpmMin : null, isFinite(bpmMax) ? bpmMax : null],
      year: [isFinite(yMin) ? yMin : null, isFinite(yMax) ? yMax : null],
      coverage: { features: withF, genres: withG, total: records.length },
    };
  }

  /* ------------------------------------------------------------------ *
   * AI：自然语言 -> 筛选条件；AI 逐首挑选
   * ------------------------------------------------------------------ */
  async function callLLM(system, user, wantJson = true) {
    const key = settings.aiKey.trim();
    if (!key) throw new Error("请先在「设置」里填写 AI 的 API Key");
    const model = (settings.aiModel || DEFAULT_MODELS[settings.aiProvider] || "").trim();
    if (settings.aiProvider === "anthropic") {
      const j = await fetchJson("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": key,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
        body: JSON.stringify({ model, max_tokens: 8000, system, messages: [{ role: "user", content: user }] }),
      }, 120000);
      return (j.content || []).filter((c) => c.type === "text").map((c) => c.text).join("");
    }
    if (settings.aiProvider === "gemini") {
      const j = await fetchJson(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          generationConfig: wantJson ? { responseMimeType: "application/json" } : {},
        }),
      }, 120000);
      return (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
    }
    // OpenAI 兼容（OpenAI / DeepSeek / OpenRouter / 通义 / 本地 Ollama 等）
    const base = (settings.aiBaseUrl || "https://api.openai.com/v1").replace(/\/+$/, "");
    const j = await fetchJson(`${base}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
    }, 120000);
    return j.choices?.[0]?.message?.content || "";
  }
  function parseJsonLoose(text) {
    const s = String(text || "").replace(/```json|```/g, "");
    const a = s.indexOf("{"), b = s.lastIndexOf("}");
    if (a < 0 || b < a) throw new Error("AI 没有返回 JSON");
    return JSON.parse(s.slice(a, b + 1));
  }

  async function nlToFilter(query, facets) {
    const system = [
      "你是音乐歌单筛选助手。把用户的自然语言需求转换成筛选条件 JSON。只能使用给出的可选值。",
      "输出格式（字段都可省略，省略表示不限）：",
      '{"genres":[...],"genresExclude":[...],"genreMode":"any|all","moods":[...],"scenes":[...],"instruments":[...],"bpm":[min,max],"bpmHalfDouble":bool,',
      '"energy":[min,max],"dance":[min,max],"valence":[min,max],"acoustic":[min,max],"year":[min,max],"popularity":[min,max],"vocal":"any|instrumental|vocal","artists":[...],"text":"",',
      '"needPick":bool,"explain":"一句中文说明"}',
      "energy/dance/valence/acoustic/popularity 都是 0-100（acoustic=原声度，高=原声乐器多、电子少）；valence 高=开心，低=忧郁/暗。用 null 表示一端不限，如 [120,null]。",
      "genres 必须从可选风格里选，宁可多选几个近义风格（genreMode 用 any）。",
      "如果需求涉及无法用这些字段表达的东西（例如「像某首歌」「适合下雨天」「歌词关于失恋」），把能表达的部分转成条件，并设 needPick=true。",
    ].join("\n");
    const user = [
      `用户需求：${query}`,
      `可选风格（出现次数）：${facets.genres.slice(0, 200).map(([g, n]) => `${g}(${n})`).join(", ")}`,
      `可选情绪/氛围：${facets.moods.map(([m]) => m).join(", ")}`,
      facets.instruments?.length ? `可选音色/乐器（AI 听歌标签，只有部分歌有；格式是「编曲角色 · 大类」或「编曲角色 · 大类 · 带特点的音色」，要整段照抄；需求提到音色特点时选后一种）：${[...facets.instruments, ...facets.soundDetails.slice(0, 200)].map(([m]) => m).join(", ")}` : "",
      facets.scenes.length ? `可选场景关键词（AI 听歌标签，只有部分歌有）：${facets.scenes.map(([m]) => m).join(", ")}` : "",
      `BPM 范围：${facets.bpm.join("-")}；年份范围：${facets.year.join("-")}`,
      `今天是 ${new Date().toISOString().slice(0, 10)}。`,
    ].join("\n");
    const out = parseJsonLoose(await callLLM(system, user, true));
    const f = emptyFilter();
    const arr = (x) => (Array.isArray(x) ? x.filter((v) => typeof v === "string") : []);
    const rng = (x) => (Array.isArray(x) && x.length === 2 ? [x[0] == null ? null : Number(x[0]), x[1] == null ? null : Number(x[1])] : [null, null]);
    f.genres = arr(out.genres).map((s) => s.toLowerCase());
    f.genresExclude = arr(out.genresExclude).map((s) => s.toLowerCase());
    f.genreMode = out.genreMode === "all" ? "all" : "any";
    f.moods = arr(out.moods);
    f.scenes = arr(out.scenes);
    const instOpts = [...(facets.instruments || []), ...(facets.soundDetails || [])].map(([k]) => k);
    f.instruments = [...new Set(arr(out.instruments).flatMap((x) => (instOpts.includes(x) ? [x] : instOpts.filter((k) => k.endsWith(` · ${x}`)))))];
    f.keys = arr(out.keys);
    for (const k of ["bpm", "energy", "dance", "valence", "acoustic", "year", "popularity"]) f[k] = rng(out[k]);
    f.bpmHalfDouble = !!out.bpmHalfDouble;
    f.vocal = ["instrumental", "vocal"].includes(out.vocal) ? out.vocal : "any";
    f.artists = arr(out.artists);
    f.text = typeof out.text === "string" ? out.text : "";
    return { filter: f, needPick: !!out.needPick, explain: out.explain || "" };
  }

  async function aiPick(query, records, onProgress, isCancelled) {
    const picked = new Set();
    const line = (r, i) => [
      i, `${r.name} — ${r.artists.map((a) => a.name).join(", ")}`, r.genres.slice(0, 4).join("/"), r.moods.join("/"),
      r.f?.tempo ?? "", r.f?.energy ?? "", r.f?.valence ?? "", r.meta?.year ?? "", r.vocal === "instrumental" ? "纯音" : r.vocal === "vocal" ? "人声" : "",
      [(r.scenes || []).join("/"), r.aiTags?.vibe || ""].filter(Boolean).join(" "),
    ].join("|");
    const system = "你是 DJ 和音乐编辑。根据用户需求，从给出的歌曲里挑出符合的。每行格式：序号|歌名 — 艺人|风格|氛围|BPM|能量0-100|情绪值0-100(高=开心)|年份|人声|场景和描述（AI 听歌标签，可能为空）。" +
      '只输出 JSON：{"pick":[序号,...]}。可以结合你对这些歌和艺人的了解。宁缺毋滥。';
    const parts = chunk(records, 150);
    let n = 0;
    for (const part of parts) {
      if (isCancelled()) break;
      onProgress(`AI 正在逐首判断 ${Math.min((n + 1) * 150, records.length)}/${records.length}`);
      const offset = n * 150;
      const user = `需求：${query}\n\n${part.map((r, i) => line(r, offset + i)).join("\n")}`;
      try {
        const out = parseJsonLoose(await callLLM(system, user, true));
        for (const i of out.pick || []) { const r = records[Number(i)]; if (r) picked.add(r.uri); }
      } catch (e) { WARN("AI 挑选一批失败", e); notify("有一批 AI 挑选失败：" + e.message, true); }
      n++;
    }
    return picked;
  }

  /* ------------------------------------------------------------------ *
   * AI 听歌打标签：试听片段 → YouTube → 知识推测，生成情绪 / 场景 / 描述
   * ------------------------------------------------------------------ */
  const AUDIO_MODEL_DEFAULT = "gemini-3.8-flash";
  const geminiAudioKey = () => (settings.geminiKey || (settings.aiProvider === "gemini" ? settings.aiKey : "")).trim();
  const tagProvider = () => ["gemini", "doubao", "openai"].includes(settings.tagProvider) ? settings.tagProvider : (settings.doubaoKey ? "doubao" : "gemini");
  const openaiKeyEff = () => (settings.openaiKey || (settings.aiProvider === "openai" && /api\.openai\.com/.test(settings.aiBaseUrl || "") ? settings.aiKey : "")).trim();
  const tagReady = () => { const p = tagProvider(); return p === "doubao" ? !!settings.doubaoKey.trim() : p === "openai" ? !!openaiKeyEff() : !!geminiAudioKey(); };
  const PROVIDER_NAME = { doubao: "豆包", gemini: "Gemini", openai: "OpenAI" };

  // OpenAI：Responses API 直接听音频（GPT-6.3 Astra）
  const OPENAI_AUDIO_DEFAULT = "gpt-6.3-astra";
  let lastOpenaiUsage = null;
  async function openaiAudio(system, text, b64, { model = "", effort = "" } = {}) {
    const key = openaiKeyEff();
    if (!key) throw new Error("请先在「设置 → OpenAI」里填写 API Key");
    const m = (model || settings.openaiAudioModel || OPENAI_AUDIO_DEFAULT).trim();
    const content = [];
    if (b64) content.push({ type: "input_audio", audio_url: `data:audio/mpeg;base64,${b64}` });
    content.push({ type: "input_text", text });
    let j;
    try {
      j = await fetchJson("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({ model: m, instructions: system, input: [{ role: "user", content }], ...(effort ? { reasoning: { effort } } : {}) }),
      }, 240000);
    } catch (e) {
      const body = String(e.body || "");
      let msg = e.message;
      try { msg = JSON.parse(body)?.error?.message || msg; } catch (_) {}
      const err = new Error({ 401: "OpenAI Key 无效", 404: `找不到模型「${m}」或你的账号没有权限`, 429: "OpenAI 调用太频繁或额度不足" }[e.status] ? `${{ 401: "OpenAI Key 无效", 404: `找不到模型「${m}」或你的账号没有权限`, 429: "OpenAI 调用太频繁或额度不足" }[e.status]}（${msg}）` : `OpenAI 调用失败：${msg}`);
      err.status = e.status;
      throw err;
    }
    lastOpenaiUsage = { input: j.usage?.input_tokens ?? null, output: j.usage?.output_tokens ?? null, reasoning: j.usage?.output_tokens_details?.reasoning_tokens ?? null, model: m };
    return j.output_text || (j.output || []).filter((x) => x.type === "message").flatMap((x) => x.content || []).filter((c) => c.type === "output_text").map((c) => c.text).join("\n");
  }
  // 让 AI 从还没归类的场景里提炼新关键词
  async function organizeSceneKeys(scenes) {
    const system = "你是音乐编辑。给出一组歌曲场景描述，请提炼出能概括它们的场景关键词，每个 2-4 个字，概括时间/天气/地点/活动（如 海边、天台、露营、泡澡、书店）。" +
      '尽量少而通用，同类合并，最多 20 个。只输出 JSON：{"keywords":["..."]}';
    const user = `已有关键词（不要重复）：${allSceneKeys().map(([k]) => k).join("、")}\n\n场景：\n${scenes.slice(0, 300).join("\n")}`;
    let text;
    if (tagProvider() === "doubao") {
      try { text = await doubaoAnalyze(user, null, system, { model: tagDoubaoModel(), noThinking: true }); }
      catch (e) { const err = new Error(friendlyDoubaoError(e)); err.status = e.status; err.code = doubaoCode(e); throw err; }
      return parseJsonLoose(text).keywords || [];
    }
    if (tagProvider() === "openai") return parseJsonLoose(await openaiAudio(system, user, null, { effort: "low" })).keywords || [];
    return (await geminiGenerate([{ text: user }], {}, system)).keywords || [];
  }

  // 当前打标签用的「模型身份」，用来判断一首歌的标签是不是当前模型打的
  function currentTagModelId() {
    const p = tagProvider();
    if (p === "doubao") return `doubao:${tagDoubaoModel()}`;
    if (p === "openai") return `openai:${(settings.openaiAudioModel || OPENAI_AUDIO_DEFAULT).trim()}`;
    return `gemini:${(settings.audioModel || AUDIO_MODEL_DEFAULT).trim()}`;
  }
  // 用选定的 AI 听音频打标签（b64 为空时只按文字推测）
  // 记住最近几首写过的描述和场景，下一首提醒 AI 别写得雷同
  const recentTagText = [];
  function withRecentHint(ctx) {
    if (!recentTagText.length) return ctx;
    return `${ctx}\n\n最近几首的描述（只是为了避免用词重复：这首的 vibe 和场景换些说法；情绪和场景的内容仍然只按这首歌本身来判断，不要为了不同而写反）：\n${recentTagText.map((x) => `- ${x}`).join("\n")}`;
  }
  async function tagWithProvider(ctx, b64, src) {
    const t = await tagWithProviderRaw(withRecentHint(ctx), b64, src);
    t.model = currentTagModelId();
    const line = [t.vibe, ...(t.scenes || []).slice(0, 2)].filter(Boolean).join(" / ");
    if (line) { recentTagText.push(line.slice(0, 120)); if (recentTagText.length > 6) recentTagText.shift(); }
    return t;
  }
  async function tagWithProviderRaw(ctx, b64, src) {
    if (tagProvider() === "doubao") {
      let text;
      try { text = await doubaoAnalyze(ctx, b64, TAG_SYSTEM, { model: tagDoubaoModel(), noThinking: settings.doubaoTagNoThinking, effort: settings.doubaoTagEffort }); }
      catch (e) { const err = new Error(friendlyDoubaoError(e)); err.status = e.status; err.code = doubaoCode(e); throw err; }
      return Object.assign(cleanTags(parseJsonLoose(text), src), { by: "豆包" });
    }
    if (tagProvider() === "openai") {
      const text = await openaiAudio(TAG_SYSTEM, ctx, b64, { effort: settings.openaiTagEffort });
      return Object.assign(cleanTags(parseJsonLoose(text), src), { by: "OpenAI" });
    }
    const parts = b64 ? [{ inline_data: { mime_type: "audio/mpeg", data: b64 } }, { text: ctx }] : [{ text: ctx }];
    return Object.assign(cleanTags(await geminiGenerate(parts), src), { by: "Gemini" });
  }

  async function fetchTrackInfo(trackId) {
    const hex = base62ToHex(trackId);
    if (!hex) return null;
    const b = await spFetchJson(`https://spclient.wg.spotify.com/metadata/4/track/${hex}?market=from_token&alt=json`);
    if (!b) return null;
    const prev = Array.isArray(b.preview) ? b.preview.find((p) => p.file_id) : null;
    return {
      name: b.name || "",
      artists: (b.artist || []).map((a) => a.name).filter(Boolean),
      album: b.album?.name || "",
      durationMs: b.duration || 0,
      year: b.album?.date?.year || null,
      previewUrl: prev ? `https://p.scdn.co/mp3-preview/${prev.file_id}` : null,
    };
  }
  async function previewFromEmbed(trackId) {
    try {
      const res = await fetch(viaCorsProxy(`https://open.spotify.com/embed/track/${trackId}`));
      if (!res.ok) return null;
      const html = await res.text();
      const m = html.match(/"audioPreview"\s*:\s*\{\s*"url"\s*:\s*"([^"]+)"/) || html.match(/https:\/\/p\.scdn\.co\/mp3-preview\/[A-Za-z0-9]+[^"'\\\s]*/);
      return m ? (m[1] || m[0]).replace(/\\u002F/g, "/") : null;
    } catch (_) { return null; }
  }
  async function fetchAudioBytes(url) {
    let res = null;
    try { res = await fetch(url); } catch (_) {}
    if (!res || !res.ok) { try { res = await fetch(viaCorsProxy(url)); } catch (_) { return null; } }
    if (!res || !res.ok) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    return buf.length < 5000 ? null : buf;
  }
  async function fetchAudioBase64(url) {
    const buf = await fetchAudioBytes(url);
    if (!buf) return null;
    let bin = "";
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  const isoDurSec = (iso) => {
    const m = String(iso || "").match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
    return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
  };
  async function youtubeFind(artist, title, durationMs) {
    const key = settings.youtubeKey.trim();
    if (!key) return null;
    try {
      const q = new URLSearchParams({ part: "snippet", type: "video", maxResults: "6", q: `${artist} - ${title}`, key });
      const sr = await fetchJson(`https://www.googleapis.com/youtube/v3/search?${q}`, {}, 12000);
      const ids = (sr.items || []).map((i) => i.id?.videoId).filter(Boolean);
      if (!ids.length) return null;
      const vr = await fetchJson(`https://www.googleapis.com/youtube/v3/videos?${new URLSearchParams({ part: "contentDetails,status", id: ids.join(","), key })}`, {}, 12000);
      const want = durationMs / 1000;
      const cands = (vr.items || [])
        .filter((v) => v.status?.embeddable !== false && v.status?.privacyStatus === "public")
        .map((v) => ({ id: v.id, d: isoDurSec(v.contentDetails?.duration) }))
        .filter((v) => v.d > 60 && v.d < 1200);
      if (!cands.length) return null;
      cands.sort((a, b) => Math.abs(a.d - want) - Math.abs(b.d - want));
      return { url: `https://www.youtube.com/watch?v=${cands[0].id}`, durationSec: cands[0].d };
    } catch (e) { WARN("YouTube 搜索失败", e); return null; }
  }

  // 打标签时附上的 Spotify 数据：forAudio=true 只给 BPM 和调性
  function tagFeatLine(f, forAudio) {
    if (!f?.tempo) return "";
    const key = f.key >= 0 ? `${PITCH[f.key]}${f.mode === 1 ? " 大调" : f.mode === 0 ? " 小调" : ""}` : "";
    const xs = forAudio ? [`BPM ${f.tempo}`, key] : [`BPM ${f.tempo}`, f.energy != null ? `能量 ${f.energy}` : "", f.valence != null ? `情绪值 ${f.valence}（0 最低落，100 最欢快）` : "", f.dance != null ? `舞动性 ${f.dance}` : "", f.acoustic != null ? `原声度 ${f.acoustic}` : "", key];
    return `Spotify 数据：${xs.filter(Boolean).join("，")}`;
  }
  const TAG_SYSTEM = [
    "你是资深 DJ 和音乐编辑，擅长用中文描述一首歌给人的感觉。",
    "根据提供的音频（或视频里的音乐）和歌曲信息，输出 JSON：",
    '{"moods":["3-6 个中文情绪/氛围词，2-4 个字，要能把这首和风格相近的歌区分开，如 忧郁、温暖、躁动、梦幻、性感、紧张、治愈、空灵、怀旧、亢奋"],',
    '"scenes":["3-5 个中文场景，每个 8-12 个字，中等长度，写清在哪、在做什么，如 夏日海边公路开车兜风、周末夜间俱乐部舞池、海边日落时分赤脚散步、商场快闪店闲逛试衣服、健身房跑步机冲刺。不要短成两三个词，也不要写成一长句。时间不要默认写夜里，只有歌真的像夜里才写，一首歌最多一个夜间场景"],',
    '"sceneKeys":["2-4 个场景关键词，每个 2-4 个字，概括时间/天气/地点/活动，如 海边、雨天、午后、开车、健身房、咖啡馆、天台、露营"],',
    '"vibe":"一句中文，不超过 40 字，说清这首歌整体给人什么感觉、适合什么状态，像跟朋友推荐时会说的话，如「轻快不吵的 house，适合边收拾屋子边跟着晃」。可以顺带提一个最抓耳的声音，但不要写成音色说明。用平实的词，不要文艺腔和比喻套话",',
    '"genres":["1-3 个英文细分风格，如 melodic techno, afro house, lo-fi hip hop"],',
    '"instruments":{"Drums":["Punchy Kick（短促有力的底鼓）"],"Bass":["Deep Sub Bass（深沉超低音）"],"Vocal":["Airy Female Vocal（空灵女声）"],"Melody":["Crisp Electronic Pluck（清脆电子拨弦）"]},"vocal":"无人声 | 人声切片 | 男声 | 女声 | 合唱 | 说唱","energy":0-100}',
    "情绪以你从音频里听到的为准：旋律、和声的明暗、人声的语气、律动的松紧。先根据听感定下整体基调（欢快 / 放松 / 伤感 / 紧张 / 激昂……），moods、scenes、vibe 都和它一致。没有音频时才靠给出的数据和歌名推测。",
    "instruments 按编曲角色分四组：Drums = 负责节奏和律动的鼓与打击乐；Bass = 负责低频和根基的声部；Vocal = 演唱、和声、人声切片；Melody = 负责旋律、和声、氛围和空间的声部，音效也放这里。",
    "先听清每个音色在这首歌里起什么作用，再决定放哪组，不要只看乐器名：同样是合成器，弹低音线放 Bass，弹主旋律或铺底放 Melody；808 当低音线放 Bass，当鼓点放 Drums。每组写 0-5 个听得到的主要音色，没有就给空数组，不要为了凑数去猜。",
    `音色名一律写成「English（中文）」，英文和中文都要带上听到的特点（明暗、软硬、干湿、质感、电子或原声等 1-2 个），中文不超过 10 个字，如「Crisp Electronic Pluck（清脆电子拨弦）」。英文名里要包含下面的一个大类名，都不合适再自己写：${SOUND_ROLES.map(([role, , , defs]) => `${role}：${defs.map(([en]) => en).join(", ")}`).join("；")}。`,
    "以情绪和场景为主，词要有区分度，避免「好听」「流行」这类空泛词。",
    "不要用「霓虹」「光影」「流淌」「斑驳」「氤氲」「心事」「破碎感」这类用滥的套话，也不要每首电子乐都写成城市夜景；画面要从这首歌自己的声音里来（节奏快慢、音色冷暖、人声、空间感），不同的歌要写出不同的画面。只输出 JSON。",
  ].join("\n");

  async function geminiGenerate(parts, extraConfig = {}, system = TAG_SYSTEM, modelOverride = "", noFallback = false) {
    const key = geminiAudioKey();
    if (!key) throw new Error("听歌打标签需要 Gemini Key，请在「设置」里填写");
    const first = (modelOverride || settings.audioModel || AUDIO_MODEL_DEFAULT).trim();
    const models = noFallback ? [first] : [...new Set([first, ...GEMINI_FALLBACKS])];
    const rawText = !!extraConfig.__raw;
    extraConfig = { ...extraConfig }; delete extraConfig.__raw;
    const body = JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts }],
      generationConfig: { ...(rawText ? {} : { responseMimeType: "application/json" }), ...extraConfig },
    });
    let lastErr = null;
    for (const model of models) {
      // 503（太忙）/ 429（太频繁）/ 500 先重试几次，再换备用模型；404（模型不存在）直接换
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const j = await fetchJson(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, {
            method: "POST", headers: { "content-type": "application/json" }, body,
          }, 180000);
          if (model !== first) WARN(`Gemini ${first} 不可用，这次用了备用模型 ${model}`);
          lastGeminiUsage = { input: j.usageMetadata?.promptTokenCount ?? null, output: (j.usageMetadata?.candidatesTokenCount || 0) + (j.usageMetadata?.thoughtsTokenCount || 0), reasoning: j.usageMetadata?.thoughtsTokenCount ?? null, model };
          const txt = (j.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join("");
          return rawText ? txt : parseJsonLoose(txt);
        } catch (e) {
          lastErr = e;
          if (e.status === 404 || e.status === 400 && /model/i.test(e.body || "")) break;
          if (![429, 500, 503].includes(e.status)) throw friendlyGeminiError(e);
          await sleep([2000, 6000, 12000][attempt]);
        }
      }
    }
    throw friendlyGeminiError(lastErr);
  }
  const GEMINI_FALLBACKS = ["gemini-3.6-flash", "gemini-3.5-flash"];
  let lastGeminiUsage = null;
  function friendlyGeminiError(e) {
    if (!e) return new Error("Gemini 调用失败");
    const msg = {
      503: "Gemini 服务器太忙（503），重试和备用模型也都没成功，过几分钟再试",
      429: "Gemini 调用太频繁或免费额度用完了（429），过一会儿再试",
      500: "Gemini 服务器出错（500），过一会儿再试",
      404: "找不到这个 Gemini 模型（404），请检查「设置」里的模型名",
      403: "Gemini Key 没有权限（403），请检查 Key 是否正确、是否开通了 Gemini API",
      400: "Gemini 请求被拒绝（400）" + (/API key not valid/i.test(e.body || "") ? "：Key 无效" : ""),
    }[e.status];
    let detail = "";
    try { detail = JSON.parse(e.body || "")?.error?.message || ""; } catch (_) {}
    const err = new Error((msg || e.message) + (detail ? `｜Google 返回：${detail.slice(0, 220)}` : ""));
    err.status = e.status;
    return err;
  }

  function cleanTags(o, src) {
    const arr = (x, n) => (Array.isArray(x) ? x.filter((v) => typeof v === "string" && v.trim()).map((v) => v.trim()).slice(0, n) : []);
    return {
      moods: arr(o.moods, 6), scenes: arr(o.scenes, 6), genres: arr(o.genres, 3).map((g) => g.toLowerCase()),
      sceneKeys: arr(o.sceneKeys, 4).filter((k) => k.length <= 6),
      // 新格式按角色分组；模型没按格式返回数组时，照旧标签处理（按名称推角色）
      instruments: o.instruments && typeof o.instruments === "object" && !Array.isArray(o.instruments)
        ? Object.fromEntries(SOUND_ROLES.map(([role]) => [role, arr(o.instruments[role], 5)])) : arr(o.instruments, 6),
      vibe: typeof o.vibe === "string" ? o.vibe.slice(0, 80) : "",
      vocal: typeof o.vocal === "string" ? o.vocal : "", energy: Number.isFinite(+o.energy) ? Math.round(+o.energy) : null,
      src, ts: Date.now(),
    };
  }
  const TAG_SRC_LABEL = { preview: "听了 30 秒试听", youtube: "听了 YouTube 音频", guess: "按歌名和数据推测（没听到音频）" };

  // 给一首歌打标签。返回 tags；会写缓存并更新已分析的歌单
  const tagInflight = new Map();
  // 比较歌名时去掉括号、版本后缀和标点
  const cleanT = (t) => String(t || "").toLowerCase().replace(/\(.*?\)|\[.*?\]|- .*$|feat\..*$/g, "").replace(/[^\p{L}\p{N}]+/gu, "");
  async function tagTrack(uri, { force = false, onStep = () => {} } = {}) {
    if (!isTaggable(uri)) throw new Error("这不是歌曲，没法分析");
    const key = tagKeyOf(uri);
    if (!force) {
      const c = (await dbGetMany("tags", [key])).get(key);
      if (c) return c;
    }
    if (tagInflight.has(uri)) return tagInflight.get(uri);
    const p = (async () => {
      // 本地歌：Spotify 没有它的试听，先按歌名+艺人去 Spotify 曲库找同一首歌，借用那首的试听片段和数据
      let id = isTrackUri(uri) ? idOf(uri) : null, localInfo = null, matched = null;
      if (isLocalUri(uri)) {
        const it = Spicetify.Player?.data?.item?.uri === uri ? Spicetify.Player.data.item : null;
        const lp = parseLocalUri(uri);
        const arts = (it?.artists || []).map((a) => a.name).filter(Boolean);
        localInfo = {
          name: it?.name || it?.metadata?.title || lp.title,
          artists: arts.length ? arts : [it?.metadata?.artist_name || lp.artist].filter(Boolean),
          album: it?.album?.name || it?.metadata?.album_title || lp.album,
          durationMs: lp.durationMs,
        };
        onStep("本地歌曲：去 Spotify 曲库找同一首歌…");
        try {
          const hit = localInfo.name ? await searchTrack(localInfo.artists[0] || "", localInfo.name) : null;
          const a = cleanT(hit?.name), b = cleanT(localInfo.name);
          if (hit?.uri && isTrackUri(hit.uri) && a && b && (a.includes(b) || b.includes(a))) { matched = hit; id = idOf(hit.uri); }
        } catch (_) {}
      }
      const info = { ...(localInfo || {}), ...((id && (await fetchTrackInfo(id))) || {}) };
      if (localInfo) info.name = localInfo.name;
      const rec = findRecord(uri);
      const f = rec?.f || (id ? await fetchSpotifyFeatures(id) : null);
      const ctx = [
        `歌曲：${info.name || rec?.name || ""} — ${(info.artists || rec?.artists?.map((a) => a.name) || []).join(", ")}${localInfo ? "（用户电脑里的本地音乐文件）" : ""}`,
        info.album ? `专辑：${info.album}${info.year ? `（${info.year}）` : ""}` : "",
        rec?.genres?.length ? `已知风格标签：${rec.genres.slice(0, 6).join(", ")}` : "",
      ].filter(Boolean).join("\n");
      // 有音频时只给 BPM 和调性；能量、情绪值等 Spotify 估算值只在没有音频、只能推测时才给，免得模型照着数字写情绪
      const ctxAudio = tagFeatLine(f, true) ? `${ctx}\n${tagFeatLine(f, true)}` : ctx;
      const ctxGuess = tagFeatLine(f, false) ? `${ctx}\n${tagFeatLine(f, false)}` : ctx;
      let tags = null;

      onStep("找 30 秒试听片段…");
      const purl = info.previewUrl || (id ? await previewFromEmbed(id) : null);
      const b64 = purl ? await fetchAudioBase64(purl) : null;
      if (b64) {
        onStep(`${PROVIDER_NAME[tagProvider()]} 正在听试听片段…`);
        tags = await tagWithProvider(ctxAudio, b64, "preview");
      }
      // YouTube 只有 Gemini 能直接读，所以这一步总是用 Gemini（需要填了 Gemini Key）
      if (!tags && settings.youtubeKey && geminiAudioKey()) {
        onStep("没有试听片段，去 YouTube 找…");
        const yt = await youtubeFind(info.artists?.[0] || rec?.artists?.[0]?.name || "", info.name || rec?.name || "", info.durationMs || rec?.durationMs || 0);
        if (yt) {
          onStep("AI 正在听 YouTube 上的这首歌…");
          const start = Math.min(30, Math.floor(yt.durationSec / 4));
          tags = cleanTags(await geminiGenerate([
            { file_data: { file_uri: yt.url }, video_metadata: { start_offset: `${start}s`, end_offset: `${Math.min(yt.durationSec, start + 90)}s` } },
            { text: ctxAudio + "\n（这是 YouTube 上的视频，只根据其中的音乐判断，忽略画面）" },
          ], { mediaResolution: "MEDIA_RESOLUTION_LOW" }), "youtube");
          tags.youtube = yt.url;
          tags.by = "Gemini";
        }
      }
      if (!tags && settings.tagKnowledgeFallback) {
        onStep("拿不到音频，按歌曲信息推测…");
        tags = await tagWithProvider(ctxGuess + "\n（没有音频，请根据你对这首歌/艺人的了解和以上数据推测）", null, "guess");
      }
      if (!tags) throw new Error(localInfo ? "本地歌曲在 Spotify 曲库里没找到同一首，也没有其他音频来源（可以在设置里填 YouTube Key，或打开「推测」）" : "没拿到这首歌的音频（可以在设置里填 YouTube Key，或打开「推测」）");
      if (matched) tags.matched = { uri: matched.uri, name: matched.name, artists: (matched.artists || []).map((a) => a.name).join(", ") };
      await dbSetMany("tags", [[key, tags]]);
      const added = learnSceneKeys(tags.sceneKeys);
      if (added.length) LOG("学到新场景关键词：", added.join("、"));
      applyTagsToAnalyses(uri, tags);
      return tags;
    })();
    tagInflight.set(uri, p);
    try { return await p; } finally { tagInflight.delete(uri); }
  }
  function findRecord(uri) {
    for (const a of analyses.values()) {
      const r = a.records.find((x) => x.uri === uri);
      if (r) return r;
    }
    return null;
  }
  function applyTagsToAnalyses(uri, tags) {
    for (const a of analyses.values()) {
      let hit = false;
      for (const r of a.records) if (r.uri === uri) { r.aiTags = tags; finalizeRecord(r); hit = true; }
      if (hit) a.facets = facetsOf(a.records);
    }
  }

  /* ------------------------------------------------------------------ *
   * 豆包：分析正在听的歌用到的音色乐器（代码里沿用 prod 命名）
   * ------------------------------------------------------------------ */
  const DOUBAO_MODEL_DEFAULT = "doubao-seed-2-1-lite-260915";
  const PROD_VER = 2; // 分析格式版本：2 = 按类别列音色乐器；旧格式的缓存不再显示
  const PROD_SYSTEM = [
    "你是一位资深音乐制作人和音色设计师，擅长听出一首歌里每个声部用了什么乐器、什么音色。",
    "请仔细听这首歌（通常是 30 秒左右的片段），逐类列出用到的音色和乐器。只分析音色乐器，不要写曲风总结、和弦进行、编曲结构、混音评价或制作建议。",
    "用中文、Markdown 输出，严格按下面的顺序，每类一个三级标题：",
    "### 鼓（底鼓、军鼓/拍手、镲片、打击乐分开写；说明是原声鼓、鼓机还是采样，以及音色，如短而硬、松软、带失真）",
    "### 人声（男声/女声/童声、主唱/和声/人声切片，音色质感，明显的处理，如 Auto-Tune、声码器、叠唱、变调）",
    "### Lead（主旋律、hook、riff 用的乐器或合成器）",
    "### Chord（弹和弦的乐器，如钢琴、电钢琴、吉他、合成器 stab）",
    "### Pad（铺底的长音，如合成器 pad、弦乐铺底、人声 pad）",
    "### FX（riser、impact、扫频、噪声、环境声、倒放等）",
    "### Bass（合成贝斯、808、电贝斯、原声贝斯等）",
    "### 其他（放不进上面几类的，如琶音、拨奏 pluck、弦乐、管乐；没有就省略这一类）",
    "标题里括号中的文字是给你的说明，输出时只写标题名，例如「### 鼓」。",
    "每种音色写一条列表，不要嵌套列表，格式：- **具体乐器/音色名（英文常用名）**：一两句说清是什么样的声音，以及它在歌里做什么。",
    "乐器要说到具体的种类，不能只写「电钢琴」「吉他」「合成器」。例如电钢琴要分清是温暖圆润的 Rhodes 类、带颗粒感的 Wurlitzer 类，还是清亮的 DX7 类 FM 电钢；木吉他要分清钢弦还是尼龙弦，指弹还是扫弦，声音明亮还是温暖；合成器要说明波形或类型（如锯齿波 supersaw、方波、FM、模拟感），以及滤波、失真、混响等听得出的特征。",
    "同一个声音只放进最合适的一类，不要重复写。某一类没听到，就在标题下写「这段没听到」，不要为了凑满而编。",
    "以实际听到的声音为准，不要按曲风或歌曲数据去猜该有什么乐器。听不准的在那一条末尾标「（不确定）」，并写出最可能的一两种。只能描述类型，不要断言用了哪个插件、预设或采样包。",
  ].join("\n");

  function doubaoUrl(path) {
    const base = (settings.doubaoBaseUrl || "https://ark.cn-beijing.volces.com/api/v3").replace(/\/+$/, "");
    const url = `${base}${path}`;
    return settings.doubaoViaProxy ? viaCorsProxy(url) : url;
  }
  const DOUBAO_LITE = "doubao-seed-2-1-lite-260915";
  const DOUBAO_T22 = "doubao-seed-2-2-turbo-261215";
  const tagDoubaoModel = () => (settings.doubaoTagModel || settings.doubaoModel || DOUBAO_LITE).trim();
  const prodDoubaoModel = () => (settings.doubaoProdModel || DOUBAO_T22).trim();
  const PROD_NAMES = { doubao: "豆包", openai: "OpenAI", gemini: "Gemini" };
  const prodProvider = () => (PROD_NAMES[settings.prodProvider] ? settings.prodProvider : "doubao");
  const prodOpenaiModel = () => (settings.openaiProdModel || settings.openaiAudioModel || OPENAI_AUDIO_DEFAULT).trim();
  const prodGeminiModel = () => (settings.geminiProdModel || settings.audioModel || AUDIO_MODEL_DEFAULT).trim();
  function prodModelLabel() {
    const p = prodProvider();
    if (p === "openai") return `${prodOpenaiModel()}${settings.openaiProdEffort ? ` · 思考${{ low: "低", medium: "中", high: "高" }[settings.openaiProdEffort] || settings.openaiProdEffort}` : " · 中等思考（默认）"}`;
    if (p === "gemini") return prodGeminiModel();
    return prodDoubaoModel();
  }
  function prodReady() {
    const p = prodProvider();
    if (p === "openai") return !!openaiKeyEff();
    if (p === "gemini") return !!geminiAudioKey();
    return !!settings.doubaoKey;
  }
  function friendlyProdError(e) { return prodProvider() === "doubao" ? friendlyDoubaoError(e) : (e?.message || String(e)); }
  let lastDoubaoUsage = null;
  const paramOk = { thinking: true, effort: true }; // 接口不认识某个参数时就不再发送
  // opts: { model, noThinking, effort }
  async function doubaoAnalyze(ctxText, audioB64, system = PROD_SYSTEM, opts = {}) {
    const o = {
      model: (opts.model || prodDoubaoModel()).trim(),
      noThink: !!opts.noThinking && paramOk.thinking,
      effort: !opts.noThinking && opts.effort && paramOk.effort ? opts.effort : "",
    };
    for (let attempt = 0; attempt < 3; attempt++) {
      try { return await doubaoAnalyzeRaw(ctxText, audioB64, system, o); }
      catch (e) {
        e.model = o.model;
        const body = String(e.body || "");
        if (e.status === 400 && o.noThink && /thinking/i.test(body)) { paramOk.thinking = false; o.noThink = false; WARN("豆包不支持关闭思考参数，改用默认"); continue; }
        if (e.status === 400 && o.effort && /reasoning|effort/i.test(body)) { paramOk.effort = false; o.effort = ""; WARN("豆包不支持思考强度参数，改用默认"); continue; }
        throw e;
      }
    }
  }
  async function doubaoAnalyzeRaw(ctxText, audioB64, system, o) {
    const key = settings.doubaoKey.trim();
    if (!key) throw new Error("请先在「设置」里填写豆包（火山方舟）API Key");
    const model = o.model;
    const headers = { "content-type": "application/json", Authorization: `Bearer ${key}` };
    const dataUrl = audioB64 ? `data:audio/mpeg;base64,${audioB64}` : null;
    const thinkResp = o.noThink ? { thinking: { type: "disabled" } } : o.effort ? { reasoning: { effort: o.effort } } : {};
    const thinkChat = o.noThink ? { thinking: { type: "disabled" } } : o.effort ? { reasoning_effort: o.effort } : {};
    const call = async (fn) => {
      try { return await fn(); }
      catch (e) {
        if (e instanceof TypeError || e.name === "TypeError") {
          const err = new Error(settings.doubaoViaProxy ? "连不上豆包接口" : "浏览器直连豆包被拦截（跨域限制）。可以在「设置」里打开「经代理转发」再试");
          err.cors = true;
          throw err;
        }
        throw e;
      }
    };
    // 先用 Responses API（官方文档里 Base64 音频的写法）
    try {
      const content = [];
      if (dataUrl) content.push({ type: "input_audio", audio_url: dataUrl });
      content.push({ type: "input_text", text: ctxText });
      const j = await call(() => fetchJson(doubaoUrl("/responses"), {
        method: "POST", headers,
        body: JSON.stringify({ model, instructions: system, input: [{ role: "user", content }], ...thinkResp }),
      }, 240000));
      const text = j.output_text || (j.output || []).filter((x) => x.type === "message" || !x.type).flatMap((x) => x.content || []).filter((c) => c.type === "output_text" || c.type === "text").map((c) => c.text).join("\n");
      if (text) {
        lastDoubaoUsage = { input: j.usage?.input_tokens ?? null, output: j.usage?.output_tokens ?? null, reasoning: j.usage?.output_tokens_details?.reasoning_tokens ?? null };
        return text;
      }
    } catch (e) {
      if (e.cors || e.status === 401 || e.status === 403 || e.status === 404 || e.status === 429 || e.status === 400) throw e;
      WARN("豆包 Responses API 失败，改用 Chat API", e);
    }
    // 再用 Chat Completions
    const content = [];
    if (dataUrl) content.push({ type: "input_audio", input_audio: { url: dataUrl, format: "mp3" } });
    content.push({ type: "text", text: ctxText });
    const j = await call(() => fetchJson(doubaoUrl("/chat/completions"), {
      method: "POST", headers,
      body: JSON.stringify({ model, messages: [{ role: "system", content: system }, { role: "user", content }], ...thinkChat }),
    }, 240000));
    lastDoubaoUsage = { input: j.usage?.prompt_tokens ?? null, output: j.usage?.completion_tokens ?? null, reasoning: j.usage?.completion_tokens_details?.reasoning_tokens ?? null };
    return j.choices?.[0]?.message?.content || "";
  }

  // 从豆包返回里取错误代码
  function doubaoCode(e) {
    const body = String(e?.body || "");
    try { const j = JSON.parse(body); return j?.error?.code || j?.code || j?.ResponseMetadata?.Error?.Code || ""; } catch (_) {}
    const m = body.match(/"code"\s*:\s*"([^"]+)"/);
    return m ? m[1] : "";
  }
  // 额度类问题：等待没用，需要用户处理
  const isDoubaoQuotaStop = (code) => /SetLimitExceeded|QuotaExceeded|AccountOverdue|Arrearage|InsufficientBalance|SafeExperience/i.test(code || "");
  function friendlyDoubaoError(e) {
    const body = String(e.body || "");
    const code = doubaoCode(e);
    if (/SetLimitExceeded|SafeExperience/i.test(code + body)) return `免费额度用完了，火山方舟的「安心体验」已经自动暂停调用（${code || "SetLimitExceeded"}）。去控制台 →「开通管理」找到这个模型，把「安心体验」关掉才能继续（之后开始扣余额）。`;
    if (/QuotaExceeded/i.test(code)) return `这个模型的调用额度用完了（${code}），请到火山方舟控制台查看额度或调整限额。`;
    const model = e.model || tagDoubaoModel();
    if (/ModelNotOpen/i.test(body)) return `你的火山方舟账号还没开通模型「${model}」。去火山方舟控制台 →「开通管理」里开通它（或开通别的支持音频理解的豆包模型，再把模型 ID 填到「设置 → 豆包」）。`;
    if (/InvalidEndpointOrModel|ModelNotFound|NotFound/i.test(body)) return `找不到模型「${model}」，请检查「设置 → 豆包」里的模型 ID 或接入点 ID。`;
    if (e.status === 401 || /AuthenticationError|InvalidApiKey/i.test(body)) return "豆包 API Key 无效，请检查「设置 → 豆包」。";
    if (/AccountOverdue|Arrearage|InsufficientBalance/i.test(code + body)) return "火山方舟账号欠费或余额不足，请先充值。";
    if (e.status === 429) return `豆包调用太频繁（${code || "429"}），会自动等待后再试。`;
    if (e.cors) return e.message;
    return "豆包分析失败：" + e.message + (body ? `（${body.slice(0, 200)}）` : "");
  }
  const prodInflight = new Map();
  async function produceAnalysis(uri, { force = false, onStep = () => {} } = {}) {
    const id = idOf(uri);
    const key = `prod:${id}`;
    if (!force) {
      const c = (await dbGetMany("tags", [key])).get(key);
      if (c?.v === PROD_VER) return c;
    }
    if (prodInflight.has(uri)) return prodInflight.get(uri);
    const p = (async () => {
      onStep("读取歌曲信息…");
      const info = (await fetchTrackInfo(id)) || {};
      const rec = findRecord(uri);
      const f = rec?.f || (await fetchSpotifyFeatures(id));
      const tags = rec?.aiTags || (await dbGetMany("tags", [id])).get(id);
      const ctx = [
        `歌曲：${info.name || rec?.name || ""} — ${(info.artists || []).join(", ") || rec?.artists?.map((a) => a.name).join(", ") || ""}`,
        info.album ? `专辑：${info.album}${info.year ? `（${info.year}）` : ""}` : "",
        f?.tempo ? `Spotify 音频数据：BPM ${f.tempo}，调性 ${f.key >= 0 ? PITCH[f.key] + (f.mode === 1 ? " 大调" : " 小调") : "未知"}${camelotOf(f) ? `（Camelot ${camelotOf(f)}）` : ""}，能量 ${f.energy}，舞动性 ${f.dance}，情绪值 ${f.valence}，原声度 ${f.acoustic}，纯音乐度 ${f.instr}` : "",
        rec?.genres?.length ? `风格标签：${rec.genres.slice(0, 6).join(", ")}` : "",
        tags?.vibe ? `听感标签：${tags.vibe}；${[...(tags.moods || []), ...(tags.scenes || [])].join("、")}` : "",
      ].filter(Boolean).join("\n");
      onStep("找 30 秒试听片段…");
      const purl = info.previewUrl || (await previewFromEmbed(id));
      const b64 = purl ? await fetchAudioBase64(purl) : null;
      const prov = prodProvider(), name = PROD_NAMES[prov];
      onStep(b64 ? `${name}正在听歌并分析…` : `没有试听片段，${name}按歌曲数据分析…`);
      const userText = b64 ? ctx : ctx + "\n（这次没有音频，请根据你对这首歌/艺人的了解和以上数据分析，并说明是推测）";
      let text;
      if (prov === "openai") text = await openaiAudio(PROD_SYSTEM, userText, b64, { model: prodOpenaiModel(), effort: settings.openaiProdEffort });
      else if (prov === "gemini") {
        const parts = [{ text: userText }];
        if (b64) parts.unshift({ inline_data: { mime_type: "audio/mpeg", data: b64 } });
        text = await geminiGenerate(parts, { __raw: true }, PROD_SYSTEM, prodGeminiModel(), true);
      } else text = await doubaoAnalyze(userText, b64, PROD_SYSTEM, { model: prodDoubaoModel(), effort: settings.doubaoProdEffort });
      if (!text) throw new Error(`${name}没有返回内容`);
      const out = { v: PROD_VER, text, heard: !!b64, model: prodModelLabel(), ts: Date.now() };
      await dbSetMany("tags", [[key, out]]);
      return out;
    })();
    prodInflight.set(uri, p);
    try { return await p; } finally { prodInflight.delete(uri); }
  }
  // 「拆开听」网页（仓库 susanli92/music-stems，# 后面的格式要和那边的 decodeSong 一致）：只带歌名和分析文字过去，不带音频，也不带任何 Key
  const STEMS_URL = "https://susanli92.github.io/music-stems/";
  function stemsLink(name, artist, analysis, uri) {
    const bytes = new TextEncoder().encode(JSON.stringify({ t: name || "", a: artist || "", u: uri || "", p: String(analysis || "").slice(0, 12000) }));
    let bin = "";
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return `${STEMS_URL}#s=${btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
  }
  // 极简 Markdown 渲染（标题、粗体、列表、行内代码）
  function mdToHtml(md) {
    const lines = esc(md).split(/\r?\n/);
    let html = "", inList = false;
    for (const raw of lines) {
      const line = raw.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/`([^`]+)`/g, "<code>$1</code>");
      const li = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/);
      if (li) { if (!inList) { html += "<ul>"; inList = true; } html += `<li>${li[1]}</li>`; continue; }
      if (inList) { html += "</ul>"; inList = false; }
      const h = line.match(/^#{1,6}\s+(.*)$/);
      if (h) html += `<h4>${h[1]}</h4>`;
      else if (line.trim()) html += `<p>${line}</p>`;
    }
    if (inList) html += "</ul>";
    return html;
  }

  /* ------------------------------------------------------------------ *
   * 推荐：根据歌单 / 筛选结果 / 正在播放 找没听过的新歌
   * ------------------------------------------------------------------ */
  async function spotifyRadio(seedUri) {
    const j = await spFetchJson(`https://spclient.wg.spotify.com/inspiredby-mix/v2/seed_to_playlist/${seedUri}?response-format=json`);
    const radio = j?.mediaItems?.[0]?.uri;
    if (!radio) return [];
    const c = await prevGetContents(radio);
    return (c?.items || []).filter((t) => isTrackUri(t.uri));
  }
  async function searchTrack(artist, title) {
    const term = `${title} ${artist}`;
    try {
      const def = Spicetify.GraphQL?.Definitions?.searchTracks || Spicetify.GraphQL?.Definitions?.searchDesktop;
      if (def) {
        const res = await Spicetify.GraphQL.Request(def, { searchTerm: term, offset: 0, limit: 3, numberOfTopResults: 3, includeAudiobooks: false });
        const items = res?.data?.searchV2?.tracksV2?.items || [];
        const it = items[0]?.item?.data;
        if (it?.uri) {
          return {
            uri: it.uri, name: it.name,
            artists: (it.artists?.items || []).map((a) => ({ name: a.profile?.name, uri: a.uri })),
            album: it.albumOfTrack ? { name: it.albumOfTrack.name, uri: it.albumOfTrack.uri, images: (it.albumOfTrack.coverArt?.sources || []).map((s) => ({ url: s.url })) } : null,
            duration: { milliseconds: it.duration?.totalMilliseconds || 0 },
          };
        }
      }
    } catch (_) {}
    return null;
  }
  async function lastfmSimilar(artist, track, limit) {
    const j = await lastfm({ method: "track.getsimilar", artist, track, limit: String(limit) });
    return (j?.similartracks?.track || []).map((t) => ({ artist: t.artist?.name, title: t.name })).filter((x) => x.artist && x.title);
  }

  // 本地歌曲没有电台：按歌名+艺人在 Spotify 曲库里找同一首来当种子
  async function radioSeed(rec) {
    if (isTrackUri(rec.uri)) return rec;
    if (!String(rec.uri).startsWith("spotify:local:")) return null;
    const hit = await searchTrack(rec.artists[0]?.name || "", rec.name);
    const a = cleanT(hit?.name), b = cleanT(rec.name);
    return hit?.uri && isTrackUri(hit.uri) && a && b && (a.includes(b) || b.includes(a)) ? rawToRecord(hit) : null;
  }

  // 选歌：候选来自种子歌的电台和 Last.fm，再按「像不像种子、大家认不认可、合不合你口味」打分。
  // years: [从, 到]，null = 不限。限定年份时一首歌的电台里往往只有几首符合，
  // 不够 REC_TARGET 首就再读电台里最像种子的那几首歌的电台，最多 REC_MAX_HOPS 首。
  // 只往外走一层：再远就和原来那首歌没关系了（v0.9.34 及以前会一直走下去，而且只看年份，越找越偏）。
  const REC_TARGET = 20, REC_MAX_HOPS = 12, REC_CAP = 50;
  const REC_MIN_SIM = [0.3, 0.55]; // 第 0 层（种子自己的电台）只去掉明显不像的，第 1 层要求更严
  let recDiag = null;
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const wavg = (parts) => {
    const l = parts.filter(([v]) => v != null), w = l.reduce((t, x) => t + x[1], 0);
    return w ? l.reduce((t, [v, k]) => t + v * k, 0) / w : null;
  };
  // 声音接近程度 0-1：BPM（半速 / 倍速算一样）、能量、情绪值、舞动、原声度。缺数据返回 null
  function soundSim(a, b) {
    if (!a || !b) return null;
    const near = (k, range) => (a[k] == null || b[k] == null ? null : clamp01(1 - Math.abs(a[k] - b[k]) / range));
    const bpm = a.tempo && b.tempo ? clamp01(1 - Math.min(...[0.5, 1, 2].map((m) => Math.abs((b.tempo * m) / a.tempo - 1))) / 0.2) : null;
    return wavg([[bpm, 0.3], [near("energy", 50), 0.25], [near("valence", 60), 0.2], [near("dance", 50), 0.15], [near("acoustic", 60), 0.1]]);
  }
  // 风格接近程度 0-1：种子排在前面的风格更重要；同名算 1，只共用一个词（tech house / house）算一半
  function genreSim(a, b) {
    if (!a?.length || !b?.length) return null;
    const words = new Set(b.flatMap((g) => g.split(/[\s-]+/)));
    return wavg(a.slice(0, 6).map((g, i) => [b.includes(g) ? 1 : g.split(/[\s-]+/).some((w) => w.length > 2 && words.has(w)) ? 0.5 : 0, 1 / Math.sqrt(i + 1)]));
  }
  // 同一首歌的不同发行（单曲 / 专辑 / Extended）算一首，别人的 remix 另算
  const songKey = (r) => {
    const mix = String(r.name || "").match(/([^()[\]-]*)\bremix/i);
    return `${cleanT(r.name)}|${String(r.artists?.[0]?.name || "").toLowerCase()}|${mix ? mix[1].trim().toLowerCase() : ""}`;
  };
  // 是不是改编版：remix、别人的 mix / edit、翻唱、现场、不插电、加速 / 降速、伴奏等。
  // 除了一看就是改编的词，只看括号里和「 - 」后面的说明，免得误伤歌名本身（Live Forever、Cover Me）。
  // 各种 mix 里只留 Original Mix，Extended / Club 版也不要；Radio Edit、Album Version、Remaster 还是原曲，不算
  const DERIV_ANY = /\bremix|\brmx\b|\bbootleg|\bmash-?up|\bnightcore\b|\bsped[ -]up\b|\bslowed\b|\bkaraoke\b|リミックス|リアレンジ|歌ってみた|리믹스|커버|混音|翻唱|翻自|改编|改編|伴奏/i;
  const DERIV_NOTE = /\bextended\b|\bclub (mix|edit|version|cut)$|\b(re-?work(ed)?|re-?edit(ed)?|re-?fix|re-?imagined|re-?make|re-?recorded|re-?arranged|flip|vip|dub|cover|covered by .+|cover (of|by|version) .*|mixed|acoustic|unplugged|stripped|orchestral|symphonic|instrumental|a cappella|acapella|piano|demo|tribute|8d( audio)?|speed up|reverb|live)$|^(live|acoustic|instrumental|orchestral|piano|stripped|unplugged|mixed|vip|cover) (at|in|from|on|by|of|version|ver|sessions?|performance|mix|edit|take|recording|\d+)\b|\btribute to\b|现场|現場|不插电|加速|降速|ライブ|라이브|어쿠스틱/i;
  const SAME_SONG = /^(the )?original( mix)?$|^((the|original|radio|album|single|main|full|full length|long|short|clean|explicit|dirty|video|deluxe|bonus|stereo|mono|digital|\d{4}|remaster(ed)?|7"|12") ?)+(edit|version|ver\.?|cut)$/i;
  function isDerivative(name) {
    const t = String(name || "").replace(/[’‘]/g, "'");
    if (DERIV_ANY.test(t)) return true;
    const notes = [...t.matchAll(/[(\[（【]([^)\]）】]*)/g)].map((m) => m[1]);
    notes.push(...t.replace(/[(\[（【].*?[)\]）】]/g, "").split(/\s[-–—]\s/).slice(1));
    return notes.map((x) => x.trim()).some((x) => x && !/^(feat\.?|ft\.?|featuring|with)\s/i.test(x) && !SAME_SONG.test(x)
      && (DERIV_NOTE.test(x) || /\S\s+(mix|edit|version|ver\.?)$/i.test(x)));
  }
  // 点赞歌曲里出现过的歌手，用来判断口味。只存在内存里，半小时读一次
  let likedArtists = { at: 0, set: new Set() };
  async function getLikedArtists() {
    if (Date.now() - likedArtists.at < 30 * 60000) return likedArtists.set;
    const items = await Promise.race([fetchAllRaw(LIKED), sleep(8000).then(() => null)]).catch(() => null);
    if (items) likedArtists = { at: Date.now(), set: new Set(items.flatMap((t) => (t.artists || []).map((x) => x.uri)).filter(Boolean)) };
    return likedArtists.set;
  }
  // 给记录补上元数据；full = 连音频特征和单曲风格一起补。读写和分析歌单共用同一份缓存
  async function recInfo(recs, full, isCancelled) {
    const cached = await dbGetMany("tracks", recs.map((r) => r.id));
    const dirty = new Set();
    for (const r of recs) {
      const c = cached.get(r.id);
      r.meta = r.meta || c?.meta || null; r.f = r.f || c?.f || null; r.genresBy = { ...(c?.genresBy || {}), ...r.genresBy };
    }
    await pool(recs.filter((r) => !r.meta), 12, async (r) => { r.meta = await fetchTrackMeta(r.id); if (r.meta) dirty.add(r); }, isCancelled);
    if (full) {
      if (settings.srcSpotifyFeatures) await pool(recs.filter((r) => !r.f), 12, async (r) => { r.f = await fetchSpotifyFeatures(r.id); if (r.f) dirty.add(r); }, isCancelled);
      const need = settings.srcSpotifyTrack ? recs.filter((r) => !r.genresBy.spotifyTrack) : [];
      if (need.length && !isCancelled()) {
        const m = await fetchSpotifyTrackGenres(need.map((r) => r.uri));
        for (const r of need) if (m.has(r.uri)) { r.genresBy.spotifyTrack = m.get(r.uri); dirty.add(r); }
      }
      recs.forEach(finalizeRecord);
    }
    for (const r of dirty) pendingWrites.tracks.push([r.id, { ...(cached.get(r.id) || {}), meta: r.meta, f: r.f, genresBy: r.genresBy, ts: Date.now() }]);
    await flushWrites();
  }
  async function recommend({ seeds, exclude, have = [], years = [null, null], onProgress, isCancelled }) {
    const [yFrom, yTo] = years;
    const byYear = yFrom != null || yTo != null;
    const skip = new Set([...exclude, ...seeds.map((s) => s.uri)]);
    const skipSongs = new Set([...have, ...seeds].map(songKey));
    const cand = new Map(), derived = new Set();
    const add = (it, hop) => {
      if (!it?.uri || !isTrackUri(it.uri) || skip.has(it.uri)) return;
      if (isDerivative(it.name)) { derived.add(it.uri); return; }
      const c = cand.get(it.uri);
      if (c) { c.hits++; return; }
      const r = rawToRecord(it);
      if (skipSongs.has(songKey(r))) return;
      cand.set(it.uri, { r, hits: 1, hop, checked: false, scored: false, liked: false, sim: null, score: 0 });
    };
    // 离要求的年份差几年；没有年份的当作很远
    const yearGap = (c) => {
      const y = c.r.meta?.year;
      if (!byYear) return 0;
      if (y == null) return 99;
      return yFrom != null && y < yFrom ? yFrom - y : yTo != null && y > yTo ? y - yTo : 0;
    };
    const usable = (c) => !c.liked && yearGap(c) === 0;
    const seedRecs = seeds.map((s) => Object.assign(rawToRecord(s), { uri: s.uri, album: s.album, meta: s.meta, f: s.f, genresBy: { ...(s.genresBy || {}) } }));
    const likedArt = getLikedArtists();
    const seedInfo = recInfo(seedRecs, true, isCancelled);
    let taste = new Set();
    const rate = (c) => {
      let best = null;
      for (const s of seedRecs) {
        const sound = soundSim(s.f, c.r.f), genre = genreSim(s.genres, c.r.genres), sim = wavg([[sound, 1], [genre, 1]]);
        if (!best || (sim ?? -1) > (best.sim ?? -1)) best = { s, sound, genre, sim };
      }
      Object.assign(c, { sound: best.sound, genre: best.genre, sim: best.sim });
      // 热度只和种子比：种子本身冷门时，冷门歌不吃亏
      const pop = c.r.meta?.popularity, sp = best.s.meta?.popularity;
      const popScore = pop == null ? null : clamp01(pop / Math.max(15, Math.min(60, sp ?? 40)));
      c.fav = c.r.artists.some((a) => taste.has(a.uri));
      c.score = wavg([[c.sim ?? 0.5, 0.7], [Math.min(1, c.hits / 3), 0.15], [popScore, 0.15]]) + (c.fav ? 0.08 : 0) - c.hop * 0.08;
    };
    const canJudge = () => seedRecs.some((s) => s.f || s.genres.length);
    const fits = (c) => (c.sim != null ? c.sim >= REC_MIN_SIM[c.hop] : c.hop === 0 || c.hits > 1 || !canJudge());
    const picked = () => {
      const used = new Set(), out = []; // 同一个人只出现一首，合作的歌手也算
      for (const c of [...cand.values()].filter((c) => usable(c) && fits(c)).sort((a, b) => b.score - a.score)) {
        const people = c.r.artists.map((a) => String(a.name || a.uri || "").trim().toLowerCase()).filter(Boolean);
        if (people.some((a) => used.has(a))) continue;
        people.forEach((a) => used.add(a)); out.push(c);
      }
      return out;
    };
    // 先查便宜的（收藏、年份），能用的歌和第 0 层的歌（要从里面挑往外找的起点）才查声音和风格
    const check = async () => {
      const added = [...cand.values()].filter((c) => !c.checked);
      const flags = await likedFlags(added.map((c) => c.r.uri));
      for (const c of added) { c.saved = !!flags.get(c.r.uri); c.liked = settings.recExcludeLiked && c.saved; }
      await recInfo(added.map((c) => c.r), false, isCancelled);
      for (const c of added) c.checked = true;
      const need = [...cand.values()].filter((c) => !c.scored && (usable(c) || c.hop === 0));
      await recInfo(need.map((c) => c.r), true, isCancelled);
      for (const c of need) c.scored = true;
      for (const c of cand.values()) if (c.scored) rate(c);
    };
    let n = 0, radios = 0;
    for (const s of seeds) {
      if (isCancelled()) break;
      onProgress(`根据「${s.name}」找相似歌 ${++n}/${seeds.length}`);
      if (settings.recUseSpotify) {
        try { radios++; (await spotifyRadio(s.uri)).forEach((it) => add(it, 0)); } catch (_) {}
      }
      if (settings.recUseLastfm && settings.lastfmKey) {
        const sim = await lastfmSimilar(s.artists[0]?.name || "", s.name, Math.min(settings.recPerSeed, 15));
        await pool(sim, 3, async (x) => { const it = await searchTrack(x.artist, x.title); if (it) add(it, 0); }, isCancelled);
      }
    }
    if (cand.size) onProgress("比较风格和声音，挑出最像的…");
    await seedInfo;
    taste = await likedArt;
    await check();
    if (byYear && settings.recUseSpotify) {
      // 往外找的起点：先看像不像种子，你收藏过的优先；年份近的稍微加分（它的电台里新歌多）
      const from = [...cand.values()].filter((c) => c.hop === 0 && fits(c))
        .map((c) => ({ c, v: c.score + (c.saved ? 0.1 : 0) - Math.min(10, yearGap(c)) * 0.015 }))
        .sort((a, b) => b.v - a.v).slice(0, REC_MAX_HOPS).map((x) => x.c);
      while (from.length && picked().length < REC_TARGET && !isCancelled()) {
        onProgress(`符合年份又够像的有 ${picked().length} 首，继续找…`);
        await pool(from.splice(0, 3), 3, async (c) => { radios++; (await spotifyRadio(c.r.uri)).forEach((it) => add(it, 1)); }, isCancelled);
        await check();
      }
    }
    const res = picked().slice(0, byYear ? REC_CAP : settings.recPerSeed * seeds.length);
    const all = [...cand.values()], r2 = (x) => (x == null ? null : Math.round(x * 100));
    recDiag = {
      at: new Date().toISOString(), years, seeds: seedRecs.slice(0, 8).map((s) => [s.name, s.genres.slice(0, 4), s.f ? [s.f.tempo, s.f.energy, s.f.valence] : null, s.meta?.popularity ?? null]),
      radios, found: all.length, usable: all.filter(usable).length, unlike: all.filter((c) => usable(c) && !fits(c)).length, derived: derived.size, likedArtists: taste.size,
      cols: "歌名,歌手,层,命中,声音,风格,热度,常听歌手,总分",
      top: res.slice(0, 20).map((c) => [c.r.name, c.r.artists[0]?.name, c.hop, c.hits, r2(c.sound), r2(c.genre), c.r.meta?.popularity ?? null, c.fav, r2(c.score)]),
    };
    return res.map((c) => c.r);
  }

  /* ------------------------------------------------------------------ *
   * 状态
   * ------------------------------------------------------------------ */
  const analyses = new Map(); // playlistUri -> { records, facets, stale }
  const filters = new Map();  // playlistUri -> filter
  let job = null;             // { cancelled }
  let panelTab = "filter";
  const ui = { gs: "", q: "", pick: false, seed: null, retagConfirm: null };
  let recResults = [];
  let recNote = ""; // 结果太少时说明原因
  let recBusy = null; // 正在找歌时的进度文字
  const REC_YEAR_MIN = 1980;
  const REC_YEAR_MAX = Math.max(2026, new Date().getFullYear());
  let recYears = [2026, 2026]; // 推荐结果的发行年份，重启 Spotify 后回到默认的 2026

  /* ------------------------------------------------------------------ *
   * 界面
   * ------------------------------------------------------------------ */
  const CSS = `
  .aif-btn{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 14px;border-radius:999px;border:1px solid var(--spice-button-disabled,#727272);
    background:transparent;color:var(--spice-text,#fff);font-weight:700;font-size:13px;cursor:pointer;margin:0 8px;white-space:nowrap}
  .aif-btn:hover{border-color:var(--spice-text,#fff);transform:scale(1.03)}
  .aif-btn.on{background:#1ed760;color:#000;border-color:#1ed760}
  .aif-panel{position:fixed;top:64px;right:12px;bottom:96px;width:420px;z-index:9999;background:#181818;color:#fff;border-radius:12px;
    box-shadow:0 12px 40px rgba(0,0,0,.6);display:flex;flex-direction:column;font-size:13px;overflow:hidden}
  .aif-head{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid #2a2a2a}
  .aif-head h3{margin:0;font-size:15px;flex:1}
  .aif-x{background:none;border:0;color:#aaa;font-size:20px;cursor:pointer}
  .aif-tabs{display:flex;gap:4px;padding:8px 10px;border-bottom:1px solid #2a2a2a}
  .aif-tab{flex:1;padding:6px 0;border-radius:6px;background:#242424;border:0;color:#ccc;cursor:pointer;font-weight:600}
  .aif-tab.on{background:#1ed760;color:#000}
  .aif-body{flex:1;overflow:auto;padding:12px 14px}
  .aif-foot{padding:10px 14px;border-top:1px solid #2a2a2a;display:flex;gap:8px;align-items:center}
  .aif-sec{margin-bottom:14px}
  .aif-sec>label,.aif-lbl{display:block;font-weight:700;margin-bottom:6px;color:#ddd}
  .aif-chips{display:flex;flex-wrap:wrap;gap:6px;max-height:170px;overflow:auto}
  .aif-chip{padding:4px 10px;border-radius:999px;background:#2a2a2a;border:1px solid transparent;color:#ddd;cursor:pointer;font-size:12px}
  .aif-chip small{opacity:.6;margin-left:4px}
  .aif-chip.inc{background:#1ed760;color:#000}
  .aif-chip.exc{background:#5c1f1f;color:#ffb3b3;text-decoration:line-through}
  .aif-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
  .aif-in{background:#2a2a2a;border:1px solid #3a3a3a;color:#fff;border-radius:6px;padding:6px 8px;font-size:12px;width:70px}
  .aif-in.w{width:100%;box-sizing:border-box}
  textarea.aif-in{min-height:70px;resize:vertical;font-family:inherit}
  select.aif-in{width:auto}
  .aif-go{background:#1ed760;color:#000;border:0;border-radius:999px;padding:8px 16px;font-weight:700;cursor:pointer}
  .aif-ghost{background:transparent;color:#fff;border:1px solid #555;border-radius:999px;padding:7px 14px;cursor:pointer}
  .aif-go:disabled,.aif-ghost:disabled{opacity:.5;cursor:default}
  .aif-count{flex:1;color:#bbb}
  .aif-count b{color:#1ed760;font-size:15px}
  .aif-prog{height:4px;background:#2a2a2a;border-radius:2px;overflow:hidden;margin:6px 0}
  .aif-prog i{display:block;height:100%;background:#1ed760;width:0;transition:width .2s}
  .aif-note{color:#999;font-size:12px;line-height:1.5}
  .aif-warn{color:#ffcc66;font-size:12px;line-height:1.5}
  .aif-track{display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid #242424}
  .aif-track img{width:36px;height:36px;border-radius:4px;object-fit:cover;background:#333}
  .aif-track .t{flex:1;min-width:0}
  .aif-track .t div{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .aif-track .t .s{color:#999;font-size:11px}
  .aif-ib{background:#2a2a2a;border:0;color:#fff;border-radius:50%;width:28px;height:28px;cursor:pointer}
  .aif-chk{display:flex;align-items:center;gap:6px;margin:4px 0;color:#ccc}
  .aif-src{border:1px solid #2a2a2a;border-radius:8px;padding:8px 10px;margin-bottom:8px}
  .aif-src .d{color:#888;font-size:11px;margin-left:24px}
  .aif-val{float:right;color:#1ed760;font-weight:600;font-size:12px}
  .aif-range{position:relative;height:26px;margin:0 8px}
  .aif-rtrack,.aif-rfill{position:absolute;top:11px;height:4px;border-radius:2px}
  .aif-rtrack{left:0;right:0;background:#3a3a3a}
  .aif-rfill{background:#1ed760}
  .aif-range input[type=range]{position:absolute;left:-8px;width:calc(100% + 16px);top:0;height:26px;margin:0;background:transparent;pointer-events:none;-webkit-appearance:none;appearance:none}
  .aif-range input[type=range]::-webkit-slider-runnable-track{background:transparent;height:26px}
  .aif-range input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;pointer-events:auto;width:16px;height:16px;border-radius:50%;background:#fff;border:0;margin-top:5px;cursor:grab;box-shadow:0 1px 4px rgba(0,0,0,.5)}
  .aif-range input[type=range]:active::-webkit-slider-thumb{cursor:grabbing;transform:scale(1.15)}
  .aif-srcrow{display:flex;flex-wrap:wrap;gap:5px;align-items:center;margin-bottom:8px}
  .aif-srcchip{font-size:11px;padding:3px 8px}
  .aif-chip:not(.inc).aif-srcchip{opacity:.55}
  .aif-md{background:#121212;border-radius:8px;padding:8px 12px;margin-top:8px;line-height:1.6;font-size:12.5px}
  .aif-md h4{margin:10px 0 4px;font-size:13px;color:#1ed760}
  .aif-md p{margin:4px 0}
  .aif-md ul{margin:4px 0;padding-left:18px}
  .aif-md code{background:#2a2a2a;padding:0 4px;border-radius:3px}
  .aif-hrow{display:flex;align-items:center;justify-content:space-between;margin-bottom:6px}
  .aif-hrow>label{margin:0;font-weight:700;color:#ddd}
  .aif-fh{cursor:pointer;user-select:none}
  .aif-fh:hover{color:#fff}
  .aif-arr{display:inline-block;width:14px;color:#888;transition:transform .15s}
  .aif-fold.off>.aif-hrow .aif-arr{transform:rotate(-90deg)}
  .aif-fold.off>.aif-fb,.aif-fold.off>.aif-hrow>.aif-sel,.aif-fold:not(.off)>.aif-hrow .aif-fn{display:none}
  .aif-fold.off>.aif-hrow{margin-bottom:0}
  .aif-fn{color:#1ed760;font-size:12px;font-weight:600;margin-left:4px}
  .aif-role{margin:0 0 10px}
  .aif-fb>div>label{display:block;min-height:18px}
  .aif-detail{margin:6px 0 0 6px;padding-left:8px;border-left:2px solid #3a3a3a}
  .aif-dot{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:6px}
  .aif-role .aif-fh{font-size:12px}
  .aif-nb-roles{display:flex;flex-direction:column;gap:5px;min-width:0}
  .aif-nb-role{flex:0 0 40px;color:#777;font-size:11px;padding-top:3px}
  .aif-sel{display:inline-flex;gap:4px}
  .aif-mini{background:#2a2a2a;border:1px solid #3a3a3a;color:#ddd;border-radius:999px;padding:2px 10px;font-size:11px;cursor:pointer}
  .aif-mini:hover{border-color:#aaa}
  .aif-mini:disabled{opacity:.4;cursor:default}
  .aif-nowbar{position:fixed;z-index:9998;max-width:min(560px,55vw);display:flex;flex-direction:column;align-items:flex-start;gap:6px;
    background:#fff;color:#111;border-radius:10px;padding:8px 30px 8px 12px;box-shadow:0 6px 24px rgba(0,0,0,.45);cursor:pointer;font-size:12.5px}
  .aif-nb-vibe{font-weight:600;line-height:1.45;white-space:normal;word-break:break-word}
  .aif-nb-dim{color:#666;font-weight:500}
  .aif-nb-chips{display:flex;flex-wrap:wrap;gap:4px}
  .aif-nb-chip{background:#1ed760;color:#000;border-radius:999px;padding:2px 8px;font-size:11px;font-weight:600;white-space:nowrap}
  .aif-nowbar.full{max-width:min(620px,60vw);max-height:55vh;overflow:auto;padding:10px 44px 10px 14px}
  .aif-nb-row{display:flex;gap:8px;align-items:flex-start}
  .aif-nb-k{flex:0 0 30px;color:#777;font-size:11px;padding-top:3px}
  .aif-nb-chip.g{background:#ececec;color:#333;font-weight:500}
  .aif-snd{text-decoration:none;cursor:pointer}
  .aif-snd i{font-style:normal;color:#999;margin-left:3px}
  .aif-snd:hover{background:#1ed760;color:#000}
  .aif-snd:hover i{color:#000}
  .aif-nb-btns{position:absolute;right:8px;top:6px;display:flex;gap:6px}
  .aif-nb-x{color:#888;font-size:16px;line-height:1;padding:2px}
  .aif-nb-x:hover{color:#000}
  .aif-sgroup{display:flex;gap:8px;align-items:flex-start;margin-bottom:6px}
  .aif-sgname{flex:0 0 64px;color:#888;font-size:11px;padding-top:5px}
  .aif-modal{position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center}
  .aif-mbox{background:#181818;color:#fff;border-radius:12px;width:min(1200px,94vw);max-height:90vh;display:flex;flex-direction:column;overflow:hidden;font-size:13px}
  .aif-mctl{padding:10px 14px;border-bottom:1px solid #2a2a2a;display:flex;flex-direction:column;gap:8px}
  .aif-mgrid{flex:1;overflow:auto;padding:12px 14px;display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px;align-items:start}
  .aif-mcard{background:#202020;border-radius:10px;padding:10px 12px}
  .aif-mtitle{font-weight:700;margin-bottom:2px}
  .aif-vibe{font-size:14px;color:#fff;margin:8px 0 10px;line-height:1.5}
  .aif-tab{font-size:12px}
  .aif-rhint{display:flex;justify-content:space-between;color:#777;font-size:11px;margin:2px 8px 0}
  `;
  const styleEl = document.createElement("style");
  styleEl.textContent = CSS;
  document.head.appendChild(styleEl);

  const button = document.createElement("button");
  button.className = "aif-btn";
  button.innerHTML = `<span>✨</span><span class="aif-btn-t">AI 筛选</span>`;
  button.title = "AI 筛选：按风格、氛围、BPM、能量、年份等筛选这个歌单";
  button.addEventListener("click", () => {
    if (panelTab === "rec") { panelTab = "filter"; openPanel(); } // 播放栏按钮停在推荐页时，这里仍然打开筛选页
    else if (panel.isConnected) closePanel();
    else openPanel();
  });

  injectButton = traced("插入按钮", injectButton); renderPanel = traced("刷新面板", renderPanel);
  renderNowBar = traced("标签条", renderNowBar); positionNowBar = traced("标签条定位", positionNowBar);
  refreshNativeView = traced("刷新歌单视图", refreshNativeView); onSongChange = traced("切歌", onSongChange);
  refreshNowTag = traced("读取当前歌标签", refreshNowTag); isSavedTrack = traced("检查是否收藏", isSavedTrack);
  function updateButtonBadge() {
    const uri = currentUri();
    const st = uri && viewFilters.get(uri);
    const t = button.querySelector(".aif-btn-t");
    if (st) {
      button.classList.add("on");
      t.textContent = `AI 筛选 · ${st.allowed.size}`;
    } else {
      button.classList.remove("on");
      t.textContent = "AI 筛选";
    }
  }

  function injectButton() {
    const uri = currentUri();
    if (!uri) { button.remove(); return; }
    const main = document.querySelector(".main-view-container") || document;
    const bar = main.querySelector('[data-testid="action-bar-row"]') || main.querySelector('[data-testid="action-bar"]') || main.querySelector(".main-actionBar-ActionBarRow");
    if (!bar) return;
    if (bar.contains(button)) return;
    const search = bar.querySelector('[role="search"], button[aria-label*="Search" i], .x-filterBox-expandButton');
    const sort = bar.querySelector('[role="combobox"], .x-sortBox-sortDropdown');
    const target = (search && (search.closest('[role="search"]') || search)) || (sort && (sort.closest("button,[role=combobox]") || sort));
    if (target?.parentElement) target.parentElement.insertBefore(button, target);
    else bar.appendChild(button);
    updateButtonBadge();
  }
  new MutationObserver(debounce(injectButton, 150)).observe(document.body, { childList: true, subtree: true });
  Platform.History.listen(() => {
    setTimeout(injectButton, 300);
    if (panel.isConnected) setTimeout(renderPanel, 350);
  });
  injectButton();

  const panel = document.createElement("div");
  panel.className = "aif-panel";
  let renderedView = null;
  function openPanel() {
    document.body.appendChild(panel);
    renderPanel();
    autoAnalyze();
  }
  function autoAnalyze() {
    if (panelTab === "rec") return; // 推荐页不需要先分析歌单
    const uri = currentUri();
    if (uri && (!analyses.has(uri) || analyses.get(uri).stale) && !job) startAnalysis(uri);
  }
  function closePanel() { panel.remove(); }

  const curFilter = () => {
    const uri = currentUri();
    if (!filters.has(uri)) filters.set(uri, emptyFilter());
    return filters.get(uri);
  };

  function renderPanel() {
    if (!panel.isConnected) return;
    const uri = currentUri();
    // 同一页重画时保持滚动位置（点一个标签不会跳回最上面）
    const boxes = () => [["", panel.querySelector(".aif-body")], ...[...panel.querySelectorAll("[data-fid]")].map((x) => [x.dataset.fid, x.querySelector(":scope > .aif-fb > .aif-chips")])].filter(([, el]) => el);
    const view = `${panelTab}|${uri}`;
    if (renderedView === view) {
      const pos = new Map(boxes().map(([k, el]) => [k, el.scrollTop]));
      queueMicrotask(() => { if (renderedView === view) for (const [k, el] of boxes()) if (pos.get(k)) el.scrollTop = pos.get(k); });
    }
    renderedView = view;
    panel.innerHTML = `
      <div class="aif-head"><h3>✨ AI 歌单筛选</h3><button class="aif-x" data-a="close">×</button></div>
      <div class="aif-tabs">
        ${[["filter", "筛选"], ["ai", "AI 筛选"], ["tag", "正在听"], ["rec", "推荐"], ["set", "设置"]]
          .map(([k, t]) => `<button class="aif-tab ${panelTab === k ? "on" : ""}" data-tab="${k}">${t}</button>`).join("")}
      </div>
      <div class="aif-body"></div>
      <div class="aif-foot"></div>`;
    panel.querySelector('[data-a="close"]').onclick = closePanel;
    panel.querySelectorAll(".aif-tab").forEach((b) => (b.onclick = () => { const was = panelTab; panelTab = b.dataset.tab; renderPanel(); if (was === "rec") autoAnalyze(); }));
    const body = panel.querySelector(".aif-body");
    const foot = panel.querySelector(".aif-foot");
    if (panelTab === "set") return renderSettings(body, foot);
    if (panelTab === "tag") return renderTag(body, foot, uri, uri ? analyses.get(uri) : null);
    if (panelTab === "rec") return renderRec(body, foot, uri, uri ? analyses.get(uri) : null);
    if (!uri) { body.innerHTML = `<p class="aif-note">请先打开一个歌单。</p>`; return; }
    const a = analyses.get(uri);
    if (job && job.phase === "fast" && job.uri === uri) { renderProgress(body, foot); return; }
    if (!a) {
      body.innerHTML = `<p class="aif-note">还没分析这个歌单。</p>`;
      foot.innerHTML = `<button class="aif-go" data-a="an">开始分析</button>`;
      foot.querySelector('[data-a="an"]').onclick = () => startAnalysis(uri);
      return;
    }
    if (panelTab === "filter") renderFilter(body, foot, uri, a);
    else if (panelTab === "ai") renderAI(body, foot, uri, a);
  }

  let progMsg = "", progPct = 0;
  function renderProgress(body, foot) {
    body.innerHTML = `<p data-a="progmsg">${esc(progMsg || "准备中…")}</p><div class="aif-prog"><i style="width:${Math.round(progPct * 100)}%"></i></div>
      <p class="aif-note">第一次分析大歌单要几分钟，结果会缓存，下次打开几乎是秒开。</p>`;
    foot.innerHTML = `<button class="aif-ghost" data-a="stop">停止</button>`;
    foot.querySelector('[data-a="stop"]').onclick = () => { if (job) job.cancelled = true; };
  }
  function setProgress(msg, pct) {
    progMsg = msg;
    if (typeof pct === "number") progPct = Math.max(0, Math.min(1, pct));
    if (!panel.isConnected || !job) return;
    if (job.phase === "slow") {
      const bg = panel.querySelector(".aif-bg");
      if (bg) {
        bg.querySelector("span").textContent = msg;
        bg.querySelector("i").style.width = `${Math.round(progPct * 100)}%`;
      }
      return;
    }
    const p = panel.querySelector('[data-a="progmsg"]');
    if (!p) return; // 现在看的不是分析进度页
    const bar = panel.querySelector(".aif-prog i");
    p.textContent = msg;
    if (bar) bar.style.width = `${Math.round(progPct * 100)}%`;
  }

  async function startAnalysis(uri) {
    if (job) return;
    job = { cancelled: false, phase: "fast", uri };
    const my = job;
    progMsg = "读取歌单…"; progPct = 0;
    renderPanel();
    try {
      const raw = await fetchAllRaw(uri);
      const records = raw.filter((it) => isTrackUri(it.uri)).map(rawToRecord);
      setProgress(`共 ${records.length} 首，开始分析…`, 0);
      await analyzeRecords(records, setProgress, () => my.cancelled, {
        onFastDone: () => {
          if (my.cancelled) return;
          analyses.set(uri, { records, facets: facetsOf(records), stale: false });
          my.phase = "slow";
          progMsg = ""; progPct = 0;
          renderPanel();
        },
      });
      if (!my.cancelled && analyses.has(uri)) {
        const a = analyses.get(uri);
        a.facets = facetsOf(a.records);
        if (viewFilters.has(uri)) applyCurrent(uri);
        const cov = a.facets.coverage;
        if (cov.genres < cov.total * 0.3) {
          notify("大部分歌没拿到风格标签。建议在「设置」里填 Last.fm API Key，并打开 Last.fm 来源。", true);
        }
      }
    } catch (e) {
      WARN(e);
      notify("分析失败：" + e.message, true);
    } finally {
      job = null;
      await flushWrites();
      renderPanel();
    }
  }

  const MOOD_ORDER = ["欢快激昂", "暗黑躁动", "轻松愉悦", "忧郁深沉", "高能", "安静", "适合跳舞", "原声感", "现场感"];
  function renderFilter(body, foot, uri, a) {
    const f = curFilter();
    const fac = a.facets;
    const gSearch = ui.gs;
    const selBtns = (kind, nVisible, nSelected) => nVisible
      ? `<span class="aif-sel"><button class="aif-mini" data-sel="${kind}:all">全选</button><button class="aif-mini" data-sel="${kind}:none" ${nSelected ? "" : "disabled"}>清空</button></span>`
      : "";
    const chip = (val, n, state, kind, label = val) =>
      `<button class="aif-chip ${state}" data-k="${kind.split(" ")[0]}" ${kind.includes("learned") ? "data-learned" : ""} data-v="${esc(val)}">${esc(label)}${n != null ? `<small>${n}</small>` : ""}</button>`;
    // 双滑块：两端拉到底 = 不限
    const bounds = {
      bpm: [Math.floor(fac.bpm[0] ?? 60), Math.ceil(fac.bpm[1] ?? 200)],
      year: [fac.year[0] ?? 1950, fac.year[1] ?? new Date().getFullYear()],
    };
    const rangeRow = (key, label, hint = "") => {
      const [lo, hi] = bounds[key] || [0, 100];
      if (!(hi > lo)) return `<div class="aif-sec"><label>${label}</label><p class="aif-note">这个歌单没有这项数据</p></div>`;
      const v0 = Math.min(Math.max(f[key][0] ?? lo, lo), hi), v1 = Math.max(Math.min(f[key][1] ?? hi, hi), lo);
      return `<div class="aif-sec"><label>${label} <span class="aif-val" data-val="${key}"></span></label>
        <div class="aif-range" data-key="${key}" data-lo="${lo}" data-hi="${hi}">
          <div class="aif-rtrack"></div><div class="aif-rfill"></div>
          <input type="range" min="${lo}" max="${hi}" step="1" value="${v0}" data-i="0">
          <input type="range" min="${lo}" max="${hi}" step="1" value="${v1}" data-i="1">
        </div>
        ${hint ? `<div class="aif-rhint"><span>${hint.split("|")[0]}</span><span>${hint.split("|")[1] || ""}</span></div>` : ""}
      </div>`;
    };
    // 可收起的大类。收起时标题上显示已选几个，免得忘了还有条件
    const fold = (id, title, btns, nSel, inner, cls = "aif-sec") => `<div class="${cls} aif-fold ${settings.foldedSecs?.[id] ? "off" : ""}" data-fid="${id}">
        <div class="aif-hrow"><label class="aif-fh" title="点一下收起 / 展开"><span class="aif-arr">▾</span>${title}${nSel ? `<span class="aif-fn">已选 ${nSel}</span>` : ""}</label>${btns}</div>
        <div class="aif-fb">${inner}</div></div>`;
    const genreList = fac.genres.filter(([g]) => !gSearch || g.includes(gSearch.toLowerCase())).slice(0, 120);
    const moods = [...fac.moods].sort((x, y) => {
      const ix = MOOD_ORDER.indexOf(x[0]), iy = MOOD_ORDER.indexOf(y[0]);
      return (ix < 0 ? 99 : ix) - (iy < 0 ? 99 : iy) || y[1] - x[1];
    });
    const instSel = f.instruments || [];
    const cov = fac.coverage;
    const sceneCount = new Map(fac.scenes);
    const uncovered = [...new Set(a.records.flatMap((r) => (r.scenes || []).filter((sc) => !sceneKeysOf([sc]).length)))];
    // 来源勾选：只显示有数据的来源，并标出各自覆盖了多少首
    const srcCount = new Map();
    for (const r of a.records) for (const k of Object.keys(r.genreSrc || {})) srcCount.set(k, (srcCount.get(k) || 0) + 1);
    const selSrc = Array.isArray(settings.genreSources) && settings.genreSources.length ? settings.genreSources : null;
    const srcChips = GENRE_SOURCES.filter(([k]) => srcCount.has(k)).map(([k, label]) =>
      `<button class="aif-chip aif-srcchip ${!selSrc || selSrc.includes(k) ? "inc" : ""}" data-src="${k}" title="${srcCount.get(k)} 首有这个来源的风格">${esc(label)}<small>${srcCount.get(k)}</small></button>`).join("")
      + (selSrc ? `<button class="aif-chip" data-src="__all">全部</button>` : "")
      || '<span class="aif-note">还没有任何风格来源的数据</span>';
    const mSel = Array.isArray(settings.moodSources) && settings.moodSources.length ? settings.moodSources : null;
    const mCount = new Map(MOOD_SOURCES.map(([k]) => [k, a.records.filter((r) => r.moodsBy?.[k]?.length).length]));
    const moodSrcChips = MOOD_SOURCES.filter(([k]) => mCount.get(k)).map(([k, label]) =>
      `<button class="aif-chip aif-srcchip ${!mSel || mSel.includes(k) ? "inc" : ""}" data-msrc="${k}" title="${mCount.get(k)} 首有这个来源的情绪">${label}<small>${mCount.get(k)}</small></button>`).join("");
    const bgJob = job && job.phase === "slow" && job.uri === uri;
    body.innerHTML = `
      ${bgJob ? `<div class="aif-bg"><p class="aif-note">⏳ 后台补充风格中，可以先用，补完会自动更新：<span>${esc(progMsg)}</span></p><div class="aif-prog"><i style="width:${Math.round(progPct * 100)}%"></i></div><button class="aif-ghost" data-a="bgstop" style="padding:3px 10px;font-size:11px">停止后台补充</button></div>` : ""}
      ${cov.features < cov.total * 0.8 ? `<p class="aif-warn">只有 ${cov.features}/${cov.total} 首拿到了 BPM 等音频数据，按 BPM/能量筛选时没数据的歌会被排除。</p>` : ""}
      ${f.aiPicked ? `<p class="aif-warn">当前包含 AI 挑选结果（${f.aiPicked.size} 首）：${esc(f.aiLabel)} <button class="aif-ghost" data-a="clearai">去掉</button></p>` : ""}
      ${fold("genre", '风格 <span class="aif-note">点一下 = 包含，右键 = 排除</span>', "", f.genres.length + f.genresExclude.length, `
        <div class="aif-srcrow"><span class="aif-note">来源：</span>${srcChips}</div>
        <div class="aif-row" style="margin-bottom:6px">
          <input class="aif-in w" data-a="gsearch" placeholder="搜索风格，如 house / techno / k-pop" value="${esc(gSearch)}">
        </div>
        <div class="aif-row" style="margin-bottom:6px">
          <select class="aif-in" data-a="gmode"><option value="any" ${f.genreMode === "any" ? "selected" : ""}>满足任一风格</option><option value="all" ${f.genreMode === "all" ? "selected" : ""}>同时满足全部</option></select>
          <span style="flex:1"></span>
          ${selBtns("genre", genreList.length, f.genres.length + f.genresExclude.length)}
        </div>
        <div class="aif-chips">${genreList.map(([g, n]) => chip(g, n, f.genres.includes(g) ? "inc" : f.genresExclude.includes(g) ? "exc" : "", "genre")).join("") || '<span class="aif-note">没有风格数据</span>'}</div>`)}
      ${fold("mood", "氛围 / 情绪", selBtns("mood", moods.length, f.moods.length), f.moods.length, `
        <div class="aif-srcrow"><span class="aif-note">来源：</span>${moodSrcChips}</div><div class="aif-chips">${moods.map(([m, n]) => chip(m, n, f.moods.includes(m) ? "inc" : "", "mood")).join("")}</div>`)}
      ${fold("inst", '音色 / 乐器 <span class="aif-note">按编曲角色 · 满足任一</span>', fac.instruments.length ? selBtns("inst", fac.instruments.length, instSel.length) : "", instSel.length,
        SOUND_ROLES.map(([role, zh, color]) => {
          const pre = `${role} · `, list = fac.instruments.filter(([k]) => k.startsWith(pre));
          return list.length ? fold(`inst-${role}`, `<span class="aif-dot" style="background:${color}"></span>${role}（${zh}）`, "", instSel.filter((k) => k.startsWith(pre)).length,
            `<div class="aif-chips">${list.map(([k, n]) => chip(k, n, instSel.some((x) => x === k || x.startsWith(`${k} · `)) ? "inc" : "", "inst", k.slice(pre.length))).join("")}</div>${list.filter(([k]) => instSel.some((x) => x === k || x.startsWith(`${k} · `))).map(([k]) => {
              const ds = fac.soundDetails.filter(([d]) => d.startsWith(`${k} · `));
              return ds.some(([d]) => d !== `${k} · ${k.slice(pre.length)}`) ? `<div class="aif-detail"><span class="aif-note">含 ${esc(k.slice(pre.length))} 的音色，点选想要的；不选 = 全都要</span><div class="aif-chips">${ds.map(([d, n]) => chip(d, n, instSel.includes(d) ? "inc" : "", "inst", d.slice(k.length + 3))).join("")}</div></div>` : "";
            }).join("")}`, "aif-role") : "";
        }).join("") || '<span class="aif-note">还没有 AI 标签，先去「正在听」批量打标签</span>')}
      ${fold("scene", `场景 <span class="aif-note">按关键词归类 · AI 已听 ${fac.tagged}/${a.records.length} 首</span>`, fac.scenes.length ? selBtns("scene", fac.scenes.length, f.scenes.length) : "", f.scenes.length, `
        ${fac.scenes.length || uncovered.length ? [...SCENE_GROUPS, ["新增", learnedList()]].map(([gname, keys]) => {
          const present = keys.map(([k]) => [k, sceneCount.get(k)]).filter(([, n]) => n);
          return present.length ? `<div class="aif-sgroup"><span class="aif-sgname">${gname}</span><div class="aif-chips">${present.map(([k, n]) => chip(k, n, f.scenes.includes(k) ? "inc" : "", gname === "新增" ? "scene learned" : "scene")).join("")}</div></div>` : "";
        }).join("") + (uncovered.length ? `<p class="aif-note">${uncovered.length} 个场景还没归到任何关键词 <button class="aif-mini" data-a="orgscene" ${tagReady() ? "" : "disabled"}>AI 整理关键词</button></p>` : "")
          + (learnedList().length ? `<p class="aif-note">「新增」里的关键词是自动学到的，右键可以删除。</p>` : "") : `<p class="aif-note">还没有场景标签。去「正在听」页给歌打标签，或者开着「听歌时自动打标签」正常听歌。</p>`}`)}
      ${fold("bpm", "BPM", "", f.bpm[0] != null || f.bpm[1] != null ? 1 : 0, `
        <div class="aif-chips" style="margin-bottom:6px">${[["≤100", null, 100], ["100–118", 100, 118], ["118–126", 118, 126], ["126–135", 126, 135], ["135–150", 135, 150], ["150+", 150, null]]
          .map(([t, lo, hi]) => `<button class="aif-chip ${f.bpm[0] === lo && f.bpm[1] === hi ? "inc" : ""}" data-k="bpmp" data-lo="${lo ?? ""}" data-hi="${hi ?? ""}">${t}</button>`).join("")}</div>
        ${rangeRow("bpm", "").replace('<div class="aif-sec"><label> ', '<div><label> ')}
        <label class="aif-chk"><input type="checkbox" data-a="half" ${f.bpmHalfDouble ? "checked" : ""}>含半速/倍速</label>`)}
      ${rangeRow("energy", "能量", "低能量|高能量")}
      ${rangeRow("valence", "情绪值", "忧郁暗黑|开心")}
      ${rangeRow("dance", "舞动性", "不适合跳|很适合跳")}
      ${rangeRow("acoustic", "原声度", "电子|原声乐器")}
      ${rangeRow("year", "发行年份")}
      ${rangeRow("popularity", "热度", "冷门|热门")}
      <div class="aif-sec"><label>人声</label>
        <select class="aif-in" data-a="vocal">
          <option value="any" ${f.vocal === "any" ? "selected" : ""}>不限</option>
          <option value="instrumental" ${f.vocal === "instrumental" ? "selected" : ""}>纯音乐</option>
          <option value="vocal" ${f.vocal === "vocal" ? "selected" : ""}>有人声</option>
        </select></div>
      ${f.keys.length || f.artists.length || f.text ? `<p class="aif-warn">AI 筛选还加了这些条件：${esc([f.keys.length ? "调性 " + f.keys.join("/") : "", f.artists.length ? "艺人 " + f.artists.join("/") : "", f.text ? "关键词 " + f.text : ""].filter(Boolean).join("；"))}
        <button class="aif-ghost" data-a="clearhidden" style="padding:2px 10px;font-size:11px">去掉</button></p>` : ""}
      <p class="aif-note">筛选结果会直接显示在当前歌单里，点播放也只播筛选出的歌，不会新建歌单、也不会改动歌单本身。</p>`;
    const n = a.records.filter((r) => matches(r, f)).length;
    const active = isActive(f);
    foot.innerHTML = `<span class="aif-count">匹配 <b>${active ? n : a.records.length}</b> / ${a.records.length} 首</span>
      <button class="aif-go" data-a="playf" ${active && n ? "" : "disabled"} title="播放筛选出来的歌">播放</button>
      <button class="aif-ghost" data-a="shuf" ${active && n ? "" : "disabled"} title="随机播放筛选出来的歌">随机</button>
      <button class="aif-ghost" data-a="reset">清除</button>
      <button class="aif-ghost" data-a="re" title="重新分析（例如开了新的数据来源之后）">↻</button>`;

    body.querySelectorAll(".aif-fh").forEach((el) => {
      el.onclick = () => {
        const box = el.closest(".aif-fold"), off = box.classList.toggle("off");
        settings.foldedSecs = { ...(settings.foldedSecs || {}), [box.dataset.fid]: off };
        saveSettings();
      };
    });
    const apply = debounce(() => applyCurrent(uri), 250);
    const changed = () => { apply(); updateCount(); };
    const updateCount = () => {
      const c = panel.querySelector(".aif-count b");
      const cnt = isActive(f) ? a.records.filter((r) => matches(r, f)).length : a.records.length;
      if (c) c.textContent = cnt;
      for (const k of ["playf", "shuf"]) { const b = panel.querySelector(`[data-a="${k}"]`); if (b) b.disabled = !(isActive(f) && cnt); }
    };
    body.querySelectorAll(".aif-chip").forEach((el) => {
      el.onclick = () => {
        const k = el.dataset.k, v = el.dataset.v;
        if (k === "genre") {
          if (f.genres.includes(v)) f.genres = f.genres.filter((x) => x !== v);
          else { f.genres.push(v); f.genresExclude = f.genresExclude.filter((x) => x !== v); }
        } else if (k === "mood") f.moods = f.moods.includes(v) ? f.moods.filter((x) => x !== v) : [...f.moods, v];
        else if (k === "scene") f.scenes = f.scenes.includes(v) ? f.scenes.filter((x) => x !== v) : [...f.scenes, v];
        else if (k === "inst") {
          // 取消大类时，它下面选的特点一起取消
          const cur = f.instruments || [], on = cur.some((x) => x === v || x.startsWith(`${v} · `));
          f.instruments = on ? cur.filter((x) => x !== v && !x.startsWith(`${v} · `)) : [...cur, v];
        }
        else if (k === "key") f.keys = f.keys.includes(v) ? f.keys.filter((x) => x !== v) : [...f.keys, v];
        else if (k === "bpmp") {
          const lo = el.dataset.lo === "" ? null : Number(el.dataset.lo), hi = el.dataset.hi === "" ? null : Number(el.dataset.hi);
          f.bpm = f.bpm[0] === lo && f.bpm[1] === hi ? [null, null] : [lo, hi];
        }
        renderPanel(); apply();
      };
      if (el.dataset.k === "genre") {
        el.oncontextmenu = (e) => {
          e.preventDefault();
          const v = el.dataset.v;
          if (f.genresExclude.includes(v)) f.genresExclude = f.genresExclude.filter((x) => x !== v);
          else { f.genresExclude.push(v); f.genres = f.genres.filter((x) => x !== v); }
          renderPanel(); apply();
        };
      }
    });
    body.querySelectorAll(".aif-range").forEach((box) => {
      const key = box.dataset.key, lo = Number(box.dataset.lo), hi = Number(box.dataset.hi);
      const [a, b] = box.querySelectorAll('input[type="range"]');
      const fill = box.querySelector(".aif-rfill");
      const val = body.querySelector(`[data-val="${key}"]`);
      const paint = () => {
        const x = Number(a.value), y = Number(b.value);
        fill.style.left = `${((x - lo) / (hi - lo)) * 100}%`;
        fill.style.right = `${100 - ((y - lo) / (hi - lo)) * 100}%`;
        if (val) val.textContent = x <= lo && y >= hi ? "不限" : `${x} – ${y}`;
      };
      const onMove = (which) => () => {
        if (Number(a.value) > Number(b.value)) { if (which === 0) a.value = b.value; else b.value = a.value; }
        const x = Number(a.value), y = Number(b.value);
        f[key] = [x <= lo ? null : x, y >= hi ? null : y];
        a.style.zIndex = which === 0 ? 3 : 2;
        paint(); changed();
        if (key === "bpm") body.querySelectorAll('[data-k="bpmp"]').forEach((c) => c.classList.remove("inc"));
      };
      a.oninput = onMove(0); b.oninput = onMove(1);
      paint();
    });
    const gs = body.querySelector('[data-a="gsearch"]');
    gs.oninput = debounce(() => {
      ui.gs = gs.value;
      const pos = gs.selectionStart;
      renderPanel();
      const n2 = panel.querySelector('[data-a="gsearch"]');
      if (n2) { n2.focus(); n2.setSelectionRange(pos, pos); }
    }, 250);
    body.querySelector('[data-a="gmode"]').onchange = (e) => { f.genreMode = e.target.value; changed(); };
    body.querySelector('[data-a="half"]').onchange = (e) => { f.bpmHalfDouble = e.target.checked; changed(); };
    body.querySelector('[data-a="vocal"]').onchange = (e) => { f.vocal = e.target.value; changed(); };
    body.querySelector('[data-a="clearhidden"]')?.addEventListener("click", () => { f.keys = []; f.artists = []; f.text = ""; renderPanel(); apply(); });
    body.querySelector('[data-a="orgscene"]')?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true; btn.textContent = "整理中…";
      try {
        const keys = await organizeSceneKeys(uncovered);
        const added = learnSceneKeys(keys);
        notify(added.length ? `新增场景关键词：${added.join("、")}` : "没有找到新的关键词");
      } catch (err) { notify("整理失败：" + err.message, true); }
      renderPanel(); apply();
    });
    body.querySelectorAll(".aif-chip[data-learned]").forEach((el) => {
      el.oncontextmenu = (ev) => {
        ev.preventDefault();
        const k = el.dataset.v;
        const next = { ...(settings.learnedScenes || {}) };
        delete next[k];
        settings.learnedScenes = next;
        f.scenes = f.scenes.filter((x) => x !== k);
        saveSettings(); refreshSceneKeys();
        notify(`已删除关键词「${k}」`);
        renderPanel(); apply();
      };
    });
    body.querySelectorAll("[data-sel]").forEach((el) => {
      el.onclick = () => {
        const [kind, op] = el.dataset.sel.split(":");
        const visible = kind === "genre" ? genreList.map(([g]) => g) : kind === "mood" ? moods.map(([m]) => m) : kind === "inst" ? fac.instruments.map(([m]) => m) : fac.scenes.map(([m]) => m);
        if (kind === "genre") {
          if (op === "all") { f.genres = [...new Set([...f.genres, ...visible])]; f.genresExclude = f.genresExclude.filter((g) => !visible.includes(g)); }
          else { f.genres = f.genres.filter((g) => !visible.includes(g)); f.genresExclude = f.genresExclude.filter((g) => !visible.includes(g)); }
        } else if (kind === "inst") f.instruments = op === "all" ? visible : [];
        else {
          const key = kind === "mood" ? "moods" : "scenes";
          f[key] = f[key] || [];
          f[key] = op === "all" ? [...new Set([...f[key], ...visible])] : f[key].filter((m) => !visible.includes(m));
        }
        renderPanel(); apply();
      };
    });
    body.querySelector('[data-a="bgstop"]')?.addEventListener("click", () => { if (job) job.cancelled = true; });
    body.querySelectorAll("[data-src]").forEach((el) => {
      el.onclick = () => {
        const k = el.dataset.src;
        const avail = GENRE_SOURCES.map(([x]) => x).filter((x) => a.records.some((r) => r.genreSrc?.[x]));
        let sel = Array.isArray(settings.genreSources) && settings.genreSources.length ? [...settings.genreSources] : [...avail];
        if (k === "__all") sel = null;
        else if (sel.includes(k)) {
          sel = sel.filter((x) => x !== k);
          if (!sel.some((x) => avail.includes(x))) { notify("至少要留一个来源", true); return; }
        } else sel.push(k);
        if (sel && avail.every((x) => sel.includes(x))) sel = null;
        settings.genreSources = sel;
        saveSettings();
        for (const an of analyses.values()) { an.records.forEach(recomputeGenres); an.facets = facetsOf(an.records); }
        renderPanel(); apply();
      };
    });
    body.querySelectorAll("[data-msrc]").forEach((el) => {
      el.onclick = () => {
        const k = el.dataset.msrc;
        const avail = MOOD_SOURCES.map(([x]) => x).filter((x) => a.records.some((r) => r.moodsBy?.[x]?.length));
        let sel = Array.isArray(settings.moodSources) && settings.moodSources.length ? [...settings.moodSources] : [...avail];
        if (sel.includes(k)) {
          sel = sel.filter((x) => x !== k);
          if (!sel.some((x) => avail.includes(x))) { notify("至少要留一个来源", true); return; }
        } else sel.push(k);
        if (avail.every((x) => sel.includes(x))) sel = null;
        settings.moodSources = sel;
        saveSettings();
        for (const an of analyses.values()) { an.records.forEach(recomputeMoods); an.facets = facetsOf(an.records); }
        const keep = new Set(facetsOf(a.records).moods.map(([m]) => m));
        f.moods = f.moods.filter((m) => keep.has(m));
        renderPanel(); apply();
      };
    });
    const clearAi = body.querySelector('[data-a="clearai"]');
    if (clearAi) clearAi.onclick = () => { f.aiPicked = null; f.aiLabel = ""; renderPanel(); apply(); };
    foot.querySelector('[data-a="playf"]').onclick = async () => { applyCurrent(uri); await sleep(50); playFiltered(uri, false); };
    foot.querySelector('[data-a="shuf"]').onclick = async () => { applyCurrent(uri); await sleep(50); playFiltered(uri, true); };
    foot.querySelector('[data-a="reset"]').onclick = () => { filters.set(uri, emptyFilter()); clearViewFilter(uri); renderPanel(); };
    foot.querySelector('[data-a="re"]').onclick = () => { if (job) { notify("正在分析中，请稍等"); return; } analyses.delete(uri); startAnalysis(uri); };
  }

  function applyCurrent(uri) {
    const a = analyses.get(uri);
    const f = filters.get(uri);
    if (!a || !f) return;
    if (!isActive(f)) { clearViewFilter(uri); return; }
    const set = new Set(a.records.filter((r) => matches(r, f)).map((r) => r.uri));
    applyViewFilter(uri, set, "");
  }

  function renderAI(body, foot, uri, a) {
    const hasKey = !!settings.aiKey;
    body.innerHTML = `
      ${hasKey ? "" : `<p class="aif-warn">还没填 AI 的 API Key，请先去「设置」填写（支持 Gemini、Claude、DeepSeek/OpenAI 兼容接口）。</p>`}
      <div class="aif-sec"><label>用一句话描述你想要的歌</label>
        <textarea class="aif-in w" data-a="q" placeholder="例如：适合深夜开车的暗一点的 melodic techno，120 到 125 BPM，2024 年以后的，不要人声">${esc(ui.q)}</textarea></div>
      <label class="aif-chk"><input type="checkbox" data-a="pick" ${ui.pick ? "checked" : ""}>让 AI 逐首判断（更懂「感觉」类需求，但更慢、更费 token）</label>
      <p class="aif-note">默认做法：AI 先把你的话翻译成筛选条件（风格、BPM、能量、年份…），在本地筛，很快也很省。
      遇到「像某首歌」「下雨天」这类条件表达不了的需求，会自动在条件筛完的结果里再让 AI 逐首挑一遍。结果会填进「筛选」页，你可以继续微调。</p>
      <div class="aif-sec" data-a="out"></div>`;
    foot.innerHTML = `<button class="aif-go" data-a="go" ${hasKey ? "" : "disabled"}>AI 筛选</button>`;
    const q = body.querySelector('[data-a="q"]');
    const pickBox = body.querySelector('[data-a="pick"]');
    q.oninput = () => (ui.q = q.value);
    pickBox.onchange = () => (ui.pick = pickBox.checked);
    foot.querySelector('[data-a="go"]').onclick = async () => {
      const query = q.value.trim();
      if (!query) return;
      const out = body.querySelector('[data-a="out"]');
      const btn = foot.querySelector('[data-a="go"]');
      btn.disabled = true;
      out.innerHTML = `<p class="aif-note">AI 正在理解你的需求…</p>`;
      const cancel = { cancelled: false };
      try {
        const { filter, needPick, explain } = await nlToFilter(query, a.facets);
        let pool2 = a.records.filter((r) => matches(r, filter));
        if (!isActive(filter)) pool2 = a.records;
        if (needPick || pickBox.checked) {
          if (pool2.length > 1500) {
            out.innerHTML = `<p class="aif-warn">条件筛完还有 ${pool2.length} 首，逐首判断只取前 1500 首。</p>`;
            pool2 = pool2.slice(0, 1500);
          }
          const picked = await aiPick(query, pool2, (m) => { out.innerHTML = `<p class="aif-note">${esc(m)}</p>`; }, () => cancel.cancelled);
          filter.aiPicked = picked;
          filter.aiLabel = query;
        }
        filters.set(uri, filter);
        applyCurrent(uri);
        const n = a.records.filter((r) => matches(r, filter)).length;
        notify(`AI 筛选完成：${n} 首`);
        panelTab = "filter";
        renderPanel();
        if (explain) notify("AI：" + explain);
      } catch (e) {
        WARN(e);
        out.innerHTML = `<p class="aif-warn">AI 调用失败：${esc(e.message)}${e.body ? `<br><small>${esc(String(e.body).slice(0, 300))}</small>` : ""}</p>`;
      } finally {
        if (btn.isConnected) btn.disabled = false;
      }
    };
  }

  /* ---------- 听歌标签页 ---------- */
  const nowTag = { uri: null, tags: null, status: "", error: "" };
  const prodState = { uri: null, busy: false, step: "", error: "", result: null };
  let tagJob = null; // { cancelled, done, total }

  // 点了去 Splice 搜的音色 / 风格；没有英文搜索词就只显示，不能点
  const spliceTag = (label, q, cls) => (q
    ? `<a class="${cls} aif-snd" target="_blank" rel="noopener" href="${esc(spliceLink(q))}" title="在 Splice 搜 ${esc(q)}">${esc(label)}<i>↗</i></a>`
    : `<span class="${cls}">${esc(label)}</span>`);
  function tagCard(tags) {
    if (!tags) return "";
    const chips = (arr, cls = "") => (arr || []).map((t) => `<span class="aif-chip ${cls}">${esc(t)}</span>`).join("");
    return `
      ${tags.vibe ? `<p class="aif-vibe">“${esc(tags.vibe)}”</p>` : ""}
      ${tags.moods?.length ? `<div class="aif-lbl">情绪</div><div class="aif-chips" style="margin-bottom:8px">${chips(tags.moods, "inc")}</div>` : ""}
      ${tags.scenes?.length ? `<div class="aif-lbl">场景</div><div class="aif-chips" style="margin-bottom:8px">${chips(tags.scenes, "inc")}</div>` : ""}
      ${tags.genres?.length ? `<div class="aif-lbl">风格</div><div class="aif-chips" style="margin-bottom:8px">${tags.genres.map((g) => spliceTag(g, g, "aif-chip")).join("")}</div>` : ""}
      ${(() => { const snd = soundsOf(tags); return snd.length ? `<div class="aif-lbl">音色 / 乐器</div>${snd.map(([role, l]) => `<div class="aif-sgroup"><span class="aif-sgname">${role}</span><div class="aif-chips">${l.map((o) => spliceTag(o.full, spliceQuery(o), "aif-chip")).join("")}</div></div>`).join("")}` : ""; })()}
      <p class="aif-note">${esc([tags.vocal, tags.energy != null ? `能量 ${tags.energy}` : "", TAG_SRC_LABEL[tags.src] || "", tags.by || ""].filter(Boolean).join(" · "))}
        ${tags.youtube ? ` · <a href="${esc(tags.youtube)}" style="color:#1ed760">YouTube 来源</a>` : ""}
        ${tags.matched ? `<br>本地歌曲，借用了 Spotify 上「${esc(tags.matched.name)} — ${esc(tags.matched.artists)}」的试听片段` : ""}</p>`;
  }

  async function refreshNowTag() {
    const item = Spicetify.Player?.data?.item;
    const uri = item?.uri;
    if (!isTaggable(uri)) { Object.assign(nowTag, { uri: uri || null, tags: null, status: "", error: "" }); return; }
    if (nowTag.uri !== uri) {
      Object.assign(nowTag, { uri, tags: null, status: "", error: "", skipped: false, pendingUntil: 0 });
      nowTag.tags = (await dbGetMany("tags", [tagKeyOf(uri)])).get(tagKeyOf(uri)) || null;
    }
  }
  async function runNowTag(force) {
    await refreshNowTag();
    if (!nowTag.uri || nowTag.status === "busy") return;
    const uri = nowTag.uri;
    nowTag.status = "busy"; nowTag.error = "";
    rerenderTagTab();
    try {
      const t = await tagTrack(uri, { force, onStep: (m) => { if (nowTag.uri === uri) { nowTag.step = m; rerenderTagTab(); } } });
      if (nowTag.uri === uri) nowTag.tags = t;
      return t;
    } catch (e) {
      if (nowTag.uri === uri) nowTag.error = e.message;
      throw e;
    } finally {
      if (nowTag.uri === uri) nowTag.status = "";
      rerenderTagTab();
    }
  }
  function rerenderTagTab() { renderNowBar(); if (panel.isConnected && panelTab === "tag") renderPanel(); }

  /* ---------- 播放栏上方的标签条 ---------- */
  const nowBar = document.createElement("div");
  nowBar.className = "aif-nowbar";
  nowBar.title = "点一下打开「正在听」";
  nowBar.addEventListener("click", (e) => {
    if (e.target.closest("a")) return; // 点音色或风格 = 去 Splice 搜，不打开面板
    if (e.target.closest("[data-x]")) { nowBarHiddenFor = Spicetify.Player?.data?.item?.uri || null; renderNowBar(); notify("这首歌先不显示标签条，换歌后会自动出现。想彻底关掉去「正在听」页取消勾选"); return; }
    if (e.target.closest("[data-fold]")) { settings.nowBarFull = !settings.nowBarFull; saveSettings(); renderNowBar(); return; }
    if (e.target.closest("[data-go]")) { clearTimeout(autoTimer); nowTag.pendingUntil = 0; runNowTag(!!nowTag.tags).catch(() => {}); return; }
    panelTab = "tag";
    if (!panel.isConnected) openPanel(); else renderPanel();
  });
  let nowBarHiddenFor = null;
  function positionNowBar() {
    if (!nowBar.isConnected) return;
    // 只找真正的播放栏（不要用通用的 footer，页面内容里也有 footer，会把标签条推到屏幕外）
    const w = document.querySelector('.main-nowPlayingBar-left [data-testid="now-playing-widget"], .main-nowPlayingWidget-nowPlaying, [data-testid="now-playing-widget"]');
    const bar = w?.closest('.Root__now-playing-bar, [data-testid="now-playing-bar"], .main-nowPlayingBar-nowPlayingBar, footer') || document.querySelector('.Root__now-playing-bar, [data-testid="now-playing-bar"]');
    const vh = window.innerHeight;
    let left = 16, bottom = 100;
    const br = bar?.getBoundingClientRect(), wr = (w || bar)?.getBoundingClientRect();
    if (br && br.height > 0 && br.top > vh * 0.5 && br.top < vh) { bottom = vh - br.top + 8; left = Math.max(8, wr?.left || 16); }
    else if (wr && wr.height > 0 && wr.top > vh * 0.5 && wr.top < vh) { bottom = vh - wr.top + 8; left = Math.max(8, wr.left); }
    nowBar.style.left = `${left}px`;
    nowBar.style.bottom = `${bottom}px`;
    nowBar.style.display = "";
  }
  function renderNowBar() {
    const uri = Spicetify.Player?.data?.item?.uri;
    if (!settings.showNowBar || !isTaggable(uri) || nowBarHiddenFor === uri) { nowBar.remove(); return; }
    const mine = nowTag.uri === uri;
    const t = mine ? nowTag.tags : null;
    let html = "";
    if (mine && nowTag.status === "busy") html = `<span class="aif-nb-vibe aif-nb-dim">${esc(nowTag.step || "AI 正在听这首歌…")}</span>`;
    else if (t) {
      const chip = (c, gray) => `<span class="aif-nb-chip${gray ? " g" : ""}">${esc(c)}</span>`;
      if (settings.nowBarFull) {
        const row = (k, arr, gray) => (arr && arr.length ? `<div class="aif-nb-row"><span class="aif-nb-k">${k}</span><span class="aif-nb-chips">${arr.map((c) => chip(c, gray)).join("")}</span></div>` : "");
        const snd = soundsOf(t);
        const spliceChip = (label, q) => spliceTag(label, q, "aif-nb-chip g");
        html = `${t.vibe ? `<div class="aif-nb-vibe">“${esc(t.vibe)}”</div>` : ""}
          ${row("情绪", t.moods)}${row("场景", t.scenes)}${t.genres?.length ? `<div class="aif-nb-row"><span class="aif-nb-k">风格</span><span class="aif-nb-chips">${t.genres.map((g) => spliceChip(g, g)).join("")}</span></div>` : ""}${snd.length ? `<div class="aif-nb-row"><span class="aif-nb-k">音色</span><div class="aif-nb-roles">${snd.map(([role, l]) => `<div class="aif-nb-row"><span class="aif-nb-role">${role}</span><span class="aif-nb-chips">${l.map((o) => spliceChip(o.full, spliceQuery(o))).join("")}</span></div>`).join("")}</div></div>` : ""}`;
      } else {
        const chips = [...(t.moods || []).slice(0, 3), ...(t.scenes || []).slice(0, 2)];
        html = `${t.vibe ? `<div class="aif-nb-vibe">${esc(t.vibe)}</div>` : ""}<span class="aif-nb-chips">${chips.map((c) => chip(c)).join("")}</span>`;
      }
    } else if (mine && nowTag.error) {
      html = `<span class="aif-nb-vibe aif-nb-dim" data-go>打标签失败：${esc(String(nowTag.error).slice(0, 60))} · 点这里重试</span>`;
    } else if (!tagReady()) {
      html = `<span class="aif-nb-vibe aif-nb-dim">这首还没有 AI 标签 · 先在「设置」里填打标签用的 API Key</span>`;
    } else if (mine && nowTag.pendingUntil && settings.autoTagPlaying) {
      html = `<span class="aif-nb-vibe aif-nb-dim" data-go>这首还没有 AI 标签 · 播放 ${settings.autoTagAfterSec} 秒后自动分析，或点这里马上分析</span>`;
    } else {
      html = `<span class="aif-nb-vibe aif-nb-dim" data-go>这首还没有 AI 标签${mine && nowTag.skipped ? "（没收藏，不自动分析）" : ""} · 点这里分析</span>`;
    }
    nowBar.classList.toggle("full", !!(t && settings.nowBarFull));
    nowBar.innerHTML = `${html}<span class="aif-nb-btns">${t ? `<span class="aif-nb-x" data-fold title="${settings.nowBarFull ? "收起" : "展开"}">${settings.nowBarFull ? "−" : "+"}</span>` : ""}<span class="aif-nb-x" data-x title="隐藏">×</span></span>`;
    if (!nowBar.isConnected) document.body.appendChild(nowBar);
    positionNowBar();
  }
  window.addEventListener("resize", positionNowBar);
  setInterval(positionNowBar, 2000);
  refreshNowTag().then(renderNowBar);

  function renderTag(body, foot, uri, a) {
    const hasKey = tagReady();
    const item = Spicetify.Player?.data?.item;
    const meta = item?.metadata || {};
    const playingName = item?.name || meta.title || "";
    const playingArtist = (item?.artists || []).map((x) => x.name).join(", ") || meta.artist_name || "";
    const img = item?.images?.[0]?.url || meta.image_url || "";
    if (isTaggable(item?.uri) && item.uri !== nowTag.uri) refreshNowTag().then(() => { if (nowTag.uri === item.uri) rerenderTagTab(); });
    const scopeList = a ? (isActive(curFilter()) ? a.records.filter((r) => matches(r, curFilter())) : a.records) : [];
    const untagged = scopeList.filter((r) => !r.aiTags);
    const curId = currentTagModelId();
    const notCurrent = scopeList.filter((r) => r.aiTags && r.aiTags.model !== curId);
    const tagged = scopeList.filter((r) => r.aiTags);
    const noRoles = tagged.filter((r) => !hasSoundRoles(r.aiTags));
    body.innerHTML = `
      ${hasKey ? "" : `<p class="aif-warn">听歌打标签需要豆包、Gemini 或 OpenAI 的 Key，请先在「设置」里填写。</p>`}
      <div class="aif-row" style="margin-bottom:10px"><span class="aif-note">打标签用</span>
        <select class="aif-in" data-a="prov">
          <option value="auto" ${settings.tagProvider === "auto" ? "selected" : ""}>自动（有豆包 Key 就用豆包）</option>
          <option value="doubao" ${settings.tagProvider === "doubao" ? "selected" : ""}>豆包</option>
          <option value="gemini" ${settings.tagProvider === "gemini" ? "selected" : ""}>Gemini</option>
          <option value="openai" ${settings.tagProvider === "openai" ? "selected" : ""}>OpenAI</option>
        </select><span class="aif-note">当前：${PROVIDER_NAME[tagProvider()]}</span></div>
      <div class="aif-sec"><span class="aif-lbl">正在播放</span>
        ${isTaggable(item?.uri) ? `<div class="aif-track" style="border:0">
          ${img ? `<img src="${esc(img.replace("spotify:image:", "https://i.scdn.co/image/"))}">` : "<img>"}
          <div class="t"><div>${esc(playingName)}</div><div class="s">${esc(playingArtist)}</div></div></div>` : `<p class="aif-note">现在没有在播放歌曲。</p>`}
        ${nowTag.status === "busy" ? `<p class="aif-note">⏳ ${esc(nowTag.step || "分析中…")}</p>` : ""}
        ${nowTag.error ? `<p class="aif-warn">分析失败：${esc(nowTag.error)}</p>` : ""}
        ${nowTag.skipped && nowTag.uri === item?.uri && !nowTag.tags ? `<p class="aif-note">这首歌没有收藏（没点赞、也不在你的歌单里），所以没有自动分析。想要的话点下面的「分析这首」。</p>` : ""}
        ${tagCard(nowTag.uri === item?.uri ? nowTag.tags : null)}
      </div>
      ${isTrackUri(item?.uri) ? `<div class="aif-sec"><span class="aif-lbl">模型对比测试</span>
        <p class="aif-note">用这首歌的同一段试听，让几个模型同时判断，结果并排显示，帮你选最准的模型。</p>
        <button class="aif-ghost" data-a="cmp">打开对比测试</button></div>` : ""}
      <div class="aif-sec"><span class="aif-lbl">批量打标签</span>
        ${a ? `<p class="aif-note">${isActive(curFilter()) ? "当前筛选结果" : "整个歌单"}里还有 <b>${untagged.length}</b> 首没有 AI 标签。
          每首调用 1 次 AI（${PROVIDER_NAME[tagProvider()]}），会一首一首慢慢来，遇到频率限制会自动等待。</p>
          ${tagJob ? `<p>${tagJob.done}/${tagJob.total} ${esc(tagJob.msg || "")}</p><div class="aif-prog"><i style="width:${Math.round((tagJob.done / Math.max(tagJob.total, 1)) * 100)}%"></i></div>` : ""}
          ${!tagJob && tagged.length ? `<div class="aif-lbl" style="margin-top:8px">重新打标签（会覆盖旧标签，按次数收费）</div>
            <div class="aif-row">
              ${noRoles.length ? `<button class="aif-ghost" data-a="retagRoles" ${!hasKey ? "disabled" : ""}>${ui.retagConfirm === "roles" ? `确定重打 ${noRoles.length} 首？` : `只重打没听过编曲角色的（${noRoles.length}）`}</button>` : ""}
              <button class="aif-ghost" data-a="retagOther" ${!hasKey || !notCurrent.length ? "disabled" : ""}>${ui.retagConfirm === "other" ? `确定重打 ${notCurrent.length} 首？` : `只重打不是当前模型打的（${notCurrent.length}）`}</button>
              <button class="aif-ghost" data-a="retagAll" ${!hasKey ? "disabled" : ""}>${ui.retagConfirm === "all" ? `确定全部重打 ${tagged.length} 首？` : `全部重打（${tagged.length}）`}</button>
            </div>
            ${noRoles.length ? `<p class="aif-note">旧标签的音色是按乐器名归到 Drums / Bass / Vocal / Melody 的，重打后由 AI 听它在歌里的实际作用来分。</p>` : ""}
            <p class="aif-note">当前模型：${esc(curId.replace(":", " · "))}。点一下会让你再确认一次。中途可以停止，下次接着打。</p>` : ""}`
          : `<p class="aif-note">打开一个歌单并分析后，可以在这里批量打标签。</p>`}
      </div>
      <div class="aif-sec"><span class="aif-lbl">音色乐器分析</span>
        <div class="aif-row" style="margin-bottom:6px"><span class="aif-note">用</span>
          <select class="aif-in" data-a="prodprov">${[
            ["doubao", `豆包 · ${prodDoubaoModel()}`],
            ["openai:", `OpenAI · ${prodOpenaiModel()} · 中等思考（默认）`],
            ["openai:low", `OpenAI · ${prodOpenaiModel()} · 少量思考`],
            ["openai:high", `OpenAI · ${prodOpenaiModel()} · 深度思考`],
            ["gemini", `Gemini · ${prodGeminiModel()}`],
          ].map(([v, l]) => { const cur = prodProvider() === "openai" ? `openai:${settings.openaiProdEffort || ""}` : prodProvider(); return `<option value="${v}" ${cur === v ? "selected" : ""}>${esc(l)}</option>`; }).join("")}</select></div>
        ${prodReady() ? "" : `<p class="aif-note">在「设置」里填 ${PROD_NAMES[prodProvider()]} 的 API Key 后可用。</p>`}
        ${isTrackUri(item?.uri) ? `<button class="aif-ghost" data-a="prod" ${!prodReady() || prodState.busy ? "disabled" : ""}>${prodState.uri === item?.uri && prodState.result ? "重新分析" : "分析这首歌的音色乐器"}</button>` : ""}
        ${prodState.uri === item?.uri && prodState.busy ? `<p class="aif-note">⏳ ${esc(prodState.step || "分析中…")}</p>` : ""}
        ${prodState.uri === item?.uri && prodState.error ? `<p class="aif-warn">${esc(prodState.error)}</p>` : ""}
        ${prodState.uri === item?.uri && prodState.result ? `<div class="aif-md">${mdToHtml(prodState.result.text)}</div>
          <p class="aif-note">${prodState.result.heard ? "听了 30 秒试听片段" : "没有音频，按歌曲数据推测"} · ${esc(prodState.result.model)}
          <button class="aif-ghost" data-a="copyprod" style="padding:2px 10px;font-size:11px;margin-left:6px">复制</button></p>` : ""}
        ${isTaggable(item?.uri) ? `<p class="aif-note" style="margin-top:10px">想单独听每种乐器？用你本地音乐里的同一首歌，在网页里拆成鼓、贝斯、人声、吉他、钢琴、其他。<br>
          <a class="aif-ghost" data-a="stems" target="_blank" rel="noopener" style="display:inline-block;margin-top:6px;text-decoration:none" href="${esc(stemsLink(playingName, playingArtist, prodState.uri === item.uri ? prodState.result?.text : "", isTrackUri(item.uri) ? item.uri : (nowTag.uri === item.uri && nowTag.tags?.matched?.uri) || ""))}">拆开听每种乐器 ↗</a></p>` : ""}
      </div>
      <label class="aif-chk"><input type="checkbox" data-a="auto" ${settings.autoTagPlaying ? "checked" : ""}>听歌时自动打标签（播放超过 ${settings.autoTagAfterSec} 秒才分析，跳过的歌不算）</label>
      <label class="aif-chk"><input type="checkbox" data-a="onlysaved" ${settings.autoTagOnlySaved ? "checked" : ""}>只自动分析已收藏的歌（点赞过，或在你的歌单里）</label>
      <label class="aif-chk"><input type="checkbox" data-a="nowbar" ${settings.showNowBar ? "checked" : ""}>在播放栏上方固定显示标签</label>
      <label class="aif-chk"><input type="checkbox" data-a="nowbarfull" ${settings.nowBarFull ? "checked" : ""}>标签条显示完整内容（情绪 / 场景 / 风格 / 音色）</label>`;
    if (isTrackUri(item?.uri) && prodState.uri !== item.uri && !prodState.busy) {
      prodState.uri = item.uri; prodState.result = null; prodState.error = "";
      dbGetMany("tags", [`prod:${idOf(item.uri)}`]).then((m) => {
        const c = m.get(`prod:${idOf(item.uri)}`);
        if (c?.v === PROD_VER && prodState.uri === item.uri) { prodState.result = c; rerenderTagTab(); }
      });
    }
    foot.innerHTML = `
      <button class="aif-go" data-a="now" ${!hasKey || !isTaggable(item?.uri) || nowTag.status === "busy" ? "disabled" : ""}>${nowTag.tags && nowTag.uri === item?.uri ? "重新分析这首" : "分析这首"}</button>
      ${a ? (tagJob ? `<button class="aif-ghost" data-a="stop">停止批量</button>` : `<button class="aif-ghost" data-a="batch" ${!hasKey || !untagged.length ? "disabled" : ""}>批量打标签（${untagged.length}）</button>`) : ""}`;
    body.querySelector('[data-a="auto"]').onchange = (e) => { settings.autoTagPlaying = e.target.checked; saveSettings(); };
    body.querySelector('[data-a="prov"]').onchange = (e) => { settings.tagProvider = e.target.value; saveSettings(); renderPanel(); };
    body.querySelector('[data-a="onlysaved"]')?.addEventListener("change", (e) => { settings.autoTagOnlySaved = e.target.checked; saveSettings(); });
    body.querySelector('[data-a="nowbarfull"]')?.addEventListener("change", (e) => { settings.nowBarFull = e.target.checked; saveSettings(); renderNowBar(); });
    body.querySelector('[data-a="nowbar"]')?.addEventListener("change", (e) => { settings.showNowBar = e.target.checked; saveSettings(); renderNowBar(); });
    foot.querySelector('[data-a="now"]').onclick = () => runNowTag(!!(nowTag.tags && nowTag.uri === item?.uri)).catch(() => {});
    body.querySelector('[data-a="prodprov"]')?.addEventListener("change", (e) => {
      const [p, eff] = e.target.value.split(":");
      settings.prodProvider = p;
      if (p === "openai") settings.openaiProdEffort = eff || "";
      saveSettings(); renderPanel();
    });
    body.querySelector('[data-a="prod"]')?.addEventListener("click", async () => {
      const u = item.uri;
      Object.assign(prodState, { uri: u, busy: true, error: "", step: "" });
      rerenderTagTab();
      try {
        prodState.result = await produceAnalysis(u, { force: !!prodState.result, onStep: (m) => { if (prodState.uri === u) { prodState.step = m; rerenderTagTab(); } } });
      } catch (e) {
        WARN("音色乐器分析失败", e);
        if (prodState.uri === u) prodState.error = friendlyProdError(e);
      } finally {
        if (prodState.uri === u) prodState.busy = false;
        rerenderTagTab();
      }
    });
    body.querySelector('[data-a="cmp"]')?.addEventListener("click", () => openCompare(item.uri, playingName, playingArtist));
    body.querySelector('[data-a="copyprod"]')?.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(prodState.result.text); notify("已复制"); }
      catch (_) { try { Spicetify.Platform.ClipboardAPI.copy(prodState.result.text); notify("已复制"); } catch (e) { notify("复制失败", true); } }
    });
    foot.querySelector('[data-a="stop"]')?.addEventListener("click", () => { if (tagJob) tagJob.cancelled = true; });
    foot.querySelector('[data-a="batch"]')?.addEventListener("click", () => runBatchTag(uri, untagged));
    const confirmRetag = (key, list) => {
      if (ui.retagConfirm !== key) { ui.retagConfirm = key; renderPanel(); setTimeout(() => { if (ui.retagConfirm === key) { ui.retagConfirm = null; rerenderTagTab(); } }, 6000); return; }
      ui.retagConfirm = null;
      runBatchTag(uri, list, true);
    };
    body.querySelector('[data-a="retagRoles"]')?.addEventListener("click", () => confirmRetag("roles", noRoles));
    body.querySelector('[data-a="retagOther"]')?.addEventListener("click", () => confirmRetag("other", notCurrent));
    body.querySelector('[data-a="retagAll"]')?.addEventListener("click", () => confirmRetag("all", tagged));
  }

  async function runBatchTag(uri, list, force = false) {
    if (tagJob) return;
    tagJob = { cancelled: false, done: 0, total: list.length, msg: "" };
    const job = tagJob;
    rerenderTagTab();
    let fails = 0, rateWaits = 0;
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      if (job.cancelled) break;
      job.msg = `${r.name}`;
      rerenderTagTab();
      try { await tagTrack(r.uri, { force }); fails = 0; rateWaits = 0; }
      catch (e) {
        WARN("打标签失败", r.name, e);
        if (isDoubaoQuotaStop(e.code)) { notify("批量打标签停止：" + e.message, true); job.stopReason = e.message; break; }
        if (e.status === 429 || e.status === 503) {
          rateWaits++;
          const wait = Math.min(300, 20 * 2 ** Math.min(rateWaits - 1, 4)); // 20s, 40s, 80s, 160s, 300s
          job.msg = `${e.status === 429 ? "触发频率限制" : "服务器太忙"}（${e.code || e.status}），等 ${wait} 秒…`;
          rerenderTagTab();
          await sleep(wait * 1000);
          if (rateWaits >= 6) { notify("一直被限流，批量打标签先停下，过一阵再继续：" + e.message, true); break; }
          i--; // 等完重试这一首
          continue;
        }
        if (e.status === 400 || e.status === 401 || e.status === 403 || e.status === 404 || ++fails >= 5) { notify("批量打标签停止：" + e.message, true); break; }
      }
      job.done++;
      await sleep(1500);
    }
    tagJob = null;
    if (viewFilters.has(uri)) applyCurrent(uri);
    notify(`批量打标签结束：${job.done}/${job.total}`);
    if (panel.isConnected) renderPanel();
  }

  // 这首歌收藏了吗：点赞过，或者在你资料库里的任意歌单里
  let plIndex = { set: null, ts: 0, building: null };
  async function myPlaylistIndex() {
    if (plIndex.set && Date.now() - plIndex.ts < 30 * 60 * 1000) return plIndex.set;
    if (plIndex.building) return plIndex.building;
    plIndex.building = (async () => {
      const set = new Set();
      try {
        const root = await Platform.RootlistAPI.getContents();
        const pls = [];
        const walk = (arr) => { for (const it of arr || []) { if (it?.type === "folder") walk(it.items); else if (it?.uri && /playlist/.test(it.uri)) pls.push(it.uri); } };
        walk(root?.items);
        await pool(pls, 4, async (u) => { for (const t of await fetchAllRaw(u)) if (t?.uri) set.add(t.uri); });
      } catch (e) { WARN("读取你的歌单列表失败", e); }
      plIndex = { set, ts: Date.now(), building: null };
      return set;
    })();
    return plIndex.building;
  }
  try { PlaylistAPI.getEvents?.()?.addListener?.("operation", () => { plIndex.ts = 0; }); } catch (_) {}
  async function isSavedTrack(uri) {
    try {
      const r = await Platform.LibraryAPI.contains(uri);
      if (Array.isArray(r) ? r[0] : r) return true;
    } catch (_) {}
    for (const a of analyses.values()) if (a.records.some((x) => x.uri === uri)) return true;
    return (await myPlaylistIndex()).has(uri);
  }

  // 听歌时自动分析
  let autoTimer = null;
  function onSongChange() {
    clearTimeout(autoTimer);
    const uri = Spicetify.Player?.data?.item?.uri;
    const willAuto = settings.autoTagPlaying && tagReady() && isTaggable(uri);
    refreshNowTag().then(() => { if (willAuto && nowTag.uri === uri && !nowTag.tags) nowTag.pendingUntil = Date.now() + settings.autoTagAfterSec * 1000; rerenderTagTab(); });
    renderNowBar();
    if (!willAuto) return;
    autoTimer = setTimeout(async () => {
      if (nowTag.uri === uri) nowTag.pendingUntil = 0;
      if (Spicetify.Player?.data?.item?.uri !== uri) return;
      const cached = (await dbGetMany("tags", [tagKeyOf(uri)])).get(tagKeyOf(uri));
      if (cached) return;
      if (settings.autoTagOnlySaved && !isLocalUri(uri) && !(await isSavedTrack(uri))) {
        if (nowTag.uri === uri) { nowTag.skipped = true; }
        rerenderTagTab();
        return;
      }
      try {
        const t = await runNowTag(false);
        if (t && !settings.showNowBar) notify(`${t.vibe || ""}  ${[...(t.moods || []).slice(0, 3), ...(t.scenes || []).slice(0, 2)].join(" · ")}`);
      } catch (e) { WARN("自动打标签失败", e); }
    }, Math.max(3, settings.autoTagAfterSec) * 1000);
  }
  try { Spicetify.Player.addEventListener("songchange", onSongChange); } catch (_) {}

  // 右键菜单：AI 分析标签
  try {
    if (Spicetify.ContextMenu?.Item) {
      new Spicetify.ContextMenu.Item(
        "AI 听歌打标签",
        async (uris) => {
          const list = uris.filter(isTaggable);
          notify(`开始分析 ${list.length} 首…`);
          let ok = 0;
          for (const u of list) {
            try {
              const t = await tagTrack(u, { force: list.length === 1 });
              ok++;
              if (list.length === 1) notify(`${t.vibe || ""}  ${[...(t.moods || []).slice(0, 3), ...(t.scenes || []).slice(0, 2)].join(" · ")}`);
            } catch (e) { notify("分析失败：" + e.message, true); if (e.status && e.status !== 429) break; }
          }
          if (list.length > 1) notify(`分析完成 ${ok}/${list.length} 首`);
          rerenderTagTab();
        },
        (uris) => uris.length > 0 && uris.every(isTaggable),
      ).register();
      new Spicetify.ContextMenu.Item(
        "AI 音色乐器分析",
        async (uris) => {
          const u = uris[0];
          panelTab = "tag";
          if (!panel.isConnected) openPanel();
          notify(`${PROD_NAMES[prodProvider()]}分析中，结果会显示在「正在听」页（需要这首歌正在播放才会显示在面板里）`);
          try {
            const r = await produceAnalysis(u, { force: false });
            if (Spicetify.Player?.data?.item?.uri === u) { prodState.uri = u; prodState.result = r; }
            rerenderTagTab();
            notify("音色乐器分析完成");
          } catch (e) { notify(friendlyProdError(e), true); }
        },
        (uris) => uris.length === 1 && isTrackUri(uris[0]) && prodReady(),
      ).register();
    }
  } catch (e) { WARN("右键菜单注册失败", e); }

  /* ---------- 模型对比测试 ---------- */
  const PRICES = { // 元 / 百万 token：非音频输入、音频输入、输出
    [DOUBAO_LITE]: { in: 0.8, audio: 12, out: 2.7 },
    [DOUBAO_T22]: { in: 3, audio: 45, out: 15 },
  };
  const CMP_CONFIGS = () => [
    { id: "lite-off", label: "豆包 2.1 Lite · 不思考", prov: "doubao", model: DOUBAO_LITE, noThinking: true, def: true },
    { id: "lite-on", label: "豆包 2.1 Lite · 思考", prov: "doubao", model: DOUBAO_LITE, effort: "" },
    { id: "t22-off", label: "豆包 2.2 Turbo · 不思考", prov: "doubao", model: DOUBAO_T22, noThinking: true, def: true },
    { id: "t22-low", label: "豆包 2.2 Turbo · 少量思考", prov: "doubao", model: DOUBAO_T22, effort: "low" },
    { id: "t22-high", label: "豆包 2.2 Turbo · 深度思考", prov: "doubao", model: DOUBAO_T22, effort: "high", def: true },
    { id: "oa-astra", label: "OpenAI GPT-6.3 Astra · 中等思考（默认）", prov: "openai", model: OPENAI_AUDIO_DEFAULT },
    { id: "oa-astra-low", label: "OpenAI GPT-6.3 Astra · 少量思考", prov: "openai", model: OPENAI_AUDIO_DEFAULT, effort: "low" },
    { id: "gem-38", label: "Gemini 3.8 Flash", prov: "gemini", model: "gemini-3.8-flash", onlyTag: true },
    { id: "gem-35l", label: "Gemini 3.5 Flash-Lite（最快）", prov: "gemini", model: "gemini-3.5-flash-lite", onlyTag: true },
    { id: "gem-4", label: "Gemini 4 Argon（最强）", prov: "gemini", model: "gemini-4-argon", onlyTag: true },
    { id: "gem-36", label: "Gemini 3.6 Flash", prov: "gemini", model: "gemini-3.6-flash", onlyTag: true },
  ];
  async function buildTrackContext(uri) {
    const id = idOf(uri);
    const info = (await fetchTrackInfo(id)) || {};
    const rec = findRecord(uri);
    const f = rec?.f || (await fetchSpotifyFeatures(id));
    const base = [
      `歌曲：${info.name || rec?.name || ""} — ${(info.artists || []).join(", ") || rec?.artists?.map((a) => a.name).join(", ") || ""}`,
      info.album ? `专辑：${info.album}${info.year ? `（${info.year}）` : ""}` : "",
      rec?.genres?.length ? `已知风格标签：${rec.genres.slice(0, 6).join(", ")}` : "",
    ].filter(Boolean).join("\n");
    const ctx = [
      `歌曲：${info.name || rec?.name || ""} — ${(info.artists || []).join(", ") || rec?.artists?.map((a) => a.name).join(", ") || ""}`,
      info.album ? `专辑：${info.album}${info.year ? `（${info.year}）` : ""}` : "",
      f?.tempo ? `Spotify 音频数据：BPM ${f.tempo}，调性 ${f.key >= 0 ? PITCH[f.key] + (f.mode === 1 ? " 大调" : " 小调") : "未知"}，能量 ${f.energy}，舞动性 ${f.dance}，情绪值 ${f.valence}，原声度 ${f.acoustic}` : "",
      rec?.genres?.length ? `已知风格标签：${rec.genres.slice(0, 6).join(", ")}` : "",
    ].filter(Boolean).join("\n");
    const purl = info.previewUrl || (await previewFromEmbed(id));
    const b64 = purl ? await fetchAudioBase64(purl) : null;
    const tl = tagFeatLine(f, !!b64);
    return { ctx, b64, tagCtx: tl ? `${base}\n${tl}` : base };
  }
  const cmpState = { uri: null, task: "tag", running: false, results: [], picked: null };
  const cmpModal = document.createElement("div");
  cmpModal.className = "aif-modal";
  function openCompare(uri, name, artist) {
    if (cmpState.uri !== uri) Object.assign(cmpState, { uri, results: [], running: false, name, artist });
    if (!cmpState.picked) cmpState.picked = new Set(CMP_CONFIGS().filter((c) => c.def).map((c) => c.id));
    document.body.appendChild(cmpModal);
    renderCompare();
  }
  function usageText(u, model) {
    if (!u || u.input == null) return "";
    const p = PRICES[model];
    const cost = p ? ((u.input * p.audio + (u.output || 0) * p.out) / 1e6) : null;
    return `输入 ${u.input} · 输出 ${u.output}${u.reasoning ? `（思考 ${u.reasoning}）` : ""} token${cost != null ? ` · 最多约 ${cost.toFixed(4)} 元` : ""}`;
  }
  function renderCompare() {
    const confs = CMP_CONFIGS().filter((c) => !(cmpState.task === "prod" && c.onlyTag));
    const hasDoubao = !!settings.doubaoKey.trim(), hasGemini = !!geminiAudioKey();
    cmpModal.innerHTML = `
      <div class="aif-mbox">
        <div class="aif-head"><h3>模型对比测试 · ${esc(cmpState.name || "")} <span class="aif-note">${esc(cmpState.artist || "")}</span></h3><button class="aif-x" data-a="mclose">×</button></div>
        <div class="aif-mctl">
          <div class="aif-row"><span class="aif-note">测试内容</span>
            <select class="aif-in" data-a="mtask"><option value="tag" ${cmpState.task === "tag" ? "selected" : ""}>打标签（情绪 / 场景 / 描述）</option><option value="prod" ${cmpState.task === "prod" ? "selected" : ""}>音色乐器分析</option></select></div>
          <div class="aif-chips" style="max-height:none">${confs.map((c) => {
            const ok = c.prov === "gemini" ? hasGemini : c.prov === "openai" ? !!openaiKeyEff() : hasDoubao;
            return `<label class="aif-chip ${cmpState.picked.has(c.id) && ok ? "inc" : ""}" style="${ok ? "" : "opacity:.4"}"><input type="checkbox" data-c="${c.id}" ${cmpState.picked.has(c.id) && ok ? "checked" : ""} ${ok ? "" : "disabled"} style="display:none">${esc(c.label)}</label>`;
          }).join("")}</div>
          <p class="aif-note">每个模型都会实际调用一次并计费（深度思考的 2.2 Turbo 最贵，一次约几分钱到一毛多）。豆包模型要先在火山方舟开通。</p>
          <button class="aif-go" data-a="mrun" ${cmpState.running ? "disabled" : ""}>${cmpState.running ? "测试中…" : "开始测试"}</button>
        </div>
        <div class="aif-mgrid">${cmpState.results.map((r) => `
          <div class="aif-mcard">
            <div class="aif-mtitle">${esc(r.conf.label)}</div>
            <div class="aif-note">${r.status === "busy" ? "⏳ 分析中…" : r.error ? "" : `${(r.ms / 1000).toFixed(1)} 秒 · ${esc(usageText(r.usage, r.conf.model))}`}</div>
            ${r.error ? `<p class="aif-warn">${esc(r.error)}</p>` : ""}
            ${r.tags ? tagCard(r.tags) : ""}
            ${r.text ? `<div class="aif-md">${mdToHtml(r.text)}</div>` : ""}
            ${r.status === "done" && !r.error ? `<div class="aif-row" style="margin-top:6px">
              ${cmpState.task === "tag" ? `<button class="aif-mini" data-use="${r.conf.id}">设为打标签模型</button><button class="aif-mini" data-save="${r.conf.id}">用这组标签</button>` : (r.conf.prov === "doubao" ? `<button class="aif-mini" data-useprod="${r.conf.id}">设为音色乐器分析模型</button>` : "")}
            </div>` : ""}
          </div>`).join("")}</div>
      </div>`;
    cmpModal.querySelector('[data-a="mclose"]').onclick = () => cmpModal.remove();
    cmpModal.onclick = (e) => { if (e.target === cmpModal) cmpModal.remove(); };
    cmpModal.querySelector('[data-a="mtask"]').onchange = (e) => { cmpState.task = e.target.value; cmpState.results = []; renderCompare(); };
    cmpModal.querySelectorAll("label.aif-chip").forEach((lab) => {
      lab.onclick = (e) => {
        e.preventDefault();
        const inp = lab.querySelector("input");
        if (inp.disabled) return;
        const id = inp.dataset.c;
        if (cmpState.picked.has(id)) cmpState.picked.delete(id); else cmpState.picked.add(id);
        renderCompare();
      };
    });
    cmpModal.querySelector('[data-a="mrun"]').onclick = runCompare;
    cmpModal.querySelectorAll("[data-use]").forEach((b) => (b.onclick = () => {
      const c = CMP_CONFIGS().find((x) => x.id === b.dataset.use);
      if (c.prov === "gemini") { settings.tagProvider = "gemini"; settings.audioModel = c.model; }
      else if (c.prov === "openai") { settings.tagProvider = "openai"; settings.openaiAudioModel = c.model; settings.openaiTagEffort = c.effort || ""; }
      else Object.assign(settings, { tagProvider: "doubao", doubaoTagModel: c.model, doubaoTagNoThinking: !!c.noThinking, doubaoTagEffort: c.effort || "" });
      saveSettings(); notify(`打标签改用：${c.label}`);
    }));
    cmpModal.querySelectorAll("[data-useprod]").forEach((b) => (b.onclick = () => {
      const c = CMP_CONFIGS().find((x) => x.id === b.dataset.useprod);
      Object.assign(settings, { doubaoProdModel: c.model, doubaoProdEffort: c.noThinking ? "" : (c.effort || "") });
      saveSettings(); notify(`音色乐器分析改用：${c.label}`);
    }));
    cmpModal.querySelectorAll("[data-save]").forEach((b) => (b.onclick = async () => {
      const r = cmpState.results.find((x) => x.conf.id === b.dataset.save);
      const tags = { ...r.tags, by: r.conf.label, model: r.conf.model ? `${r.conf.prov}:${r.conf.model}` : (r.conf.prov === "gemini" ? `gemini:${AUDIO_MODEL_DEFAULT}` : "") };
      await dbSetMany("tags", [[idOf(cmpState.uri), tags]]);
      learnSceneKeys(tags.sceneKeys);
      applyTagsToAnalyses(cmpState.uri, tags);
      if (nowTag.uri === cmpState.uri) nowTag.tags = tags;
      rerenderTagTab();
      notify("已把这组标签存为这首歌的标签");
    }));
  }
  async function runCompare() {
    if (cmpState.running) return;
    const confs = CMP_CONFIGS().filter((c) => cmpState.picked.has(c.id) && !(cmpState.task === "prod" && c.onlyTag))
      .filter((c) => (c.prov === "gemini" ? geminiAudioKey() : c.prov === "openai" ? openaiKeyEff() : settings.doubaoKey.trim()));
    if (!confs.length) { notify("先选至少一个模型", true); return; }
    cmpState.running = true;
    cmpState.results = confs.map((conf) => ({ conf, status: "busy" }));
    renderCompare();
    let prep;
    try { prep = await buildTrackContext(cmpState.uri); }
    catch (e) { notify("读取歌曲信息失败：" + e.message, true); cmpState.running = false; renderCompare(); return; }
    if (cmpState.task === "tag") prep = { ...prep, ctx: prep.tagCtx };
    if (!prep.b64) notify("这首歌没有试听片段，各模型只能按歌曲信息推测", true);
    // 依次调用，避免同时打太多请求被限流
    for (const r of cmpState.results) {
      const t0 = Date.now();
      try {
        if (r.conf.prov === "openai") {
          const sys = cmpState.task === "tag" ? TAG_SYSTEM : PROD_SYSTEM;
          const text = await openaiAudio(sys, prep.ctx, prep.b64, { model: r.conf.model, effort: r.conf.effort || "" });
          if (cmpState.task === "tag") r.tags = Object.assign(cleanTags(parseJsonLoose(text), prep.b64 ? "preview" : "guess"), { by: r.conf.label });
          else r.text = text;
          r.usage = lastOpenaiUsage;
        } else if (r.conf.prov === "gemini") {
          const parts = prep.b64 ? [{ inline_data: { mime_type: "audio/mpeg", data: prep.b64 } }, { text: prep.ctx }] : [{ text: prep.ctx }];
          r.tags = Object.assign(cleanTags(await geminiGenerate(parts, {}, TAG_SYSTEM, r.conf.model, true), prep.b64 ? "preview" : "guess"), { by: r.conf.label });
          r.usage = lastGeminiUsage;
        } else {
          const sys = cmpState.task === "tag" ? TAG_SYSTEM : PROD_SYSTEM;
          lastDoubaoUsage = null;
          const text = await doubaoAnalyze(prep.ctx, prep.b64, sys, { model: r.conf.model, noThinking: !!r.conf.noThinking, effort: r.conf.effort });
          if (cmpState.task === "tag") r.tags = Object.assign(cleanTags(parseJsonLoose(text), prep.b64 ? "preview" : "guess"), { by: r.conf.label });
          else r.text = text;
          r.usage = lastDoubaoUsage;
        }
      } catch (e) {
        r.error = e.model ? friendlyDoubaoError(e) : e.message;
      }
      r.ms = Date.now() - t0;
      r.status = "done";
      if (cmpModal.isConnected) renderCompare();
    }
    cmpState.running = false;
    if (cmpModal.isConnected) renderCompare();
  }

  function playingRecord() {
    const it = Spicetify.Player.data?.item;
    if (!it?.uri) return null;
    return rawToRecord({ uri: it.uri, name: it.name || it.metadata?.title, artists: it.artists || [{ name: it.metadata?.artist_name }], album: null });
  }
  function playingSeedText() {
    const r = playingRecord();
    return r ? `正在播放：${[r.name, r.artists.map((x) => x.name).filter(Boolean).join(", ")].filter(Boolean).join(" — ")}` : "正在播放的歌（现在没有在播放）";
  }
  // a 可以是空的：没打开歌单、或歌单还没分析时，也能按正在播放的歌推荐
  function renderRec(body, foot, uri, a) {
    const f = a ? curFilter() : null;
    const filtered = a ? (isActive(f) ? a.records.filter((r) => matches(r, f)) : a.records) : [];
    const seedMode = a ? ui.seed || "playing" : "playing";
    const seedNote = (mode) => `${mode === "playing" ? "根据这首歌找相似的歌" : `会从里面随机挑 ${settings.recSeedCount} 首做「种子」`}，自动排除${uri ? "歌单里已有的" : ""}${uri && settings.recExcludeLiked ? "和" : ""}${settings.recExcludeLiked ? "你收藏过的" : ""}${uri || settings.recExcludeLiked ? "歌" : "这首歌本身"}。`;
    const lo = REC_YEAR_MIN, hi = REC_YEAR_MAX;
    body.innerHTML = `
      <div class="aif-sec"><label>根据什么推荐</label>
        <select class="aif-in" data-a="seed" style="max-width:100%">
          <option value="playing" ${seedMode === "playing" ? "selected" : ""}>${esc(playingSeedText())}</option>
          ${a ? `<option value="filtered" ${seedMode === "filtered" ? "selected" : ""}>当前筛选出的歌（${filtered.length} 首）</option>
          <option value="playlist" ${seedMode === "playlist" ? "selected" : ""}>整个歌单（${a.records.length} 首）</option>` : ""}
        </select>
        <p class="aif-note" data-a="seednote">${seedNote(seedMode)}</p>
      </div>
      <div class="aif-sec"><label>发行年份 <span class="aif-val" data-a="recyval"></span></label>
        <div class="aif-range" data-a="recyear">
          <div class="aif-rtrack"></div><div class="aif-rfill"></div>
          <input type="range" min="${lo}" max="${hi}" step="1" value="${recYears[0]}" aria-label="最早年份">
          <input type="range" min="${lo}" max="${hi}" step="1" value="${recYears[1]}" aria-label="最晚年份">
        </div>
      </div>
      <div data-a="list">${recBusy != null ? `<p class="aif-note">${esc(recBusy)}</p>` : (recNote ? `<p class="aif-note">${esc(recNote)}</p>` : "") + recResults.map(trackRow).join("") || `<p class="aif-note">点下面的「找新歌」开始。</p>`}</div>`;
    foot.innerHTML = `<button class="aif-go" data-a="go" ${recBusy != null ? "disabled" : ""}>找新歌</button>
      ${recResults.length && recBusy == null ? `<button class="aif-ghost" data-a="play">全部播放</button><button class="aif-ghost" data-a="q">加入队列</button><button class="aif-ghost" data-a="save">存为歌单</button>` : ""}`;
    body.querySelector('[data-a="seed"]').onchange = (e) => { ui.seed = e.target.value; body.querySelector('[data-a="seednote"]').textContent = seedNote(ui.seed); };
    {
      const box = body.querySelector('[data-a="recyear"]');
      const [from, to] = box.querySelectorAll("input");
      const fill = box.querySelector(".aif-rfill"), val = body.querySelector('[data-a="recyval"]');
      const paint = () => {
        const [x, y] = recYears;
        fill.style.left = `${((x - lo) / (hi - lo)) * 100}%`;
        fill.style.right = `${100 - ((y - lo) / (hi - lo)) * 100}%`;
        const x0 = x <= lo ? `${lo} 及更早` : x;
        val.textContent = x <= lo && y >= hi ? "不限" : x === y ? `${x0}` : `${x0} – ${y}`;
      };
      // 两个滑块重叠时（默认就是），拖哪个都行：越过另一个就推着它一起走
      const zFix = () => { from.style.zIndex = recYears[0] > lo ? 3 : 1; to.style.zIndex = 2; };
      from.oninput = () => { const x = Number(from.value); recYears = [x, Math.max(x, recYears[1])]; to.value = recYears[1]; paint(); };
      to.oninput = () => { const y = Number(to.value); recYears = [Math.min(y, recYears[0]), y]; from.value = recYears[0]; paint(); };
      from.onchange = to.onchange = zFix;
      paint(); zFix();
    }
    bindTrackRows(body);
    foot.querySelector('[data-a="go"]').onclick = async () => {
      if (recBusy != null) return;
      const mode = body.querySelector('[data-a="seed"]').value;
      const playing = mode === "playing" ? playingRecord() : null;
      if (mode === "playing" && !playing) { notify("现在没有在播放的歌", true); return; }
      const setMsg = (m) => {
        recBusy = m;
        const list = panelTab === "rec" && panel.querySelector('[data-a="list"]');
        if (list) list.innerHTML = `<p class="aif-note">${esc(m)}</p>`;
      };
      recBusy = "准备中…";
      renderPanel();
      try {
        let seeds;
        if (playing) {
          const s = await radioSeed(playing);
          if (!s) throw new Error("Spotify 曲库里找不到正在播放的这首");
          seeds = [s];
        } else {
          const src = mode === "filtered" ? filtered : a.records;
          seeds = [...src].sort(() => Math.random() - 0.5).slice(0, settings.recSeedCount);
          if (!seeds.length) throw new Error("没有可以用来推荐的歌");
        }
        let have = a ? a.records : [];
        if (!a && uri) { try { have = await fetchAllRaw(uri); } catch (_) {} }
        recResults = await recommend({
          seeds, have, exclude: new Set(have.map((r) => r.uri)),
          years: [recYears[0] <= lo ? null : recYears[0], recYears[1] >= hi ? null : recYears[1]],
          onProgress: setMsg,
          isCancelled: () => !panel.isConnected,
        });
        const limited = recYears[0] > lo || recYears[1] < hi;
        recNote = limited && recResults.length && recResults.length < REC_TARGET ? `这个年份里够像的只找到 ${recResults.length} 首，没有拿不像的歌凑数。把发行年份放宽一点会更多。` : "";
        if (!recResults.length && panel.isConnected) notify("没找到符合条件的新歌，可以放宽发行年份或换一首歌再试", true);
      } catch (e) { notify("推荐失败：" + e.message, true); }
      recBusy = null;
      if (panelTab === "rec") renderPanel();
    };
    const uris = () => recResults.map((r) => r.uri);
    foot.querySelector('[data-a="play"]')?.addEventListener("click", () => playTracks(uris()));
    foot.querySelector('[data-a="q"]')?.addEventListener("click", () => queueTracks(uris()));
    foot.querySelector('[data-a="save"]')?.addEventListener("click", async () => {
      const name = `AI 推荐 · ${new Date().toLocaleDateString()}`;
      try { await createPlaylistWith(name, uris()); notify(`已新建歌单「${name}」`); }
      catch (e) { notify("新建歌单失败：" + e.message, true); }
    });
  }
  // 切歌时只换「正在播放」那一项的歌名，不重画整页（避免打断拖滑块、滚动）
  function updateRecSeed() {
    const o = panel.isConnected && panelTab === "rec" && panel.querySelector('[data-a="seed"] option[value="playing"]');
    if (o) o.textContent = playingSeedText();
  }
  try { Spicetify.Player.addEventListener("songchange", updateRecSeed); } catch (_) {}
  function trackRow(r) {
    const sub = [r.artists.map((a) => a.name).join(", "), r.meta?.year, r.f?.tempo ? `${r.f.tempo} BPM` : "", r.genres?.slice(0, 2).join(" / ")].filter(Boolean).join(" · ");
    return `<div class="aif-track" data-u="${esc(r.uri)}">
      ${r.album?.image ? `<img src="${esc(r.album.image)}">` : `<img>`}
      <div class="t"><div>${esc(r.name)}</div><div class="s">${esc(sub)}</div></div>
      <button class="aif-ib" data-a="p" title="播放">▶</button>
      <button class="aif-ib" data-a="q" title="加入队列">＋</button>
    </div>`;
  }
  function bindTrackRows(root) {
    root.querySelectorAll(".aif-track").forEach((row) => {
      const u = row.dataset.u;
      row.querySelector('[data-a="p"]').onclick = () => playTracks([u]);
      row.querySelector('[data-a="q"]').onclick = () => queueTracks([u]);
    });
  }

  function diagHtml() {
    const fmt = (t) => new Date(t).toLocaleTimeString();
    const stuck = diagPrev.inflight.filter((x) => diagPrev.hb - x.at > 3000);
    const slow = [...diag.slow].reverse().slice(0, 12);
    return `<div class="aif-sec"><span class="aif-lbl">卡顿诊断</span>
      <p class="aif-note">上次关闭/卡死前还没做完的插件操作：${stuck.length ? stuck.map((x) => `<br>· ${esc(x.name)} ${esc(x.info)}（已经跑了 ${Math.round((diagPrev.hb - x.at) / 1000)} 秒）`).join("") : "没有"}</p>
      <p class="aif-note">最近比较慢的插件操作（超过 0.15 秒）：${slow.length ? slow.map((x) => `<br>· ${fmt(x.at)} ${esc(x.name)} ${esc(x.info)} — ${x.ms} 毫秒`).join("") : "没有"}</p>
      <p class="aif-note">标签条：${(() => { const r = nowBar.getBoundingClientRect(); return `${settings.showNowBar ? "已开启" : "已关闭"} · ${nowBar.isConnected ? `在页面上（左 ${Math.round(r.left)}，上 ${Math.round(r.top)}，${Math.round(r.width)}×${Math.round(r.height)}，窗口高 ${window.innerHeight}）` : "没在页面上"} · 当前歌${nowTag.tags ? "有" : "没有"}标签`; })()}</p>
      <p class="aif-note">Spotify 读歌单用到的接口：${Object.keys(hookHits).length ? Object.entries(hookHits).map(([k, v]) => `${esc(k)} ×${v}`).join("；") : "还没有"}</p>
      <button class="aif-ghost" data-a="copydiag">复制诊断信息</button></div>`;
  }
  function renderSettings(body, foot) {
    const src = (k, title, desc) => `<div class="aif-src"><label class="aif-chk"><input type="checkbox" data-s="${k}" ${settings[k] ? "checked" : ""}><b>${title}</b></label><div class="d">${desc}</div></div>`;
    body.innerHTML = `<div class="aif-sec"><span class="aif-lbl">列表和播放栏</span>
        <label class="aif-chk"><input type="checkbox" data-s="showDateColumn" ${settings.showDateColumn ? "checked" : ""}>歌单列表和音乐人主页加「发行日期」列（点表头排序：新→旧、旧→新、原顺序）</label>
        <label class="aif-chk"><input type="checkbox" data-s="showPlaysColumn" ${settings.showPlaysColumn ? "checked" : ""}>歌单列表加「播放量」列（点表头排序：多→少、少→多、原顺序；专辑页和音乐人主页自带的播放量也能点）</label>
        <label class="aif-chk"><input type="checkbox" data-s="showNpInfo" ${settings.showNpInfo ? "checked" : ""}>播放栏歌名旁显示 发行日期 · BPM · 能量，下方显示风格</label>
        <label class="aif-chk"><input type="checkbox" data-s="showNowBar" ${settings.showNowBar ? "checked" : ""}>播放栏上方显示 AI 标签条（情绪 / 场景 / 风格 / 音色）</label>
      </div>` + diagHtml() + `
      <div class="aif-sec"><span class="aif-lbl">音频数据（BPM / 能量 / 情绪 / 人声 / 调性）</span>
        ${src("srcSpotifyFeatures", "Spotify 音频特征", "客户端内部接口，最全最准，不需要 Key。")}
        ${src("srcReccoBeats", "ReccoBeats（补漏）", "Spotify 拿不到的歌用它补，免费、不需要 Key。")}
      </div>
      <div class="aif-sec"><span class="aif-lbl">风格 / 氛围标签来源</span>
        ${src("srcSpotifyTrack", "Spotify（单曲风格）", "Spotify 自己给每首歌的分类，按单曲，快，不需要 Key。")}
        ${src("srcSpotifyArtist", "Spotify（艺人风格）", "Spotify 已不直接提供，和 Sort-Play 一样查它的社区缓存，只发送艺人 ID。")}
        ${src("srcEveryNoise", "EveryNoise（艺人细分风格）", "非常细的流派名。EveryNoise 已停更，通过 Sort-Play 作者的公开服务查询，只发送艺人 ID。")}
        ${src("srcLastfmArtist", "Last.fm（艺人标签）", "社区标签，风格和氛围都有。先查社区缓存（不需要 Key），填了 Key 会把缓存里没有的补上。")}
        ${src("srcLastfmTrack", "Last.fm（单曲标签）", "按每首歌打标签，更准但请求多，需要 API Key。")}
        ${src("srcDeezer", "Deezer（专辑风格 + BPM 补充）", "大类风格较粗；经 Spicetify 官方 CORS 代理访问。")}
        ${src("srcDiscogs", "Discogs（细分风格）", "电子乐细分最准（Tech House、Melodic Techno…），需要 Token。按专辑查、限速 1 次/秒，在后台补充。")}
        ${src("srcMusicBrainz", "MusicBrainz（社区风格）", "开放数据库，不需要 Key。批量查询（一次 25 首），2500 首约 2 分钟，在后台补充。")}
        <input class="aif-in w" data-k="lastfmKey" placeholder="Last.fm API Key（last.fm/api/account/create 免费申请）" value="${esc(settings.lastfmKey)}" style="margin-bottom:6px">
        <input class="aif-in w" data-k="discogsToken" placeholder="Discogs 个人 Token（discogs.com/settings/developers）" value="${esc(settings.discogsToken)}">
      </div>
      <div class="aif-sec"><span class="aif-lbl">AI（自然语言筛选用）</span>
        <div class="aif-row" style="margin-bottom:6px">
          <select class="aif-in" data-k="aiProvider">
            <option value="gemini" ${settings.aiProvider === "gemini" ? "selected" : ""}>Google Gemini</option>
            <option value="anthropic" ${settings.aiProvider === "anthropic" ? "selected" : ""}>Anthropic Claude</option>
            <option value="openai" ${settings.aiProvider === "openai" ? "selected" : ""}>OpenAI 兼容（DeepSeek / OpenAI / OpenRouter / 通义…）</option>
          </select></div>
        <input class="aif-in w" data-k="aiKey" type="password" placeholder="API Key" value="${esc(settings.aiKey)}" style="margin-bottom:6px">
        <input class="aif-in w" data-k="aiModel" placeholder="模型名（留空默认 ${esc(DEFAULT_MODELS[settings.aiProvider])}）" value="${esc(settings.aiModel)}" style="margin-bottom:6px">
        ${settings.aiProvider === "openai" ? `<input class="aif-in w" data-k="aiBaseUrl" placeholder="接口地址，如 https://api.deepseek.com/v1" value="${esc(settings.aiBaseUrl)}">` : ""}
        <p class="aif-note">Key 只保存在你这台电脑的 Spotify 里，直接发给你选的 AI 服务商，不经过任何中转。</p>
      </div>
      <div class="aif-sec"><span class="aif-lbl">听歌打标签（需要 Gemini，因为要直接听音频）</span>
        <input class="aif-in w" data-k="geminiKey" type="password" placeholder="Gemini API Key（aistudio.google.com 免费申请；上面 AI 选了 Gemini 可留空）" value="${esc(settings.geminiKey)}" style="margin-bottom:6px">
        <input class="aif-in w" data-k="audioModel" placeholder="听歌用的模型（留空默认 ${AUDIO_MODEL_DEFAULT}）" value="${esc(settings.audioModel)}" style="margin-bottom:6px">
        <input class="aif-in w" data-k="youtubeKey" type="password" placeholder="YouTube Data API Key（可选：没有试听片段时去 YouTube 找）" value="${esc(settings.youtubeKey)}" style="margin-bottom:6px">
        <div class="aif-row">播放超过 <input class="aif-in" type="number" data-n="autoTagAfterSec" value="${settings.autoTagAfterSec}"> 秒才开始自动分析</div>
        <p class="aif-note" style="margin-top:2px">这只是开始分析的时机（跳过的歌不浪费额度），不影响听哪一段。</p>
        <label class="aif-chk"><input type="checkbox" data-s="autoTagPlaying" ${settings.autoTagPlaying ? "checked" : ""}>听歌时自动分析正在播放的歌</label>
        <label class="aif-chk"><input type="checkbox" data-s="autoTagOnlySaved" ${settings.autoTagOnlySaved ? "checked" : ""}>只自动分析已收藏的歌（点赞过，或在你的歌单里）</label>
        <label class="aif-chk"><input type="checkbox" data-s="tagKnowledgeFallback" ${settings.tagKnowledgeFallback ? "checked" : ""}>拿不到音频时按歌名和数据推测（会标明「推测」）</label>
        <p class="aif-note">顺序：Spotify 30 秒试听 → YouTube（Gemini 直接读公开视频，不下载）→ 推测。标签以情绪和场景为主，会出现在「筛选」页，也能被 AI 筛选用到。</p>
      </div>
      <div class="aif-sec"><span class="aif-lbl">OpenAI（直接听音频）</span>
        <input class="aif-in w" data-k="openaiKey" type="password" placeholder="OpenAI API Key（platform.openai.com）" value="${esc(settings.openaiKey)}" style="margin-bottom:6px">
        <input class="aif-in w" data-k="openaiAudioModel" placeholder="听音频的模型（留空默认 ${OPENAI_AUDIO_DEFAULT}）" value="${esc(settings.openaiAudioModel)}" style="margin-bottom:6px">
        <p class="aif-note">可以在「正在听」页把打标签换成 OpenAI，或者在对比测试里和其他模型比一比。Key 只保存在本机，直接发给 OpenAI。</p>
      </div>
      <div class="aif-sec"><span class="aif-lbl">豆包（火山方舟）· 音色乐器分析</span>
        <input class="aif-in w" data-k="doubaoKey" type="password" placeholder="火山方舟 API Key（console.volcengine.com/ark 创建）" value="${esc(settings.doubaoKey)}" style="margin-bottom:6px">
        <div class="aif-lbl" style="margin-top:4px">打标签用的模型</div>
        <input class="aif-in w" data-k="doubaoTagModel" placeholder="留空默认 ${DOUBAO_LITE}（便宜，适合批量）" value="${esc(settings.doubaoTagModel || settings.doubaoModel || "")}" style="margin-bottom:6px">
        <div class="aif-row" style="margin-bottom:6px"><span class="aif-note">打标签开思考时的强度</span>
          <select class="aif-in" data-sel-k="doubaoTagEffort">${["", "low", "medium", "high"].map((v) => `<option value="${v}" ${settings.doubaoTagEffort === v ? "selected" : ""}>${{ "": "模型默认", low: "低", medium: "中", high: "高" }[v]}</option>`).join("")}</select></div>
        <div class="aif-lbl">音色乐器分析用的模型</div>
        <input class="aif-in w" data-k="doubaoProdModel" placeholder="留空默认 ${DOUBAO_T22}（更准，贵一些）" value="${esc(settings.doubaoProdModel)}" style="margin-bottom:6px">
        <div class="aif-row" style="margin-bottom:6px"><span class="aif-note">音色乐器分析的思考强度</span>
          <select class="aif-in" data-sel-k="doubaoProdEffort">${["", "low", "medium", "high"].map((v) => `<option value="${v}" ${settings.doubaoProdEffort === v ? "selected" : ""}>${{ "": "模型默认", low: "低", medium: "中", high: "高" }[v]}</option>`).join("")}</select></div>
        <p class="aif-note">模型都要先在火山方舟「开通管理」里开通，并关掉「安心体验」。不知道选哪个，可以在「正在听」页用「模型对比测试」。</p>
        <input class="aif-in w" data-k="doubaoBaseUrl" placeholder="接口地址" value="${esc(settings.doubaoBaseUrl)}" style="margin-bottom:6px">
        <label class="aif-chk"><input type="checkbox" data-s="doubaoTagNoThinking" ${settings.doubaoTagNoThinking ? "checked" : ""}>打标签时关掉豆包的「深度思考」（省钱、更快；音色乐器分析不受影响）</label>
        <label class="aif-chk"><input type="checkbox" data-s="doubaoViaProxy" ${settings.doubaoViaProxy ? "checked" : ""}>经 Spicetify CORS 代理转发（只在直连被拦时打开；打开后 Key 会经过代理服务器）</label>
        <p class="aif-note">需要先在火山方舟控制台开通对应模型。豆包会听 30 秒试听片段，从节奏、低频、和声、音色、编曲、混音角度分析，并给出做类似歌的建议。</p>
      </div>
      <div class="aif-sec"><span class="aif-lbl">推荐</span>
        <div class="aif-row">种子数 <input class="aif-in" type="number" data-n="recSeedCount" value="${settings.recSeedCount}">
          每个种子取 <input class="aif-in" type="number" data-n="recPerSeed" value="${settings.recPerSeed}"> 首</div>
        <label class="aif-chk"><input type="checkbox" data-s="recUseSpotify" ${settings.recUseSpotify ? "checked" : ""}>Spotify 电台推荐</label>
        <label class="aif-chk"><input type="checkbox" data-s="recUseLastfm" ${settings.recUseLastfm ? "checked" : ""}>Last.fm 相似歌曲（需要 Key）</label>
        <label class="aif-chk"><input type="checkbox" data-s="recExcludeLiked" ${settings.recExcludeLiked ? "checked" : ""}>排除我已收藏的歌</label>
      </div>
      <p class="aif-note">AI Filter v${VERSION}。改了数据来源后，回到「筛选」页点 ↻ 重新分析。</p>`;
    foot.innerHTML = `<button class="aif-ghost" data-a="exp">导出设置</button><button class="aif-ghost" data-a="imp">导入设置</button><span style="flex:1"></span><button class="aif-ghost" data-a="clr">清空分析缓存</button>`;
    foot.querySelector('[data-a="exp"]').onclick = () => {
      const blob = new Blob([JSON.stringify(settings, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `ai-filter-settings-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      notify("已导出。文件里有你的 Key，别发给别人");
    };
    foot.querySelector('[data-a="imp"]').onclick = () => {
      const inp = document.createElement("input");
      inp.type = "file"; inp.accept = ".json,application/json";
      inp.onchange = async () => {
        try {
          const obj = JSON.parse(await inp.files[0].text());
          if (!obj || typeof obj !== "object") throw new Error("格式不对");
          settings = { ...DEFAULT_SETTINGS, ...settings, ...obj };
          saveSettings();
          window.AIFilter.settings = settings;
          notify("设置已导入");
          renderPanel();
        } catch (e) { notify("导入失败：" + e.message, true); }
      };
      inp.click();
    };
    body.querySelectorAll("[data-s]").forEach((el) => (el.onchange = () => {
      settings[el.dataset.s] = el.checked; saveSettings();
      if (el.dataset.s === "showDateColumn" || el.dataset.s === "showPlaysColumn") scheduleCols();
      if (el.dataset.s === "showNpInfo") renderNpInfo();
      if (el.dataset.s === "showNowBar") { nowBarHiddenFor = null; renderNowBar(); }
    }));
    body.querySelector('[data-a="copydiag"]')?.addEventListener("click", () => {
      const txt = JSON.stringify({ ver: VERSION, prevVer: diagPrev.ver, lastBeat: new Date(diagPrev.hb).toISOString(), stuck: diagPrev.inflight, slow: diag.slow, hooks: hookHits, order: orderDiag.last, plays: playsDiag, rec: recDiag, nowBar: { on: settings.showNowBar, inPage: nowBar.isConnected, rect: (() => { const r = nowBar.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round); })(), style: nowBar.getAttribute("style"), vh: window.innerHeight, tagged: !!nowTag.tags, hiddenFor: nowBarHiddenFor }, views: [...viewFilters.keys(), ...viewSorts.keys()], page: Platform.History.location?.pathname, now: Spicetify.Player?.data?.item?.uri?.slice(0, 40) }, null, 1);
      try { Spicetify.copyToClipboard ? Spicetify.copyToClipboard(txt) : navigator.clipboard.writeText(txt); notify("已复制，粘贴给 Claude 就行"); } catch (_) { notify("复制失败", true); }
    });
    body.querySelectorAll("input[data-k]").forEach((el) => (el.oninput = () => { settings[el.dataset.k] = el.value.trim(); saveSettings(); }));
    body.querySelectorAll("select[data-sel-k]").forEach((el) => (el.onchange = () => { settings[el.dataset.selK] = el.value; saveSettings(); }));
    body.querySelectorAll("[data-n]").forEach((el) => (el.oninput = () => { const v = parseInt(el.value, 10); if (v > 0) { settings[el.dataset.n] = v; saveSettings(); } }));
    body.querySelector('select[data-k="aiProvider"]').onchange = (e) => { settings.aiProvider = e.target.value; settings.aiModel = ""; saveSettings(); renderPanel(); };
    foot.querySelector('[data-a="clr"]').onclick = async () => { await dbClear(); analyses.clear(); notify("缓存已清空"); };
  }

  /* ------------------------------------------------------------------ *
   * 播放栏右下角：清空队列（只清你手动加进「接下来播放」的歌，不动正在播放的歌单）
   * ------------------------------------------------------------------ */
  async function clearQueue() {
    const P = Platform.PlayerAPI;
    try {
      if (typeof P?.clearQueue === "function") { await P.clearQueue(); notify("播放队列已清空"); return; }
    } catch (e) { WARN("clearQueue 失败，改用逐首移除", e); }
    let queued = [];
    try {
      const q = typeof P?.getQueue === "function" ? await P.getQueue() : P?._queue?._queueState || null;
      queued = (q?.queued || []).map((t) => ({ uri: t.uri, uid: t.uid }));
    } catch (_) {}
    if (!queued.length) {
      try {
        queued = (Spicetify.Queue?.nextTracks || [])
          .filter((t) => t?.provider === "queue")
          .map((t) => ({ uri: t.contextTrack?.uri, uid: t.contextTrack?.uid }))
          .filter((t) => t.uri);
      } catch (_) {}
    }
    if (!queued.length) { notify("队列里没有手动加入的歌"); return; }
    try {
      if (typeof P?.removeFromQueue === "function") await P.removeFromQueue(queued);
      else await Spicetify.removeFromQueue(queued);
      notify(`已清空播放队列（${queued.length} 首）`);
    } catch (e) { notify("清空队列失败：" + e.message, true); }
  }
  const CLEAR_ICON = `<svg role="img" height="16" width="16" viewBox="0 0 16 16" fill="currentColor"><path d="M1 3h9v1.5H1zm0 4h9v1.5H1zm0 4h6v1.5H1zm10.47-.53L13 11.94l1.53-1.47 1.06 1.06L14.06 13l1.53 1.53-1.06 1.06L13 14.06l-1.53 1.53-1.06-1.06L11.94 13l-1.53-1.47z"/></svg>`;
  // 播放栏右下角：直接打开「推荐」页，默认根据正在播放的歌
  function toggleRec() {
    if (panel.isConnected && panelTab === "rec") { closePanel(); return; }
    panelTab = "rec";
    ui.seed = "playing";
    openPanel();
  }
  /* 播放栏右下角：把正在听的歌移到歌单最顶（真的改歌单里的顺序，不是只改显示） */
  const plUri = (u) => { const m = String(u || "").match(/^spotify:(?:user:[^:]+:)?playlist:([A-Za-z0-9]+)$/); return m ? `spotify:playlist:${m[1]}` : null; };
  // 这首歌是从哪里放出来的（真实地址）
  function playingCtx(data) {
    const ctx = data?.context?.uri || data?.context_uri || null;
    if (ctx !== ORDER_CTX) return ctx;
    return data.index?.pageURI || Platform.PlayerAPI?.getState?.()?.index?.pageURI || null; // 从排序/筛选后的列表放的
  }
  let topBusy = false;
  async function moveNowToTop() {
    if (topBusy) return;
    const data = Spicetify.Player?.data, item = data?.item;
    if (!item?.uri) { notify("现在没有在放歌", true); return; }
    const ctx = playingCtx(data);
    // 先看这首歌是从哪个歌单放出来的；不是歌单（或那里没有这首）就看当前打开的歌单
    const cands = [...new Set([plUri(ctx), plUri(currentUri())].filter(Boolean))];
    if (!cands.length) {
      const liked = canon(ctx) === LIKED || currentUri() === LIKED;
      notify(liked ? "「已点赞的歌曲」按点赞时间排，Spotify 不能移动位置" : "这首歌不是从歌单里放的，先打开它所在的歌单再点", true);
      return;
    }
    topBusy = true;
    try {
      let uri = null, rows = [], idx = -1;
      for (const c of cands) {
        rows = await fetchAllRaw(c); // 歌单本来的顺序，不受筛选和日期排序影响
        // 同一首歌可能在歌单里出现几次：优先认正在放的那一行
        idx = item.uid ? rows.findIndex((t) => t.uid === item.uid && t.uri === item.uri) : -1;
        if (idx < 0) idx = rows.findIndex((t) => t.uri === item.uri);
        if (idx >= 0) { uri = c; break; }
      }
      if (!uri) { notify("歌单里没找到正在放的这首歌", true); return; }
      let meta = null;
      try { meta = await PlaylistAPI.getMetadata?.(uri); } catch (_) {}
      const where = meta?.name ? `「${meta.name}」` : "歌单";
      const song = item.name || rows[idx].name || "这首歌";
      if (idx === 0) { notify(`「${song}」已经在${where}最顶了`); return; }
      if (meta?.permissions?.canEditItems === false) { notify(`${where}不是你能编辑的歌单，没法移动`, true); return; }
      await PlaylistAPI.move(uri, [{ uid: rows[idx].uid, uri: rows[idx].uri }], { before: "start" });
      viewFilters.get(uri)?.cache.clear();
      viewSorts.get(uri)?.cache.clear();
      refreshNativeView(uri);
      notify(`已把「${song}」移到${where}最顶（原来第 ${idx + 1} 首）${viewSorts.has(uri) ? "。现在按" + SORT_LABEL[viewSorts.get(uri).key] + "排序，取消排序才看得到" : ""}`);
    } catch (e) { WARN("移到歌单最顶失败", e); notify("移到歌单最顶失败：" + (e?.message || e), true); }
    finally { topBusy = false; }
  }
  /* 播放栏右下角：打开正在播放的歌单（从专辑、音乐人主页放的就打开那一页） */
  function ctxPath(ctx) {
    const pl = plUri(ctx);
    if (pl) return `/playlist/${pl.split(":").pop()}`;
    if (canon(ctx) === LIKED) return "/collection/tracks";
    const m = String(ctx || "").match(/^spotify:(album|artist):([A-Za-z0-9]+)$/);
    if (m) return `/${m[1]}/${m[2]}`;
    const ar = String(ctx || "").match(/^spotify:list:.*:artist_([A-Za-z0-9]+)$/); // 音乐人主页的「热门」列表
    return ar ? `/artist/${ar[1]}` : null;
  }
  function openPlayingList() {
    const data = Spicetify.Player?.data;
    if (!data?.item?.uri) { notify("现在没有在放歌", true); return; }
    const path = ctxPath(playingCtx(data));
    if (!path) { notify("这首歌不是从歌单里放的，没有可以打开的歌单", true); return; }
    if (Platform.History.location?.pathname === path) { notify("已经在正在播放的歌单里了"); return; }
    Platform.History.push(path);
  }
  const GOTO_ICON = `<svg role="img" height="16" width="16" viewBox="0 0 16 16" fill="currentColor"><path d="M1 2.5h13V4H1zM1 7h6v1.5H1zm0 4.5h6V13H1zM11.3 6.2l4 4-4 4-1.06-1.06 2.19-2.19H8.5v-1.5h3.93l-2.19-2.19z"/></svg>`;
  const TOP_ICON = `<svg role="img" height="16" width="16" viewBox="0 0 16 16" fill="currentColor"><path d="M2 1.5h12V3H2zM8 4.7l4.6 4.6-1.06 1.06-2.79-2.79V14.5h-1.5V7.57l-2.79 2.79L3.4 9.3z"/></svg>`;
  const REC_ICON = `<svg role="img" height="16" width="16" viewBox="0 0 16 16" fill="currentColor"><path d="M6.5 2l1.35 3.65L11.5 7 7.85 8.35 6.5 12 5.15 8.35 1.5 7l3.65-1.35zM12.5 9.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8zM12.5.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z"/></svg>`;
  try {
    if (Spicetify.Playbar?.Button) {
      new Spicetify.Playbar.Button("清空播放队列", CLEAR_ICON, clearQueue, false, false, true);
      new Spicetify.Playbar.Button("把正在听的歌移到歌单最顶", TOP_ICON, moveNowToTop, false, false, true);
      new Spicetify.Playbar.Button("打开正在播放的歌单", GOTO_ICON, openPlayingList, false, false, true);
      new Spicetify.Playbar.Button("AI 推荐：根据正在播放的歌找新歌", REC_ICON, toggleRec, false, false, true);
    } else WARN("当前 Spicetify 版本没有 Playbar.Button，无法在播放栏加按钮");
  } catch (e) { WARN("播放栏按钮添加失败", e); }

  // 方便调试：在 DevTools 里用 window.AIFilter 查看

  /* ------------------------------------------------------------------ *
   * 歌单列表：加「播放量」「发行日期」列（可点表头排序），添加日期写成 2025-10-20；专辑页、音乐人主页的播放量可排序；播放栏：歌名旁显示 发行日期 · BPM · 能量，下方显示风格
   * ------------------------------------------------------------------ */
  const extraCss = document.createElement("style");
  extraCss.textContent = `
  div[data-aif-grid] .main-trackList-trackListHeaderRow,div[data-aif-grid] .main-trackList-trackListRow,
  div[data-aif-grid] [role="row"]:has(>[role="columnheader"]),div[data-aif-grid] [role="row"]>div:has(>[role="gridcell"]),div[data-aif-grid] [role="row"]:has(>[role="gridcell"]){grid-template-columns:var(--aif-grid)!important}
  div[data-aif-grid] .main-trackList-rowSectionEnd{grid-column:last!important}
  .aif-col{display:flex;align-items:center;min-width:0;color:var(--text-subdued,#b3b3b3);font-size:14px;white-space:nowrap;overflow:hidden}
  .aif-arth{display:grid;grid-template-columns:var(--aif-grid);align-items:center;height:32px;border:1px solid transparent}
  .aif-colh{cursor:pointer;user-select:none;gap:4px}
  .aif-colh:hover{color:var(--text-base,#fff)}
  .aif-colh.on{color:#1ed760}
  [data-aif-plays]{display:flex;align-items:center;cursor:pointer;user-select:none}
  [data-aif-plays]:hover *{color:var(--text-base,#fff)}
  [data-aif-plays]::after{content:"⇅";margin-left:4px;font-size:14px;color:var(--text-subdued,#b3b3b3)}
  [data-aif-plays="desc"]::after{content:"↓";color:#1ed760}
  [data-aif-plays="asc"]::after{content:"↑";color:#1ed760}
  .aif-np{display:inline-flex;align-items:center;gap:9px;margin-left:6px;color:var(--text-subdued,#b3b3b3);font-size:12px;white-space:nowrap;flex-shrink:0;order:10}
  .aif-npg{grid-area:aifgenres;grid-column:1/-1;font-size:12px;color:var(--text-subdued,#b3b3b3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;margin-top:2px}`;
  document.head.appendChild(extraCss);

  // 拿日期：先用已分析的数据，没有就逐首向 Spotify 要（有缓存、限速）
  const dateWaiters = new Set(); let dateQueue = []; let dateBusy = false;
  function needDate(uri) {
    if (!isTrackUri(uri) || dateOf(uri) !== null || dateWaiters.has(uri)) return;
    dateWaiters.add(uri); dateQueue.push(uri);
    if (!dateBusy) drainDates();
  }
  async function drainDates() {
    dateBusy = true;
    try {
      while (dateQueue.length) {
        const batch = dateQueue.splice(0, 8);
        const cached = await dbGetMany("tracks", batch.map(idOf));
        await pool(batch, 4, async (u) => {
          const c = cached.get(idOf(u));
          let d = c?.meta?.date || null;
          if (!d) { try { d = (await fetchTrackMeta(idOf(u)))?.date || ""; } catch (_) { d = ""; } }
          relDates.set(u, d || "");
        });
        scheduleCols();
      }
    } finally { dateBusy = false; }
  }
  // 播放量：一次可以要几百首，攒 50 毫秒一起要。没要到的一分钟后才重试
  const playsWaiting = new Set(), playsFailed = new Map(), playsDiag = { ok: 0, empty: 0, fail: 0, err: null };
  let playsBusy = false;
  function needPlays(uri) {
    if (!isTrackUri(uri) || playCounts.has(uri) || playsWaiting.has(uri) || Date.now() - (playsFailed.get(uri) || 0) < 60000) return;
    playsWaiting.add(uri);
    if (!playsBusy) { playsBusy = true; setTimeout(drainPlays, 50); }
  }
  async function drainPlays() {
    try {
      while (playsWaiting.size) {
        const batch = [...playsWaiting].slice(0, 500);
        let got = new Map();
        try { got = await fetchPlayCounts(batch); } catch (e) { playsDiag.err = String(e?.message || e); WARN("读取播放量失败", e); }
        for (const u of batch) {
          playsWaiting.delete(u);
          if (got.has(u)) { playCounts.set(u, got.get(u)); playsFailed.delete(u); playsDiag[got.get(u) ? "ok" : "empty"]++; }
          else { playsFailed.set(u, Date.now()); playsDiag.fail++; }
        }
        scheduleCols();
      }
    } finally { playsBusy = false; }
  }
  // 加的列，从左到右
  const COLS = [
    { key: "plays", label: "播放量", setting: "showPlaysColumn", width: "minmax(84px,1.1fr)", of: playsOf, need: needPlays, fmt: (n) => (n ? n.toLocaleString("en-US") : "") },
    { key: "date", label: "发行日期", setting: "showDateColumn", width: "minmax(92px,1.2fr)", of: dateOf, need: needDate, fmt: (d) => d || "" },
  ];
  const colOf = (key) => COLS.find((c) => c.key === key);
  // 排序前先拿到整个列表的数据
  async function loadSortData(key, uris) {
    const { label, of, need } = colOf(key);
    const missing = uris.filter((u) => isTrackUri(u) && of(u) === null);
    if (!missing.length) return true;
    notify(`正在获取 ${missing.length} 首歌的${label}…`);
    if (key === "plays") missing.forEach((u) => playsFailed.delete(u));
    missing.forEach(need);
    const left = () => missing.filter((u) => of(u) === null && !(key === "plays" && playsFailed.has(u))).length;
    for (let i = 0; i < 600 && left(); i++) await sleep(200);
    if (missing.length === uris.length && missing.every((u) => of(u) === null)) { notify(`没能拿到${label}，先不排序`, true); return false; }
    return true;
  }
  // 点一次表头后该变成什么：大→小、小→大、原顺序（null）
  const nextSort = (cur, key) => (cur?.key !== key ? { key, dir: "desc", cache: new Map() } : cur.dir === "desc" ? { key, dir: "asc", cache: cur.cache } : null);
  function sortTip(so, key) {
    const [big, small] = key === "plays" ? ["多的在前", "少的在前"] : ["新的在前", "旧的在前"];
    if (so?.key !== key) return `按${SORT_LABEL[key]}排序（${big}）`;
    return so.dir === "desc" ? `现在：${big}。再点一下：${small}` : `现在：${small}。再点一下：恢复原来的顺序`;
  }
  function setHeader(h, so, key, idle = "") {
    const on = so?.key === key;
    const label = SORT_LABEL[key] + (on ? (so.dir === "desc" ? " ↓" : " ↑") : idle), tip = sortTip(so, key);
    if (h.textContent !== label) h.textContent = label;
    if (h.title !== tip) h.title = tip;
    h.classList.toggle("on", on);
  }
  // 把要加的格子按顺序放在 end（时长）前面，关掉的列删掉
  function placeCells(row, cols, end, make) {
    row.querySelectorAll(":scope > .aif-col").forEach((c) => { if (!cols.some((x) => x.key === c.dataset.k)) c.remove(); });
    let ref = end;
    for (const col of [...cols].reverse()) {
      let c = row.querySelector(`:scope > .aif-col[data-k="${col.key}"]`);
      if (!c) { c = document.createElement("div"); c.className = "aif-col"; c.dataset.k = col.key; make(c, col); }
      if (c.nextElementSibling !== ref) row.insertBefore(c, ref);
      ref = c;
    }
  }
  function fillRow(cellRow, cols, end, uri) {
    placeCells(cellRow, cols, end, (c, col) => { c.setAttribute("role", "gridcell"); c.title = col.label; });
    for (const col of cols) {
      const c = cellRow.querySelector(`:scope > .aif-col[data-k="${col.key}"]`);
      let txt = "";
      if (isTrackUri(uri)) { const v = col.of(uri); if (v === null) col.need(uri); txt = col.fmt(v); }
      if (c.textContent !== txt) c.textContent = txt;
    }
  }
  const nativeCells = (row) => [...row.children].filter((c) => !c.classList.contains("aif-col"));
  const cellRowOf = (row) => row.querySelector(".main-trackList-trackListRow") || row.querySelector('div:has(>[role="gridcell"])') || row;
  const HEADER_SEL = '.main-trackList-trackListHeaderRow, [role="row"]:has(>[role="columnheader"])';
  const fiberOf = (el) => { const k = el && Object.keys(el).find((x) => x.startsWith("__reactFiber$")); return k ? el[k] : null; };
  // Spotify 自己的列是哪一种（ADDED_AT、PLAYS…）：React 的 key 里有，跟界面语言无关
  const HEADER_TEXT = { ADDED_AT: /^(添加日期|Date added)$/i, PLAYS: /^(播放次数|播放量|Plays)$/i };
  function isNativeCol(h, type) {
    for (let f = fiberOf(h), d = 0; f && d < 6; d++, f = f.return) if (typeof f.key === "string" && /^[A-Z_]+$/.test(f.key)) return f.key === type;
    return HEADER_TEXT[type].test(h.textContent.trim());
  }
  // 「添加日期」写成 2025-10-20（按电脑的时区）。真正的日期从 React 数据里拿，「3 天前」这种也能换
  function fixAddedDates(grid) {
    const header = grid.querySelector(HEADER_SEL);
    const idx = header ? nativeCells(header).findIndex((h) => isNativeCol(h, "ADDED_AT")) : -1;
    if (idx < 0) return;
    for (const row of grid.querySelectorAll('[role="row"]')) {
      if (row === header || row.contains(header)) continue;
      let el = nativeCells(cellRowOf(row))[idx];
      while (el?.firstElementChild) el = el.firstElementChild;
      const text = el?.firstChild;
      if (text?.nodeType !== 3 || /^\d{4}-\d\d-\d\d$/.test(text.nodeValue)) continue;
      for (let f = fiberOf(el), d = 0; f && d < 10; d++, f = f.return) {
        const t = f.memoizedProps?.dateAdded;
        if (!t) continue;
        const x = new Date(t);
        if (x.getTime() > 0) text.nodeValue = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
        break;
      }
    }
  }
  function rowUri(row, depth = 8) {
    const a = row.querySelector('a[href*="/track/"]');
    const m = a?.getAttribute("href")?.match(/\/track\/([A-Za-z0-9]+)/);
    if (m) return `spotify:track:${m[1]}`;
    try {
      const fk = Object.keys(row).find((k) => k.startsWith("__reactFiber$"));
      let f = fk ? row[fk] : null;
      for (let d = 0; f && d < depth; d++, f = f.return) {
        const pr = f.memoizedProps || {};
        const u = pr.uri || pr.item?.uri || pr.track?.uri || pr.value?.item?.uri;
        if (typeof u === "string" && (u.startsWith("spotify:track:") || u.startsWith("spotify:local:"))) return u;
      }
    } catch (_) {}
    return null;
  }
  let colsQueued = false;
  function scheduleCols() { if (colsQueued) return; colsQueued = true; (window.requestAnimationFrame || ((f) => setTimeout(f, 16)))(() => { colsQueued = false; try { applyCols(); } catch (e) { WARN("播放量 / 发行日期列出错", e); } }); }
  // 音乐人主页的「热门」列表：没有表头，自己加一行（作品列表页 /artist/x/discography 自带日期，不处理）
  const isArtistPage = () => /^\/artist\/[^/]+\/?$/.test(Platform.History.location?.pathname || "");
  const albumUri = () => { const m = (Platform.History.location?.pathname || "").match(/^\/album\/([A-Za-z0-9]+)\/?$/); return m ? `spotify:album:${m[1]}` : null; };
  function clearCols(grid) {
    if (!grid.hasAttribute("data-aif-grid")) return;
    grid.removeAttribute("data-aif-grid");
    grid.querySelectorAll(".aif-col,.aif-arth").forEach((el) => el.remove());
  }
  // 从 React 数据里找「热门」列表的地址、缓存和读列表的接口
  function artistListOf(grid) {
    const out = { uri: null, cache: null };
    try {
      const fk = Object.keys(grid).find((k) => k.startsWith("__reactFiber$"));
      let f = fk ? grid[fk] : null;
      for (let d = 0; f && d < 40; d++, f = f.return) {
        const pr = f.memoizedProps || {};
        const u = pr.value?.list?.uri || pr.list?.uri;
        if (!out.uri && typeof u === "string") out.uri = u;
        if (!out.cache && typeof pr.itemsCache?.invalidateCache === "function") out.cache = pr.itemsCache;
        if (!listApi) for (let c = f.dependencies?.firstContext; c && !listApi; c = c.next) {
          for (let reg = c.memoizedValue; typeof reg?._map?.keys === "function" && !listApi; reg = reg._parents?.[0]) {
            const k = [...reg._map.keys()].find((x) => (x?.description || x) === "ListPlatformAPI");
            if (k) listApi = c.memoizedValue.resolve(k);
          }
        }
      }
    } catch (_) {}
    return out;
  }
  // Spotify 有两种列表：新的走 ListPlatformAPI（上面 artistListOf）；旧的（桌面版默认）歌曲直接放在组件里，没有接口可接管。
  // 旧的：找到组件里存歌的地方（itemsCache 背后那个 ref）和让它重画的函数，直接换成排好的列表
  function embeddedListOf(grid) {
    let ref = null, redraw = null, cache = null, uri = albumUri(), all = null;
    try {
      for (let f = fiberOf(grid), d = 0; f && d < 40; d++, f = f.return) {
        const pr = f.memoizedProps || {};
        if (!cache && typeof pr.itemsCache?.invalidateCache === "function") cache = pr.itemsCache;
        if (!ref && "nrTracks" in pr) for (let h = f.memoizedState; h; h = h.next) {
          if (!ref && Array.isArray(h.memoizedState?.current?.validItems)) ref = h.memoizedState;
          else if (ref && typeof h.memoizedState === "number" && typeof h.queue?.dispatch === "function") { redraw = () => h.queue.dispatch((x) => x + 1); break; }
        }
        if (Array.isArray(pr.initialTracks) && /^spotify:artist:/.test(pr.uri || "")) { all = pr.initialTracks; uri = pr.uri; break; } // 音乐人热门：全部 10 首，页面先显示 5 首
      }
    } catch (_) {}
    return ref && redraw && uri ? { uri, ref, redraw, cache, all } : null;
  }
  const isSong = (it) => isTrackUri(it?.uri);
  const swapping = new WeakSet(), loadedAll = new WeakSet();
  function swapItems(src, grid, next) {
    if (!src.all) { src.ref.current = next; src.redraw(); return; }
    // 音乐人热门的行只认歌曲地址，直接换顺序时前面的序号不会变：先清空再放回去
    swapping.add(grid);
    src.ref.current = { ...next, items: [], validItems: [] }; src.redraw();
    setTimeout(() => { src.ref.current = next; src.redraw(); setTimeout(() => { swapping.delete(grid); scheduleCols(); }, 50); }, 50);
  }
  // 让旧的列表跟 viewSorts 一致；Spotify 自己重建列表（展开、收藏、重新进页面）后会再排一次
  function syncEmbedded(grid, src) {
    const cur = src.ref.current, so = viewSorts.get(src.uri);
    if (swapping.has(grid) || cur.invalid) return;
    if (!so) { if (cur.aif) swapItems(src, grid, cur.aifOrig); return; }
    const mark = so.key + so.dir;
    if (cur.aif === mark) return;
    const orig = cur.aifOrig || cur;
    const list = src.all || orig.items.map((x) => x.value);
    if (list.some((it) => it === undefined)) { loadEmbedded(grid, src); return; } // 长专辑还没读完
    const songs = list.filter(isSong); // 多碟专辑的「碟 1」分隔行不参与
    for (const it of songs) if (it.playcount != null && it.playcount !== "" && !playCounts.has(it.uri)) playCounts.set(it.uri, Number(it.playcount) || 0);
    const sorted = sortItems(songs, so);
    viewLast.set(src.uri, sorted.map((it) => ({ uri: it.linkedUri || it.uri, uid: it.uid })));
    const items = (src.all ? sorted.slice(0, orig.items.length) : sorted).map((value, index) => ({ value, index }));
    swapItems(src, grid, { ...orig, items, validItems: items, aif: mark, aifOrig: orig });
  }
  async function loadEmbedded(grid, src) {
    if (loadedAll.has(grid)) return;
    loadedAll.add(grid);
    try { await src.cache?.cacheAll?.(); } catch (e) { WARN("读取整张专辑失败", e); }
    if (src.ref.current.items.some((x) => x.value === undefined)) { viewSorts.delete(src.uri); viewLast.delete(src.uri); notify("没能读到整张专辑，先不排序", true); }
    scheduleCols();
  }
  const sortedGrids = new WeakSet(); // 已经按当前排序刷新过的列表
  // 音乐人热门和专辑：这个列表的地址、当前排序；顺便让显示的顺序跟上
  function pageSort(grid) {
    const { uri, cache } = artistListOf(grid);
    if (uri) {
      const so = viewSorts.get(uri);
      // 离开再回来，Spotify 先用原顺序显示：每个新列表只补刷新一次
      if (so && cache && !sortedGrids.has(grid)) { sortedGrids.add(grid); cache.invalidateCache(); }
      return so;
    }
    const src = embeddedListOf(grid);
    if (!src) return undefined;
    syncEmbedded(grid, src);
    return viewSorts.get(src.uri);
  }
  let sortBusy = false;
  async function togglePageSort(grid, key) {
    if (sortBusy) return;
    sortBusy = true;
    try {
      const { uri: listUri, cache } = artistListOf(grid);
      const src = listUri ? null : embeddedListOf(grid);
      const uri = listUri || src?.uri;
      if (!uri || (listUri && (!cache || !hookListApi()))) {
        WARN("这个列表不能排序：", { uri, cache: !!cache, api: !!listApi });
        notify("这个版本的 Spotify 不支持给这个列表排序", true); return;
      }
      const so = nextSort(viewSorts.get(uri), key);
      if (!so) { viewSorts.delete(uri); viewLast.delete(uri); notify("已恢复原来的顺序"); }
      else {
        installHooks();
        let items;
        try { items = listUri ? await allListItems(uri) : src.all || (src.ref.current.aifOrig || src.ref.current).items.map((x) => x.value); }
        catch (e) { notify("读取歌曲失败：" + e.message, true); return; }
        // 旧的列表里歌曲自带播放量
        const uris = items.filter((it) => isSong(it) && !(key === "plays" && it.playcount)).map((it) => it.uri);
        if (!(await loadSortData(key, uris))) return;
        viewSorts.set(uri, so);
      }
      if (listUri) { sortedGrids.add(grid); cache.invalidateCache(); }
      scheduleCols();
    } finally { sortBusy = false; }
  }
  function artistHeader(grid, cellRow, heads) {
    const so = pageSort(grid);
    let bar = grid.querySelector(":scope > .aif-arth");
    if (!bar) {
      bar = document.createElement("div"); bar.className = "aif-arth";
      const cs = getComputedStyle(cellRow);
      bar.style.padding = `0 ${cs.paddingRight || 0} 0 ${cs.paddingLeft || 0}`; bar.style.columnGap = cs.columnGap;
    }
    if (grid.firstChild !== bar) grid.insertBefore(bar, grid.firstChild);
    bar.querySelectorAll(".aif-colh").forEach((h) => { if (!heads.some(([k]) => k === h.dataset.k)) h.remove(); });
    for (const [key, col] of heads) {
      let h = bar.querySelector(`[data-k="${key}"]`);
      if (!h) {
        h = document.createElement("div"); h.className = "aif-col aif-colh"; h.dataset.k = key; h.setAttribute("role", "columnheader");
        h.style.gridRow = "1";
        h.addEventListener("click", (e) => { e.stopPropagation(); togglePageSort(grid, key); });
        bar.appendChild(h);
      }
      if (h.style.gridColumnStart !== col) h.style.gridColumnStart = col;
      setHeader(h, so, key, " ⇅");
    }
  }
  function applyArtistCols() {
    const cols = COLS.filter((c) => c.key === "date" && settings.showDateColumn); // 播放次数 Spotify 自带
    for (const grid of document.querySelectorAll(GRID_SEL)) {
      if (swapping.has(grid)) continue;
      if (grid.querySelector('[role="columnheader"]:not(.aif-col)')) { clearCols(grid); continue; }
      let tpl = "", first = null, heads = [];
      for (const row of grid.querySelectorAll('[role="row"]')) {
        const cellRow = cellRowOf(row), cells = nativeCells(cellRow);
        if (cells.length < 3) continue; // 窗口太窄，只剩歌名和时长，放不下
        const u = rowUri(cellRow, 20);
        if (!isTrackUri(u)) continue;
        // 列宽：# | 标题 | 播放次数 | 发行日期 | 时长
        if (!tpl) {
          const mids = cells.length - 3;
          first = cellRow;
          if (mids) heads.push(["plays", "var1"]);
          tpl = "[index] var(--index-column-width,16px) [first] minmax(120px,4fr) ";
          for (let i = 1; i <= mids; i++) tpl += `[var${i}] minmax(80px,2fr) `;
          cols.forEach((c, i) => { tpl += `[var${mids + 1 + i}] ${c.width} `; heads.push([c.key, `var${mids + 1 + i}`]); });
          tpl += "[last] minmax(110px,1fr)";
        }
        fillRow(cellRow, cols, cells[cells.length - 1], u);
      }
      if (!heads.length) { clearCols(grid); continue; }
      if (grid.style.getPropertyValue("--aif-grid") !== tpl) grid.style.setProperty("--aif-grid", tpl);
      if (!grid.hasAttribute("data-aif-grid")) grid.setAttribute("data-aif-grid", "1");
      artistHeader(grid, first, heads);
    }
  }
  const GRID_SEL = '.main-view-container .main-trackList-indexable, .main-view-container [role="grid"][aria-colcount]';
  // Spotify 自带的播放量表头（专辑页、排行榜歌单）：点击由下面的监听处理，这里只标出箭头
  function markNativePlays(grid, so) {
    const header = grid.querySelector(HEADER_SEL);
    const h = header && nativeCells(header).find((x) => isNativeCol(x, "PLAYS"));
    if (!h) return false;
    const v = so?.key === "plays" ? so.dir : "none", tip = sortTip(so, "plays");
    if (h.dataset.aifPlays !== v) h.dataset.aifPlays = v;
    if (h.title !== tip) h.title = tip;
    return true;
  }
  function applyCols() {
    document.querySelectorAll(GRID_SEL).forEach(fixAddedDates);
    if (isArtistPage()) { applyArtistCols(); return; }
    const grid = document.querySelector(GRID_SEL);
    if (!grid) return;
    if (albumUri()) { clearCols(grid); markNativePlays(grid, pageSort(grid)); return; }
    const uri = currentUri();
    if (!uri) { clearCols(grid); return; }
    const header = grid.querySelector(HEADER_SEL);
    if (!header) return;
    const natives = nativeCells(header);
    if (natives.length < 3) return;
    const so = viewSorts.get(uri);
    const hasPlays = markNativePlays(grid, so); // 排行榜歌单自带播放量，不重复加
    const cols = COLS.filter((c) => settings[c.setting] && !(c.key === "plays" && hasPlays));
    if (!cols.length) { clearCols(grid); return; }
    // 表头
    placeCells(header, cols, header.querySelector(".main-trackList-rowSectionEnd") || natives[natives.length - 1], (h, col) => {
      h.classList.add("aif-colh");
      h.setAttribute("role", "columnheader");
      h.addEventListener("click", (e) => { e.stopPropagation(); toggleSort(col.key); });
    });
    for (const col of cols) setHeader(header.querySelector(`:scope > .aif-colh[data-k="${col.key}"]`), so, col.key);
    // 列宽：# | 标题 | 原有中间列… | 播放量 | 发行日期 | 时长
    const hasIndex = natives[0].classList.contains("main-trackList-rowSectionIndex") || natives[0].textContent.trim() === "#";
    const mids = natives.length - (hasIndex ? 1 : 0) - 2;
    let tpl = hasIndex ? "[index] var(--index-column-width,16px) " : "";
    tpl += "[first] minmax(180px,4fr) ";
    for (let i = 1; i <= mids; i++) tpl += `[var${i}] minmax(80px,2fr) `;
    cols.forEach((c, i) => { tpl += `[var${mids + 1 + i}] ${c.width} `; });
    tpl += "[last] minmax(110px,1fr)";
    if (grid.style.getPropertyValue("--aif-grid") !== tpl) grid.style.setProperty("--aif-grid", tpl);
    if (!grid.hasAttribute("data-aif-grid")) grid.setAttribute("data-aif-grid", "1");
    const total = natives.length + cols.length;
    if (grid.getAttribute("aria-colcount") !== String(total)) grid.setAttribute("aria-colcount", String(total));
    // 每一行
    for (const row of grid.querySelectorAll('[role="row"]')) {
      if (row === header || row.contains(header)) continue;
      const cellRow = cellRowOf(row), cells = nativeCells(cellRow);
      if (cells.length < 3) continue;
      fillRow(cellRow, cols, cellRow.querySelector(":scope > .main-trackList-rowSectionEnd") || cells[cells.length - 1], rowUri(row));
    }
  }
  async function toggleSort(key) {
    const uri = currentUri();
    if (!uri || sortBusy) return;
    sortBusy = true;
    try {
      const so = nextSort(viewSorts.get(uri), key);
      if (!so) { viewSorts.delete(uri); viewLast.delete(uri); notify("已恢复原来的顺序"); }
      else {
        // 要先拿到整个歌单每首的数据
        installHooks();
        let raw;
        try { raw = await fetchAllRaw(uri); } catch (e) { notify("读取歌单失败：" + e.message, true); return; }
        if (!(await loadSortData(key, raw.map((it) => it.uri)))) return;
        viewSorts.set(uri, so);
      }
      refreshNativeView(uri);
      scheduleCols();
    } finally { sortBusy = false; }
  }
  document.addEventListener("click", (e) => {
    const hdr = e.target?.closest?.('[role="columnheader"]');
    if (!hdr || hdr.classList.contains("aif-colh")) return;
    const uri = currentUri();
    // Spotify 自带的播放量表头
    if (hdr.dataset.aifPlays && (uri || albumUri())) {
      e.stopPropagation();
      if (uri) toggleSort("plays"); else togglePageSort(hdr.closest('[role="grid"]'), "plays");
      return;
    }
    // 点 Spotify 自己的其他表头（标题、添加日期…）时，取消我们的排序
    if (uri && viewSorts.has(uri)) { viewSorts.delete(uri); viewLast.delete(uri); setTimeout(() => { refreshNativeView(uri); scheduleCols(); }, 0); }
  }, true);
  new MutationObserver(() => scheduleCols()).observe(document.querySelector(".main-view-container") || document.body, { childList: true, subtree: true });
  Platform.History.listen(() => setTimeout(scheduleCols, 300));

  // 播放栏
  const npCache = new Map(); // uri -> { date, bpm, energy, genres }
  async function npData(uri) {
    if (npCache.has(uri)) return npCache.get(uri);
    const id = idOf(uri);
    const rec = findRecord(uri);
    const out = { date: rec?.meta?.date || dateOf(uri) || null, bpm: rec?.f?.tempo ?? null, energy: rec?.f?.energy ?? null, valence: rec?.f?.valence ?? null, genres: rec?.genres?.slice(0, 8) || [] };
    const jobs = [];
    if (!out.date) jobs.push(fetchTrackMeta(id).then((m) => { out.date = m?.date || null; if (m?.date) relDates.set(uri, m.date); }).catch(() => {}));
    if (out.bpm == null) jobs.push(fetchSpotifyFeatures(id).then((f) => { if (f) { out.bpm = f.tempo ?? null; out.energy = f.energy ?? null; out.valence = f.valence ?? null; } }).catch(() => {}));
    if (!out.genres.length) jobs.push((async () => {
      const g = new Set();
      try { for (const x of (await fetchSpotifyTrackGenres([uri])).get(uri) || []) g.add(String(x).toLowerCase()); } catch (_) {}
      const aids = (Spicetify.Player?.data?.item?.artists || []).map((a) => a.uri?.split(":")[2]).filter(Boolean).slice(0, 3);
      if (aids.length) try { for (const v of (await fetchArtistCloud(aids)).values()) for (const x of [...(v.spotify || []), ...(v.lastfm || []).slice(0, 4)]) g.add(String(x).toLowerCase()); } catch (_) {}
      out.genres = [...g].filter((x) => !MOOD_TAGS[normTag(x)]).slice(0, 8);
    })());
    await Promise.all(jobs);
    npCache.set(uri, out);
    return out;
  }
  const titleCase = (t) => t.replace(/\b\w/g, (c) => c.toUpperCase());
  let npRun = 0;
  async function renderNpInfo() {
    const run = ++npRun;
    document.querySelectorAll(".aif-np,.aif-npg").forEach((el) => { if (!settings.showNpInfo) el.remove(); });
    const item = Spicetify.Player?.data?.item;
    const uri = item?.uri;
    if (!settings.showNpInfo || !isTrackUri(uri)) { document.querySelectorAll(".aif-np,.aif-npg").forEach((el) => el.remove()); return; }
    const d = await npData(uri);
    if (run !== npRun || Spicetify.Player?.data?.item?.uri !== uri) return;
    const bar = document.querySelector(".main-nowPlayingBar-left, [data-testid='now-playing-bar']");
    const scope = (bar || document).querySelector(".main-nowPlayingWidget-nowPlaying, [data-testid='now-playing-widget']") || bar;
    if (!scope) return;
    // 找歌名那一行和歌手那一行（不同版本 Spotify 结构不一样）
    const titleLink = scope.querySelector('[data-testid="context-item-info-title"]') || scope.querySelector('[data-testid="context-item-link"]') || scope.querySelector('a[href^="/track/"], a[href^="/album/"]');
    const artistNode = scope.querySelector('[data-testid="context-item-info-subtitles"], [data-testid$="-byline"]') || scope.querySelector('a[href^="/artist/"]');
    let info = scope.querySelector(".main-nowPlayingWidget-trackInfo, .main-trackInfo-container");
    if (!info && titleLink && artistNode) { let c = titleLink.parentElement; while (c && c !== scope && !c.contains(artistNode)) c = c.parentElement; info = c; }
    const rowOf = (node) => { if (!node || !info) return null; let c = node; while (c && c.parentElement !== info) c = c.parentElement; return c; };
    const titleRow = scope.querySelector(".main-trackInfo-name") || rowOf(titleLink);
    const artistRow = scope.querySelector(".main-trackInfo-artists") || rowOf(artistNode);
    const parts = [d.date, d.bpm != null ? `${Math.round(d.bpm)} BPM` : "", d.energy != null ? `能量 ${d.energy}` : "", d.valence != null ? `情绪 ${d.valence}` : ""].filter(Boolean);
    if (titleRow) {
      let el = titleRow.querySelector(":scope > .aif-np");
      if (!el) {
        el = document.createElement("span"); el.className = "aif-np";
        const cs = getComputedStyle(titleRow);
        if (!/flex|grid/.test(cs.display)) { titleRow.style.display = "flex"; titleRow.style.alignItems = "center"; titleRow.style.minWidth = "0"; }
        const nat = titleRow.querySelector('[data-encore-id="text"]') || titleLink;
        if (nat) { const ns = getComputedStyle(nat); el.style.fontSize = ns.fontSize; el.style.lineHeight = ns.lineHeight; }
        titleRow.appendChild(el);
      }
      const html = parts.map((x) => `<span>• ${esc(x)}</span>`).join("");
      if (el.innerHTML !== html) el.innerHTML = html;
    }
    if (info) {
      let g = info.querySelector(":scope > .aif-npg");
      if (!g) { g = document.createElement("div"); g.className = "aif-npg"; }
      // 放在歌手那一行下面
      if (artistRow && artistRow.parentElement === info) { if (artistRow.nextElementSibling !== g) artistRow.after(g); }
      else if (g.parentElement !== info) info.appendChild(g);
      const txt = d.genres.map(titleCase).join(", ");
      if (g.textContent !== txt) { g.textContent = txt; g.title = txt; }
    }
  }
  try { Spicetify.Player.addEventListener("songchange", () => setTimeout(renderNpInfo, 300)); } catch (_) {}
  setInterval(() => { // Spotify 重画播放栏时会把我们的信息冲掉，定时补回
    if (!settings.showNpInfo || !isTrackUri(Spicetify.Player?.data?.item?.uri)) return;
    if (!document.querySelector(".aif-np") || !document.querySelector(".aif-npg")) renderNpInfo();
  }, 1500);
  setTimeout(renderNpInfo, 1500);

  window.AIFilter = { isDerivative, version: VERSION, analyses, filters, viewFilters, settings, matches, facetsOf, finalizeRecord, emptyFilter, tagTrack, cleanTags, soundsOf, spliceQuery, tagPrompt: TAG_SYSTEM };
  LOG(`v${VERSION} 已加载`);
})();
