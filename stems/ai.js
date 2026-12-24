// 让 AI 听整首歌，按插件「音色乐器分析」的格式写出每种音色。Key 只存在这个浏览器里，直接发给对应的服务商。
export const PROVIDERS = {
  gemini: { name: "Gemini", model: "gemini-3.8-flash" },
  openai: { name: "OpenAI", model: "gpt-6.3-astra" },
  doubao: { name: "豆包", model: "doubao-seed-2-2-turbo-261215" },
};

// 和 ai-filter.js 的 PROD_SYSTEM 一样，只多了时间点。那边改了，这里也要跟着改
const SYSTEM = [
  "你是一位资深音乐制作人和音色设计师，擅长听出一首歌里每个声部用了什么乐器、什么音色。",
  "请从头到尾听完这首歌，逐类列出用到的音色和乐器。只分析音色乐器，不要写曲风总结、和弦进行、编曲结构、混音评价或制作建议。",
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
  "同一个声音只放进最合适的一类，不要重复写。某一类没听到，就在标题下写「没听到」，不要为了凑满而编。",
  "以实际听到的声音为准，不要按曲风或歌曲数据去猜该有什么乐器。听不准的在那一条末尾标「（不确定）」，并写出最可能的一两种。只能描述类型，不要断言用了哪个插件、预设或采样包。",
  "底鼓、军鼓、闭镲、开镲、沙锤等各写一条；主唱、贴着主唱的叠唱、和声各写一条，名称里写明是主唱、叠唱还是和声。前奏、副歌、间奏里才出现的音色也要写。",
  "在全部音色里（不算结构）挑出 3 到 5 个最有辨识度、最值得制作人记住的，在那一条的最前面加 ★，格式：- ★ **名称**：说明。尽量选不同类别，普通的底鼓、镲片不用选。",
  "最后再写一个「### 结构」：从头到尾把整首歌分段，按时间顺序每段一条，首尾相接、不留空，第一段从 0:00 开始，最后一段到结尾。段名用 Intro（前奏）、Verse（主歌）、Pre-Chorus（导歌）、Chorus（副歌）、Post-Chorus（副歌后）、Bridge（桥段）、Interlude（间奏）、Outro（尾奏）；电子音乐用 Build-up（铺垫）、Drop（高潮）、Breakdown（回落）更合适就用这些。同名的加编号，如 Verse 1、Verse 2。冒号后用一句话说这一段加了或少了哪些声音。判断不准的在段名后加「（不确定）」。",
  "每一条（音色）的最末尾写上它出现的时间，放在同一个方括号里，格式固定为 [分:秒-分:秒, 分:秒-分:秒]：第一段是它最清楚的地方，4 到 10 秒长；后面再列出它在歌里其他出现的大段，最多 5 段，从头到尾都有的就写一整段。例如 [1:02-1:09, 0:32-1:04, 2:10-2:40]。只在一处出现就只写一段。结构的每一条只写这一段的起止时间，长度不限。时间从这段音频的开头算起。",
].join("\n");

// 逐轨精听用：只问这一轨可能有的几类
const TRACKS = { drums: ["鼓", "鼓"], vocals: ["人声", "人声"], bass: ["贝斯", "Bass"], guitar: ["吉他", "Lead|Chord|Pad|其他"], piano: ["钢琴和电钢琴", "Lead|Chord|Pad|其他"], other: ["其他乐器（去掉鼓、人声、贝斯、吉他、钢琴之后剩下的，主要是合成器、弦乐、管乐、音效）", "Lead|Chord|Pad|FX|其他"] };
export function trackPrompt(track) {
  const [name, cats] = TRACKS[track], keep = new RegExp(`^### (${cats})(（|$)`);
  return [
    `这段音频不是完整的歌，是用软件从一首歌里单独拆出来的「${name}」这一轨。只写这一轨里真正属于它的声音。`,
    "别的乐器漏进来的残留、拆分留下的金属感和断断续续的杂音都不是音色，不要写。整段几乎没有声音，就在标题下写「没听到」。",
    ...SYSTEM.split("\n").filter((x) => (x.startsWith("### ") ? keep.test(x) : !/^(最后再写一个「### 结构」|在全部音色里)/.test(x))),
  ].join("\n");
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

// 返回 Markdown。b64 是 MP3；给了 track 就是只听拆出来的那一轨
export async function describeSong({ provider, key, song, b64, seconds, track }) {
  const system = track ? trackPrompt(track) : SYSTEM;
  const model = PROVIDERS[provider].model;
  const text = `${song ? `歌曲：${song}\n` : ""}音频长 ${Math.floor(seconds / 60)} 分 ${Math.round(seconds % 60)} 秒。`;
  let out;
  if (provider === "gemini") {
    const j = await post(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { "x-goog-api-key": key }, {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ inline_data: { mime_type: "audio/mpeg", data: b64 } }, { text }] }],
    });
    out = (j.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join("");
  } else {
    const base = provider === "openai" ? "https://api.openai.com/v1" : "https://ark.cn-beijing.volces.com/api/v3";
    const j = await post(`${base}/responses`, { Authorization: `Bearer ${key}` }, {
      model, instructions: system,
      input: [{ role: "user", content: [{ type: "input_audio", audio_url: `data:audio/mpeg;base64,${b64}` }, { type: "input_text", text }] }],
    });
    out = j.output_text || (j.output || []).filter((x) => x.type === "message").flatMap((x) => x.content || []).map((c) => c.text || "").join("");
  }
  if (!/^\s*#{1,6}\s/m.test(out)) throw new Error("AI 没有按格式返回，再试一次");
  return out;
}
