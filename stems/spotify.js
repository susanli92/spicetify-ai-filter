// Spotify 部分只用歌曲信息：封面、链接、官方播放器、正在播放的歌名。不取音频。
const KEY = "stems:sp";
export const redirectUri = () => location.origin + location.pathname;
const load = () => { try { return JSON.parse(localStorage[KEY] || "{}"); } catch (_) { return {}; } };
const save = (o) => { localStorage[KEY] = JSON.stringify(o); };
export const clientId = () => load().id || "";
export const connected = () => !!load().refresh;
export const disconnect = () => save({ id: clientId() });
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export async function login(id) {
  const verifier = b64u(crypto.getRandomValues(new Uint8Array(48))), state = b64u(crypto.getRandomValues(new Uint8Array(12)));
  save({ id });
  sessionStorage.spAuth = JSON.stringify({ verifier, state, hash: location.hash });
  const challenge = b64u(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  location.href = `https://accounts.spotify.com/authorize?${new URLSearchParams({ client_id: id, response_type: "code", redirect_uri: redirectUri(), scope: "user-read-currently-playing", state, code_challenge_method: "S256", code_challenge: challenge })}`;
}
async function token(body) {
  const id = clientId();
  const res = await fetch("https://accounts.spotify.com/api/token", { method: "POST", body: new URLSearchParams({ client_id: id, ...body }) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) { if (res.status === 400) disconnect(); throw new Error(`Spotify 登录失败：${j.error_description || res.status}`); }
  save({ id, access: j.access_token, refresh: j.refresh_token || load().refresh, until: Date.now() + (j.expires_in - 60) * 1000 });
}
// 从 Spotify 登录页跳回来时调用；返回 true 表示刚连上
export async function finishLogin() {
  const q = new URLSearchParams(location.search);
  if (!q.has("state") || !(q.has("code") || q.has("error"))) return false;
  let saved = {};
  try { saved = JSON.parse(sessionStorage.spAuth || "{}"); } catch (_) {}
  delete sessionStorage.spAuth;
  history.replaceState(null, "", location.pathname + (saved.hash || ""));
  if (q.get("error")) throw new Error("没有连上 Spotify：授权被取消了");
  if (!saved.state || saved.state !== q.get("state")) throw new Error("登录信息对不上，请再连接一次");
  await token({ grant_type: "authorization_code", code: q.get("code"), redirect_uri: redirectUri(), code_verifier: saved.verifier });
  return true;
}
let refreshing = null;
async function api(path) {
  if (Date.now() > (load().until || 0)) await (refreshing ||= token({ grant_type: "refresh_token", refresh_token: load().refresh }).finally(() => { refreshing = null; }));
  const res = await fetch(`https://api.spotify.com/v1${path}`, { headers: { Authorization: `Bearer ${load().access}` } });
  if (res.status === 204) return null;
  if (!res.ok) throw new Error({ 401: "Spotify 登录过期了，请重新连接", 403: "Spotify 拒绝了请求，确认应用是用你自己的 Premium 账号建的", 429: "Spotify 请求太频繁，过一会儿再试" }[res.status] || `Spotify 出错（${res.status}）`);
  return res.json();
}
// 本地歌曲没有 id
const pack = (t) => ({ id: t.id || "", title: t.name, artist: (t.artists || []).map((a) => a.name).filter(Boolean).join(", "), cover: t.album?.images?.[0]?.url || "" });
export async function nowPlaying() {
  const j = await api("/me/player/currently-playing");
  return j?.item && j.currently_playing_type === "track" ? pack(j.item) : null;
}
export async function searchTracks(title, artist) {
  const j = await api(`/search?${new URLSearchParams({ q: `${title} ${artist || ""}`.trim(), type: "track", limit: 10 })}`);
  return (j?.tracks?.items || []).filter((t) => t?.id).map(pack);
}
export const trackId = (uri) => (String(uri || "").match(/^spotify:track:([A-Za-z0-9]{22})$/) || [])[1] || "";
// 不登录也能拿封面
export async function coverOf(id) {
  try { return (await (await fetch(`https://open.spotify.com/oembed?url=https://open.spotify.com/track/${id}`)).json()).thumbnail_url || ""; } catch (_) { return ""; }
}
