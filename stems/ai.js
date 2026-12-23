// 让 AI 听某一轨，说出里面有哪些音色、大概在第几秒。Key 只存在这个浏览器里，直接发给对应的服务商。
const NAMES = { drums: "鼓和打击乐", bass: "贝斯", other: "其他（合成器、弦乐、管乐、音效等混在一起）", vocals: "人声", guitar: "吉他", piano: "钢琴 / 电钢琴" };
export const PROVIDERS = {
  gemini: { name: "Gemini", model: "gemini-3.8-flash" },
  openai: { name: "OpenAI", model: "gpt-6.3-astra" },
  doubao: { name: "豆包", model: "doubao-seed-2-2-turbo-261215" },
};

const SYSTEM = [
  "你是音色设计师，正在帮人练耳朵、记音色。你会听到一首歌用分轨模型拆出来的其中一轨。",
  "列出这一轨里能分辨出的每一种声音。分轨不完美：可能有别的乐器漏进来，或带水声一样的失真，这些不要当成音色来写。",
  "乐器要说到具体种类，例如 Rhodes 类电钢、钢弦指弹木吉他、锯齿波 supersaw、808 底鼓。只描述类型，不要断言用了哪个插件或采样包。",
  "category 从这些里选：底鼓、军鼓/拍手、通鼓、闭镲、开镲、沙锤、其他打击乐、主唱、叠唱、和声、Lead、Chord、Pad、FX、Bass、Pluck/琶音、弦乐、管乐、其他。",
  "能分开的就分开写，不要合成一条：闭镲、半开镲、沙锤各写一条；主唱、贴着主唱的叠唱、高低音和声各写一条；同时有两种合成器也各写一条。",
  "listen 写一句怎么认出它：耳朵该注意什么特征（起音快慢、明暗、颗粒感、延音、声像位置）。",
  "start 和 end 是这段音频里它最清楚的时间，单位秒，从 0 开始，2 到 8 秒长。",
  "以实际听到的为准，听不准就在 name 后面加「（不确定）」。没有内容就返回空数组。",
  '用中文，只输出 JSON：{"sounds":[{"category":"","name":"中文名（英文常用名）","listen":"","start":0,"end":4}]}',
].join("\n");

function parse(text) {
  const s = String(text || ""), a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a < 0 || b < a) throw new Error("AI 没有按格式返回，再试一次");
  const list = JSON.parse(s.slice(a, b + 1)).sounds;
  return (Array.isArray(list) ? list : []).slice(0, 12).map((x) => ({
    category: String(x.category || "其他"), name: String(x.name || ""), listen: String(x.listen || ""),
    start: Number(x.start) || 0, end: Number(x.end) || 0,
  })).filter((x) => x.name);
}
async function post(url, headers, body) {
  let res;
  try { res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }); }
  catch (_) { throw new Error("连不上 AI 接口，检查网络，或换一家试试"); }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const why = { 401: "Key 无效", 403: "Key 没有权限", 404: "找不到模型", 429: "调用太频繁或额度用完" }[res.status] || `出错（${res.status}）`;
    throw new Error(why + (j.error?.message ? `：${String(j.error.message).slice(0, 160)}` : ""));
  }
  return j;
}

export async function describeStem({ provider, key, stem, song, wavB64, seconds }) {
  const model = PROVIDERS[provider].model;
  const text = `这一轨是：${NAMES[stem]}。${song ? `歌曲：${song}。` : ""}音频长 ${Math.round(seconds)} 秒。`;
  if (provider === "gemini") {
    const j = await post(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { "x-goog-api-key": key }, {
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: "user", parts: [{ inline_data: { mime_type: "audio/wav", data: wavB64 } }, { text }] }],
      generationConfig: { responseMimeType: "application/json" },
    });
    return parse((j.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join(""));
  }
  const base = provider === "openai" ? "https://api.openai.com/v1" : "https://ark.cn-beijing.volces.com/api/v3";
  const j = await post(`${base}/responses`, { Authorization: `Bearer ${key}` }, {
    model, instructions: SYSTEM,
    input: [{ role: "user", content: [{ type: "input_audio", audio_url: `data:audio/wav;base64,${wavB64}` }, { type: "input_text", text }] }],
  });
  return parse(j.output_text || (j.output || []).filter((x) => x.type === "message").flatMap((x) => x.content || []).map((c) => c.text || "").join(""));
}
