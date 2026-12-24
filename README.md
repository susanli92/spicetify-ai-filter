# ✨ AI Filter — Spotify 歌单 AI 筛选（Spicetify 插件）

在 Spotify 歌单页的排序按钮旁边加一个 **AI 筛选** 按钮：

- **筛选**：风格（可包含/排除）、氛围/情绪、BPM（含半速/倍速）、能量、情绪值、舞动性、原声度、发行年份、热度（都是双滑块）、纯音乐/人声、Camelot 调性、艺人、关键词。结果直接显示在原歌单里，播放也只播筛选结果，不新建歌单、不改动歌单。
- **AI 筛选**：用一句话描述想要的歌，AI 转成筛选条件；需要"感觉"判断时可让 AI 逐首挑。支持 Gemini、Claude、DeepSeek / OpenAI 兼容接口。
- **听歌标签**：AI 直接听歌（Spotify 30 秒试听，拿不到就让 Gemini 读 YouTube 上的公开视频），生成以情绪和场景为主的中文标签和一句画面感描述。可以听歌时自动分析、右键歌曲分析，或批量给歌单打标签；标签会出现在筛选页的「场景」里，AI 筛选也会用到。需要 Gemini Key。
- **音色乐器分析**：让豆包 / OpenAI / Gemini 听正在播放的歌，按「鼓 → 人声 → Lead → Chord → Pad → FX → Bass → 其他」逐类列出用了什么音色的乐器（比如哪种电钢琴、哪种木吉他）。在「正在听」页或右键歌曲使用，需要火山方舟 API Key。
- **拆开听每种乐器**：[网页](https://susanli92.github.io/spicetify-ai-filter/stems/)，选一次本地音乐文件夹，左边看文件夹、右边看歌曲（封面、歌名、歌手），可以直接播放；点「分析」把一首歌拆开，每一轨都有播放键：鼓再分底鼓、军鼓、通鼓、短镲、长镲，人声再分主唱、和声，还有吉他、钢琴、贝斯、其他。默认拆整首。填一次 API Key 后，AI 会同时听完整首歌，像插件的音色乐器分析那样写出每种声音是什么、什么质感，放在对应的播放键旁边，并标出 Intro、Verse、Chorus 等段落，点一段就跳过去听。每组可以展开、收起，播放条固定在底部，时间线和所有轨上下对齐。Lead、Pad、FX 没法单独拆出来，会在时间轴上标出它们出现的地方，点一下就循环那几秒。想要更细的说明可以点「逐轨精听」，把每条轨分别发给 AI（费用会高几倍）。每种音色旁边可以一键去 Splice 搜类似素材。听到喜欢的音色点「收藏」就存进「音色本」：保存那几秒的单独声音和原曲、名称、说明，可以按类别放在一起对比、挨个听、改名、写自己的记法、去 Splice 找素材。拆分在你自己的电脑上运行；只有填了 AI Key 才会把歌发给你选的 AI。插件「正在听」页有入口，会带上歌名和音色乐器分析。
- **推荐新歌**：根据筛选结果、整个歌单或正在播放的歌，用 Spotify 电台 + Last.fm 相似歌曲推荐，自动排除歌单里已有和已收藏的歌，可套用当前筛选条件。
- **数据来源**：Spotify 音频特征、ReccoBeats、Spotify 单曲风格、Spotify 艺人风格、EveryNoise、Last.fm（单曲/艺人）、Deezer、Discogs、MusicBrainz。分析结果缓存在本地。

## 一键安装

需要先装好 [Spicetify](https://spicetify.app)。

**Windows（PowerShell）**
```powershell
iwr -useb https://raw.githubusercontent.com/susanli92/spicetify-ai-filter/main/install.ps1 | iex
```

**macOS / Linux**
```bash
curl -fsSL https://raw.githubusercontent.com/susanli92/spicetify-ai-filter/main/install.sh | bash
```

再次运行同一条命令即可更新到最新版。

## 手动安装

1. 下载 [`ai-filter.js`](https://raw.githubusercontent.com/susanli92/spicetify-ai-filter/main/ai-filter.js)
2. 放进 Spicetify 的 Extensions 文件夹（Windows：`%appdata%\spicetify\Extensions`，macOS/Linux：`~/.config/spicetify/Extensions`）
3. 运行 `spicetify config extensions ai-filter.js` 和 `spicetify apply`

## 卸载

```powershell
iwr -useb https://raw.githubusercontent.com/susanli92/spicetify-ai-filter/main/uninstall.ps1 | iex
```
或运行 `spicetify config extensions ai-filter.js-` 然后 `spicetify apply`。

## 设置建议

- 填一个免费的 **Last.fm API Key**（https://www.last.fm/api/account/create），风格和氛围标签会全很多。
- 听电子乐的话，打开 **Discogs** 来源并填 Token（https://www.discogs.com/settings/developers），能分到 Tech House、Melodic Techno 这一级。限速每秒 1 次，第一次分析大歌单比较慢，之后走缓存。
- 听歌打标签需要 **Gemini API Key**（https://aistudio.google.com 免费申请）。想在没有试听片段时用 YouTube，再填一个 **YouTube Data API Key**。
- AI 的 Key 只保存在本机，直接发给你选的服务商。

## 已知限制

- 支持普通歌单和「已点赞的歌曲」。
- 与 Sort-Play 的"视图排序"同时使用可能互相覆盖，用本插件筛选时建议先关掉它。
- 依赖 Spotify 客户端内部接口，Spotify 更新后可能需要修复。出问题请开 Issue，附上 DevTools 控制台里带 `[AI Filter]` 的报错。

## 许可

插件代码 MIT。
