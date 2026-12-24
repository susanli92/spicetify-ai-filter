# AI Filter（AI 歌单筛选）· 开发笔记

给接手开发的人（包括新对话里的 Claude）看的：现状、结构、结论、待办。每完成一件事都更新这里再推送。

## 用户与约定

- 用户用中文交流，回复一律中文；Windows + Spotify 桌面版 + Spicetify，时区 Asia/Seoul。
- 仓库公开：https://github.com/susanli92/spicetify-ai-filter
- 提交身份：`git -c user.name="susanli92" -c user.email="susanli92@users.noreply.github.com" commit`
- 推送：`timeout 90 git -c push.negotiate=true push`
- 改动在 `claude/...` 分支上开 PR，测试通过后**直接合并到 main**，不用再问用户（用户 2026-12-22 明确说过默认合并）。
- 每次改动都要同时改两处版本号：`ai-filter.js` 开头的 `// VERSION:` 和 `const VERSION`。改了 `stems/` 时，`stems/index.html` 底部和 `worker.js` 开头的 `?v=` 也要一起改（`stems.mjs` 会检查）。
- 用户更新方式（PowerShell）：`iwr -useb https://raw.githubusercontent.com/susanli92/spicetify-ai-filter/main/install.ps1 | iex`，然后完全退出 Spotify 再打开。
- 临时关闭插件：`spicetify config extensions ai-filter.js-` + `spicetify apply`；去掉 `-` 再运行就是重新打开。
- **绝不**把任何 API Key 写进仓库。Key 只存在用户的 Spotify 里（localStorage + IndexedDB），由插件直接发给各家接口。导出的设置文件含 Key，不能分享。

## 当前版本：v0.9.22

## 文件

- `ai-filter.js`：整个插件（单文件，约 3600 行）
- `install.ps1` / `install.sh` / `uninstall.ps1`：一键安装 / 卸载
- `manifest.json`、`README.md`（中文用户说明）、`LICENSE`（MIT）
- `stems/`：独立网页「拆开听」（GitHub Pages），见下文
- `tests/`：jsdom 模拟环境测试，见下文

## 功能一览

- **歌单页「AI 筛选」按钮 + 右侧面板**，分「筛选 / AI 筛选 / 正在听 / 推荐 / 设置」五页。
- **筛选**：风格（可按来源勾选）、氛围/情绪（来源可选：AI 听歌 / Spotify 音频数据 / 平台标签）、场景（按关键词归类，会自动学习新关键词）、音色/乐器（按大类归并）、BPM/能量/舞动/情绪值/原声度/年份/热度双滑块、人声。结果直接显示在原歌单里，不新建歌单。支持「已点赞的歌曲」。
- **AI 筛选**：用自然语言描述，转成筛选条件；需要时让 AI 逐首挑。
- **AI 听歌打标签**：情绪、场景、风格、音色、描述。音频来源依次是：Spotify 30 秒试听 → YouTube（只有 Gemini 能用）→ 按歌名推测。
  - 本地歌曲：先按歌名+艺人去 Spotify 曲库找同一首，借用那首的试听；找不到再走 YouTube 或推测。
  - 打标签用的模型可选豆包 / OpenAI / Gemini；每个标签记录了是哪个模型打的（`tags.model`），所以可以「只重打不是当前模型打的」或「全部重打」。
- **音色乐器分析**（v0.9.14 之前叫「音乐制作分析」，代码里仍用 `prod` 命名）：按 鼓 → 人声 → Lead → Chord → Pad → FX → Bass → 其他 逐类列出具体音色和乐器，不再写节奏、和声、编曲、混音和制作建议（用户 2026-12-24 要求）。提示词是 `PROD_SYSTEM`；改输出格式时把 `PROD_VER` 加 1，旧格式的缓存就不再显示。可选豆包 / OpenAI（中等思考（默认）、少量思考、深度思考）/ Gemini。
- **拆开听每种乐器**（v0.9.15）：「正在听」页的链接，打开 `stems/` 网页，只带歌名、歌手、Spotify 地址和已有的音色乐器分析（放在 `#s=` 后面，base64url JSON），不带音频和 Key。
- **模型对比测试**：同一段试听让多个模型并排判断。
- **推荐**：用种子歌走 Spotify 电台和 Last.fm 相似歌，被越多种子命中排越前；可套用当前筛选条件。不用 AI。
- **播放栏**：
  - 上方白色标签条，显示完整标签，可收起；点 × 只隐藏当前这首。
  - 歌名旁边显示 `发行日期 · BPM · 能量 · 情绪`，歌手下面一行显示风格。
  - 右下角有「清空播放队列」按钮。
- **歌单列表「发行日期」列**：点表头排序，依次是 新→旧、旧→新、原顺序。点 Spotify 自己的表头会取消日期排序。
- **设置页的「卡顿诊断」**：记录慢操作、卡死前在做什么、Spotify 实际调用了哪些读歌单接口，可「复制诊断信息」。

## 关键技术点

- **视图接管**：把 `PlaylistAPI.getContents`、`PlaylistAPI.getPlaylist`、`PlayerAPI.play`、`LibraryAPI.getTracks` 替换成自己的函数，用来显示筛选/排序结果，播放时也按这个顺序。
  - 原函数在加载时**只记一次**（`ORIG_*`），之后一直直接调用原函数，不在别的插件外面一层层再包。v0.9.1 之前曾和 Sort-Play 互相套娃，导致越来越卡。
  - 有筛选或排序时，有一个看门狗检查接管是否被别的插件覆盖，被覆盖就重新接上，但一分钟最多 5 次。
  - 「已点赞的歌曲」统一写成 `spotify:user:@me:collection`（见 `canon()`）。v0.9.5 才接管 `LibraryAPI.getTracks`。**点赞页筛选还没得到用户确认能正常显示**，不行就让用户发诊断信息，看 Spotify 实际用了哪个接口。
- **刷新原生列表**：通过 React fiber 找到 `itemsCache.invalidateCache()` 调用；找不到就发 `update` 事件。
- **Spotify 内部数据接口**：
  - `spclient metadata/4/track/{hex}`：日期、ISRC、热度、试听 `file_id`
  - `audio-attributes/v1/audio-features`：BPM、能量等
  - MetadataService 的 `extensionKind 6`：单曲风格
  - `inspiredby-mix`：歌曲电台
- **其他数据来源**：
  - Sort-Play 社区缓存（艺人风格 / EveryNoise / Last.fm）
  - Deezer（按 ISRC）
  - MusicBrainz（按 ISRC 批量查，1 次/秒）
  - Discogs（按专辑）
  - ReccoBeats（补 BPM 等）
- **本地存储**：
  - IndexedDB `ai-filter-cache`，有 `tracks`、`artists`、`albums`、`tags` 四个表。标签的键：Spotify 歌用歌曲 ID，本地歌用完整的 `spotify:local:` 地址（`tagKeyOf()`）；音色乐器分析的键是 `prod:{id}`（带格式版本 `v`）。
  - 设置同时存在 localStorage `aif:settings:v1` 和 IndexedDB `ai-filter-settings`，防止丢失。

## 「拆开听」网页（`stems/`）

地址：https://susanli92.github.io/spicetify-ai-filter/stems/ （GitHub Pages，main 分支根目录）。纯静态，没有构建步骤。**仓库改成私有后，免费账号的 Pages 会停掉，网页就打不开。**

- **音频只用用户自己的本地文件**（用户硬盘里约 2000 首）。Spotify 开发者政策禁止把它的音频（包括 30 秒试听）送进机器学习模型，不要改成拿试听来拆。
- `dsp.js` 切块叠加 / WAV / 解析插件分析；`library.js` 选文件夹、读 ID3 / FLAC / M4A 标签和封面、匹配歌名；`spotify.js` 登录（PKCE）、正在播放；`worker.js` 跑模型；`spec.js` 频谱变换和二次拆分；`ai.js` 让 AI 听整首写说明；`book.js` 音色本；`mp3.js` 压 MP3（lamejs，从 jsDelivr 加载）；`app.js` 界面；`sw.js` 补多线程响应头。
- **模型**：HT-Demucs 6s（鼓、贝斯、其他、人声、吉他、钢琴），第一次从 Hugging Face 下载 285 MB，存在 Cache API。有 WebGPU 用显卡，否则用处理器多线程。只能用 `kramp/htdemucs-6s-webgpu-onnx`：`StemSplitio` 原版在 onnxruntime-web 里建不起来（`ConstantOfShape` 没有实现，实测）。Lead / Pad / FX 模型分不开，都在「其他」里，所以加了频段、中间/两侧。
- **二次拆分**（v0.9.18，用户 2026-12-24 要求像插件的音色乐器分析那样细分）：6 轨之后，鼓用 `b33zy/drumsep-v2-onnx`（MIT，168 MB）拆成底鼓、军鼓、通鼓、镲片；人声用 UVR `UVR_MDXNET_KARA_2`（MIT，53 MB，n_fft 5120，输出乘 1.065 是和声，人声减去它是主唱）。镲片再由 `splitCymbals` 按每一下的长短分成短镲、长镲（只是按时间切，同时响的分不开）。二次拆分失败不影响前面 6 轨。
  - 用真实鼓采样拼的 6 套鼓比过：DrumSep 底鼓 17.7 dB、军鼓 7.3、镲片 10.4；LarsNet 是 10.3 / 5.1 / 1.0，而且禁止商用，不要换成它。
  - 分组和插件一样：鼓、人声、Lead、Chord、Pad、FX、Bass、其他。Lead / Pad / FX 没有能拆的模型，AI 说明按类列出音色，▶ 循环「其他乐器」里那几秒，组名旁边写明没有能单独拆的模型。`placeSound` 决定每条音色归哪类、放哪一轨。
  - 每轨的 ▶ 是「只听它」，当前位置没声音会跳到下一次出声处。音量滑块 0 到 2，默认正中间（原音量）。下面几层都没动过时放上一层原来的声音，动了才用细分拼（`gains()`）。
- **AI 说明**（v0.9.19，用户 2026-12-24 明确要求「带说明、什么样的乐器、按插件里分析歌曲那样、默认分析整首」）：点「分析」后和拆分同时进行，把整首压成 128 kbps MP3 一次发给 AI，不再一轨一轨发。提示词 `SYSTEM` 直接抄插件的 `PROD_SYSTEM`，只多了时间点和「### 结构」；改 `PROD_SYSTEM` 时要一起改（`stems.mjs` 会检查）。有单独的轨就写在那一轨下面，没有的自己带 ▶。AI 给的时间那几秒该轨没声音时，自动换成它最响的 6 秒。结果按服务商 + 文件名 + 时长缓存在 IndexedDB（`ai1:` 开头），不重复收费。
  - 一次能听的上限（2026-12 查的官方文档）：OpenAI 20 分钟 / 50 MB，豆包 120 分钟 / 25 MB，Gemini 整个请求 20 MB。所以最多发 14 分钟，超过时页面会写「只听了前 14 分钟」。
  - 没填 Key 时，设置框自动展开并高亮；填好马上开始写。
- **界面**（v0.9.21，用户 2026-12-24 嫌乱，要求每组能展开收起、播放条固定在底部、时间线和所有轨并齐）：每一行都用 `.r` 三栏网格（236px / 时间轴 / 148px），底部时间线 `#line` 也用它，所以左右边对得齐；改宽度时 `.playhead` 的 left / right 要一起改。播放线 `.playhead` 只有一条，竖着穿过所有轨。波形只在有变化时重画，播放时只移动播放线（`moveHead`）。收起的组记在 localStorage `stems:shut`。每条音色占一行，时间轴上标出 AI 给的每一段（`x.spans`，第一段最清楚，最多 6 段），那几秒该轨没声音的会去掉。
- **逐轨精听**（v0.9.21）：用户觉得 AI 说明不准。拆好后可以点按钮，把有声音的每条轨分别发给 AI（`trackPrompt` 只留这一轨可能有的类别），结果存 `aip:`，和听整首的那版可以切换对比。每条轨都按整首时长收费，所以不默认做。**是否真的更准还没验证**，等用户对比。听整首的缓存改用 `ai2:`，旧的 `ai1:` 还能读，只是每条音色只有一段时间。
- **Lead / Chord / Pad 再拆开：试过，都不行**（2026-12-24，用户想「先拆细，再让 AI 判断哪轨是 Lead、Chord、Pad」）。在 4 段合成的电子乐（nullsample-multitrack，有标准分轨）和 2 首真实多轨歌曲上，拿标准分轨算过。样本小，每段只有 4 秒。判断不能补救「几层声音本来就在同一轨」的问题，所以这个思路要先有能拆开的模型：
  - DeFormer S / M（CC-BY-NC 4.0，184 / 610 MB）：12 轨，训练时合成器 Lead、Pad、电钢琴、风琴都归在 `keys` 一轨，实测也是主要进 `keys`（S 跑了 6 段，M 只跑了 1 段真实歌曲）。已有别人转好的 ONNX（`sfrav/DeFormer_*_onnx_split`），没在网页里试。没有显卡时 S 每 4 秒要算两分多钟。它的好处只是多分出原声/电吉他、管乐、弦乐。
  - MVSep Mega 53（MIT，每种乐器一个 78 MB）：`synth` 轨和现在的「其他」差不多。`keys` 在 3 段合成电子乐上能把 Pad 单独拿出来（约 11 dB），但在 2 首真实歌曲上几乎没有输出。
  - `oulianov/bsroformer-lead-synth`：没写许可，而且会把琶音和 Pad 一起留下。
  - Basic Pitch 认音符，再按音高、长短分组做遮罩：比不分还差。
  - 没试的只剩 SAM Audio：能用文字指定要哪种声音，但要用户自己在 Hugging Face 申请权限，small 权重 5.1 GB，输出单声道，不能在网页里跑。没有它拆 Lead / Pad 的测试数据。用户显卡是 RTX 4070 Laptop；第三方包 `sam-audio-infer` 的精简模式写的是 base 2.84 GB、large 6.15 GB 显存。要装东西先等用户同意。
- **音色本**（v0.9.22，`book.js`；用户 2026-12-24 说最想学的是「一首歌用了什么乐器，对音色有记忆，也有利于找素材」）：顶部「听歌、拆歌 / 音色本」两页切换（`body.inbook`）。
  - 每条 AI 音色和每一轨都有「收藏」。拖过循环就存那一段，没拖就存 AI 标的第一段或最清楚的 8 秒，超过 16 秒只取最响的 8 秒。`src`（歌名 + 类别 + 音色名）用来判断收藏过没有。
  - 存在 IndexedDB `stems-book` 的 `sounds` 表，每条带两段 WAV：`solo`（拆出来的）和 `full`（原曲同样几秒），一条约 2 到 3 MB。只在这个浏览器里，清网站数据会丢，还没有导出。
  - 单独播放时会把轻的音色调响（最多 4 倍），波形也按最大值放大，方便对比。Pluck 只在音色本里单独成一类（`bookCat`）。
  - AI 提示词多了一条：挑 3 到 5 个最值得记的，前面加 ★，页面上显示「值得记」。以前听过的歌走缓存，没有这个标记，要点「重写说明」。逐轨精听不标。
  - 下一步（已向用户提议）：听音测验，随机放一段来猜，答错的多出现。
- **Claude 接口**官方文档只写了文字和图片输入，不能听歌，所以没加进选项。BS-Roformer SW（672 MB）也是同样 6 轨。
- **歌曲结构**（v0.9.19）：`parseSections` 取出「结构」，`snapSections` 在 AI 给的分界前后 3 秒内找低中高频音量变化最大的地方对齐，变化不明显就不动。波形上方和底部播放栏各有一条，点一段就从那里放。
- **找类似素材**（v0.9.20，用户 2026-12-24 要求）：每条音色后面的「Splice 找类似 ↗」用括号里的英文名打开 `splice.com/sounds/search/samples?filepath=…`（`q=` 不起作用，实测），在 Splice 那边试听。做不到页面内试听：Splice 官方只有 MCP（`mcp.splice.com/mcp`），登录接口允许跨站，但 `/mcp` 本身不允许，网页连不上；而且它只返回名称和链接，不给试听音频。不要用没公开的接口。Freesound 有正式接口、允许网页直接调用（实测跨站可用），但要用户自己申请 Key，免费只限非商用；用户同意后再加。
- **默认拆整首**（v0.9.19）：6 轨拆好就显示、能听，鼓和人声的细分（`refine`）在后台继续，拆好再插进来；这时点下一首会直接关掉 worker 重来。
- **本地音乐库**（v0.9.16 改成两栏，用户 2026-12-24 要求）：左边文件夹树，右边歌曲（封面、歌名、歌手、播放键、「分析」键）。点「分析」才拆，而且马上开始拆；点歌名或播放键只是播放。不拆也能直接播放原曲（`<audio>`），有音量、进度、上一首/下一首；音量同时管拆开的各轨。封面滚到才读，先看文件自带的（MP3 / FLAC / M4A），再看文件夹里的 cover.jpg，缩成 96px 只放内存；歌名歌手缓存在 IndexedDB `tags2`。左边可以添加好几个文件夹（v0.9.17），× 只是从列表移除；`showDirectoryPicker` 的句柄存 IndexedDB `dirs`（旧的单个 `dir` 会自动接上），路径前面带文件夹名；歌名和歌手都对上（0.8 分以上）才自动打开，否则列出候选让用户挑。
- **连接 Spotify**：用户自己在开发者后台建应用，填 Client ID（需要 Premium），只用来跟着正在播放的歌找文件。**顶部的 Spotify 封面、播放器、链接已在 v0.9.17 按用户要求删掉，不要再加回来。**
- **响应头的坑**：`sw.js` 加的 COEP 会影响嵌入的第三方页面，所以只在没有 WebGPU、需要多线程时才安装。
- 测试：`tests/stems.mjs`（计算、匹配、标签）。界面和真实模型是临时用 Playwright 测的，没有放进仓库。Playwright 的 `route.fulfill` 发不了 285 MB 的模型，会让浏览器崩掉，要用本地 http 服务器提供。

## AI 接口

- **豆包（火山方舟）**：`https://ark.cn-beijing.volces.com/api/v3`
  - 用 Responses API 发音频，数据形式是 `input_audio` + `audio_url` data URL；失败再退回 Chat API。
  - 打标签时关掉思考：`thinking:{type:"disabled"}`。
  - 模型：`doubao-seed-2-1-lite-260915`（便宜）、`doubao-seed-2-2-turbo-261215`（制作分析默认用它）。
  - 报 429 SetLimitExceeded 是「安心体验」导致的，要在控制台关掉。
- **OpenAI**：Responses API，模型 `gpt-6.3-astra`，音频用 `input_audio` 的 `audio_url` 传；思考强度用 `reasoning:{effort}` 设置。
  - **GPT-6.3 Astra 关不掉思考**：可选 low / medium / high / xhigh / max，不支持 `none`。不传 effort 时接口默认 **medium**。v0.9.7 之前界面把「不传」写成「不思考」，其实是中等思考，现已改名为「中等思考（默认）」。
- **Gemini**：`generateContent`，默认模型 `gemini-3.8-flash`，备用 `3.6-flash` / `3.5-flash`（对比测试里不自动换备用）；YouTube 用 `file_data` 传。
- **Claude API 不支持音频输入**，所以不能用来听歌。

## 模型结论（用户实测 7 首歌之后）

- **打标签首选 GPT-6.3 Astra，默认档（其实是中等思考，见上）**：「少量思考」几乎一样。它判断乐器和音色最准。
- **风格不要全靠 AI**：GPT 把一首 lo-fi 混音判成 neo trance，把 Ycore 判成 hard trance。风格以平台标签为主，AI 只作参考。
- **待确认**：two piece 的「Don't Blow Away」有没有人声。GPT 说没有，其他模型说有。
- **Essentia.js 已在 v0.9.0 删掉**：判断不准，而且在主线程跑，会把 Spotify 卡死。不要再加回来。

## 踩过的坑

- **AI 描述老用「霓虹」**：v0.9.7 在 `TAG_SYSTEM` 里列了一串禁用套话（霓虹、光影、流淌、斑驳、氤氲、心事、破碎感），并要求画面从歌本身的声音出发；场景示例去掉了「深夜开车」「凌晨四点」，要求不默认写夜里、一首歌最多一个夜间场景（用户反馈深夜/凌晨也太多）。v0.9.8 又改了 `vibe` 的要求：先抓一个有辨识度的声音细节，再说感觉，不要文艺腔；情绪词要能区分相近的歌。并且 `tagWithProvider` 会把最近 6 首的描述和前两个场景附在请求里（`recentTagText`，只存在内存里），让 AI 换个角度写。v0.9.8 的效果不好：Kungs / PNAU「Light Me Up」（欢快的 dance pop）被打成「惆怅、眷恋」，一句话写成了音色说明。v0.9.9 改成：先判断整首歌的情绪基调（参考 valence、能量、风格；30 秒试听可能只是间奏），moods / scenes / vibe 都要和基调一致；vibe 改成「跟朋友推荐时会说的话」，不写音色说明；最近几首的提示改成只用来避免用词重复，不能为了不同而写反情绪。v0.9.9 重打后仍是「惆怅、眷恋」。v0.9.10：提示词里删掉了「不要写成惆怅、眷恋」这个例子（点名这两个词反而可能引导模型用它们），改成「情绪值 60 以上不用伤感词、低时也不硬写欢快」；打标签时附上的 Spotify 数据跳过空值，并加上大调/小调；播放栏信息加了「情绪 xx」（Spotify valence），方便用户看 Spotify 自己怎么判断这首歌。如果情绪值本身就低，说明这首歌确实偏伤感，AI 没判断错。v0.9.11：用户明确要求情绪靠「听」来判断，不要靠 BPM/能量这些数据，所以去掉了「情绪值 60 以上不用伤感词」这条硬规则，改成以听感为准、Spotify 数据只作辅助。OpenAI 和豆包只能听 Spotify 的 30 秒试听（由 Spotify 选的一段），Gemini 在没有试听时可以走 YouTube。v0.9.11 之后，模型对比测试里豆包和 Gemini 都听成欢快，只有 OpenAI 还写「惆怅、眷恋」。这首歌 Spotify 给的情绪值只有 32，很可能是 OpenAI（会思考）特别照着这个数字写。OpenAI 确实在听：音频格式 `input_audio` + `audio_url` data URL 符合文档，30 秒约 300 token，输入 1102 token 也对得上。v0.9.12：**有音频时只给 BPM 和调性**（`tagFeatLine(f, true)`），能量、情绪值等只在没有音频、只能推测时才给；对比测试的打标签任务也一样（`prep.tagCtx`），制作分析仍然给全部数据。v0.9.12 之后用户看到情绪已经对了。v0.9.13：用户嫌 OpenAI 的场景太长（如「周五夜里在俱乐部跳到满头大汗」），要求像豆包那样 4-8 个字（「夏日户外音乐节」「傍晚公路自驾」），先改成 4-8 字，用户又说太短、要「中不溜」，最后定为 3-5 个、每个 8-12 字（参考豆包 2.2 Turbo 的「夏日海边公路开车兜风」「周末夜间俱乐部舞池」）。用户还没确认效果；已有标签要重打才会变。

- **v0.9.2 前**：放本地歌时打开「正在听」页会死循环。`refreshNowTag` 对非 Spotify 歌把 `nowTag.uri` 设成 null，渲染时发现「不一样」就再读一遍，Promise 微任务一直循环，界面卡死。现在本地歌会记下它自己的地址。以后写「状态不一致就刷新」的逻辑，一定要能收敛到一致。
- **标签条位置**：不能用通用的 `footer` 找播放栏，页面内容里也有 `footer`。现在只认真正的播放栏，算出来的位置不对就退回左下角。
- **标签条找不到**：以前点 × 会把它永久关掉，用户找不回来。v0.9.6 改成只隐藏当前这首，并在升级时重新打开一次（`settings._nbFix1`）。
- **Spotify 重画播放栏**会把插件加的信息冲掉，所以有一个定时器每 1.5 秒检查一次，发现没了就补回去。

## 测试

```
cd tests
npm install        # 第一次需要（jsdom、fake-indexeddb）
npm test           # 依次跑 test / liked / queue / persist / stems
```

- `test.mjs`：主测试，大约 2–3 分钟。模拟了 Spotify、豆包（含额度用完）、OpenAI、Gemini、MusicBrainz、社区缓存；覆盖筛选、重新打标签、标签条、制作分析选模型、情绪来源、音色筛选、发行日期列和排序、播放栏信息、本地歌匹配。
- `liked.mjs`：点赞页（包括 `LibraryAPI.getTracks` 那条路径），以及「只自动分析已收藏的歌」。
- `queue.mjs`：清空播放队列按钮。
- `persist.mjs`：localStorage 被清空后，设置能从 IndexedDB 恢复。
- 测试只看输出里的关键行（AI view、INST view、COL…、NP:、LOCALTAG…），不是断言式测试。改完后对比这些行有没有变化。
- 模拟 `Player.addEventListener` 时要支持注册多个监听器，插件注册了不止一个 `songchange`。

## 待办 / 没定下来的

- 用户还没确认的：
  - 音色本（v0.9.22）：用着顺不顺手，AI 挑的「值得记」准不准（只用模拟接口测过）
  - 「拆开听」网页：在用户电脑上的速度、真实歌曲的分离效果（特别是军鼓、短镲/长镲、和声）、本地文件匹配准不准、AI 说明和结构写得准不准、逐轨精听是不是比听整首更准（v0.9.21）、三家能不能用（AI 和 Spotify 登录只用模拟接口测过）
  - 音色乐器分析的效果：分类准不准、乐器写得够不够具体（v0.9.14，测试是模拟接口，没用真实模型听过）
  - 点赞页筛选后能不能正常显示（v0.9.5）
  - 发行日期列的列宽和对齐
  - 播放栏信息的位置（v0.9.4）
  - 放本地歌时还卡不卡（v0.9.2）
- 用户还没回答的旧问题，没得到同意不要做：
  - Splice 相似素材的方案 A / B
  - 之前建议的其他新功能（推荐的是 1、2、7）
- 本地歌曲还不能进入歌单筛选（分析时只处理 `spotify:track:`）。
- 可以考虑：让用户在设置里选发行日期的显示格式（只显示年、年-月等）。
