# ✨ AI Filter — Spotify 歌单 AI 筛选（Spicetify 插件）

在 Spotify 歌单页的排序按钮旁边加一个 **AI 筛选** 按钮：

- **筛选**：风格（可包含/排除）、氛围/情绪、BPM（含半速/倍速）、能量、情绪值、舞动性、原声度、发行年份、热度（都是双滑块）、纯音乐/人声、Camelot 调性、艺人、关键词。结果直接显示在原歌单里，播放也只播筛选结果，不新建歌单、不改动歌单。
- **AI 筛选**：用一句话描述想要的歌，AI 转成筛选条件；需要"感觉"判断时可让 AI 逐首挑。支持 Gemini、Claude、DeepSeek / OpenAI 兼容接口。
- **听歌标签**：AI 直接听歌（Spotify 30 秒试听，拿不到就让 Gemini 读 YouTube 上的公开视频），生成以情绪和场景为主的中文标签和一句画面感描述。可以听歌时自动分析、右键歌曲分析，或批量给歌单打标签；标签会出现在筛选页的「场景」里，AI 筛选也会用到。需要 Gemini Key。
- **音色 / 乐器筛选**：按编曲角色分成 Drums（鼓与打击乐）、Bass（贝斯）、Vocal（人声）、Melody（旋律与和声），保留音色特点，如 Crisp Electronic Pluck（清脆电子拨弦）。各大类都可以点标题收起。点播放栏上方卡片、「正在听」页或模型对比测试里的音色或风格，会在浏览器打开 Splice 搜类似素材，并一直用同一个标签页（要留着「Splice 中转页」）。
- **音色乐器分析**：让豆包 / OpenAI / Gemini 听正在播放的歌，按「鼓 → 人声 → Lead → Chord → Pad → FX → Bass → 其他」逐类列出用了什么音色的乐器（比如哪种电钢琴、哪种木吉他）。在「正在听」页或右键歌曲使用，需要火山方舟 API Key。
- **拆开听每种乐器**：「正在听」页有入口，会带上歌名和音色乐器分析，打开[拆开听](https://susanli92.github.io/music-stems/)网页，把本地歌曲拆成一件件乐器单独听。它是独立项目：[music-stems](https://github.com/susanli92/music-stems)。
- **播放量和发行日期**：歌单、已点赞的歌曲里多两列「播放量」「发行日期」，点表头排序（大→小、小→大、原顺序），播放也按这个顺序。专辑页和音乐人主页自带的播放量同样能点来排序。「添加日期」统一写成 2025-10-20。
- **移到歌单最顶**：点播放栏右下角的向上箭头，把正在听的歌移到它所在歌单的第一首（会真的改歌单顺序，只对你能编辑的歌单有效）。
- **打开正在播放的歌单**：点播放栏右下角的列表箭头按钮，直接进入正在听的歌所在的歌单（从专辑或音乐人主页放的就打开那一页）。
- **推荐新歌**：点播放栏右下角的星星按钮直接打开，默认根据正在播放的歌（也可以选筛选结果或整个歌单），用 Spotify 电台 + Last.fm 相似歌曲找歌，再按风格、声音和你的口味挑最像的，自动排除歌单里已有和已收藏的歌，不推 remix、Extended Mix、翻唱、现场等改编版，可以选发行年份（默认 2026）。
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
