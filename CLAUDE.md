# AI Filter（AI 歌单筛选）· 开发笔记

给接手开发的人（包括新对话里的 Claude）看的：现状、结构、结论、待办。每完成一件事都更新这里再推送。

## 用户与约定

- 用户用中文交流，回复一律中文；Windows + Spotify 桌面版 + Spicetify，时区 Asia/Seoul。
- 仓库公开：https://github.com/susanli92/spicetify-ai-filter
- 提交身份：`git -c user.name="susanli92" -c user.email="susanli92@users.noreply.github.com" commit`
- 推送：`timeout 90 git -c push.negotiate=true push`
- 改动在 `claude/...` 分支上开 PR，测试通过后**直接合并到 main**，不用再问用户（用户 2026-12-22 明确说过默认合并）。
- 每次改动都要同时改两处版本号：`ai-filter.js` 开头的 `// VERSION:` 和 `const VERSION`。
- 用户更新方式（PowerShell）：`iwr -useb https://raw.githubusercontent.com/susanli92/spicetify-ai-filter/main/install.ps1 | iex`，然后完全退出 Spotify 再打开。
- 临时关闭插件：`spicetify config extensions ai-filter.js-` + `spicetify apply`；去掉 `-` 再运行就是重新打开。
- **绝不**把任何 API Key 写进仓库。Key 只存在用户的 Spotify 里（localStorage + IndexedDB），由插件直接发给各家接口。导出的设置文件含 Key，不能分享。

## 当前版本：v0.9.38

## 文件

- `ai-filter.js`：整个插件（单文件，约 3600 行）
- `install.ps1` / `install.sh` / `uninstall.ps1`：一键安装 / 卸载
- `manifest.json`、`README.md`（中文用户说明）、`LICENSE`（MIT）
- `splice/`：点音色去 Splice 的中转页，不要删
- `stems/`：只剩一个跳转页，把旧网址转到「拆开听」的新网址
- `tests/`：jsdom 模拟环境测试，见下文

## 功能一览

- **歌单页「AI 筛选」按钮 + 右侧面板**，分「筛选 / AI 筛选 / 正在听 / 推荐 / 设置」五页。
- **筛选**：风格（可按来源勾选）、氛围/情绪（来源可选：AI 听歌 / Spotify 音频数据 / 平台标签）、场景（按关键词归类，会自动学习新关键词）、音色/乐器（按编曲角色分四组，见下）、BPM/能量/舞动/情绪值/原声度/年份/热度双滑块、人声。结果直接显示在原歌单里，不新建歌单。支持「已点赞的歌曲」。
  - v0.9.25：风格、氛围、音色、场景、BPM 和四个角色组都能收起（`fold()`，状态存 `settings.foldedSecs`）；收起时标题显示「已选 N」。面板重画时保持滚动位置。
- **音色/乐器按编曲角色分组**（v0.9.25）：`SOUND_ROLES` 四组：Drums（鼓与打击乐）、Bass（贝斯）、Vocal（人声）、Melody（旋律与和声，用户要求不叫 Music；音效也放这组）。显示一律「English（中文）」。
  - 用户要求**保留特点**，如「Crisp Electronic Pluck（清脆电子拨弦）」。标签条和「正在听」显示带特点的完整写法。
  - 筛选的四组里**只列乐器，不带特点**（用户 2026-12-24 要求），点某个乐器后下面列出所有含它的音色；选了具体音色就只按它筛。一个音色可以含几种乐器（「铜管质感合成器」在 Brass 和 Synth 下都有，`soundsIn()`）；认不出乐器的归到 Other（其他），不丢歌。旧标签里「质感 / 感 / 式」这种只差一两个字的写法合并（`soundVariant()`）。
  - 拆旧标签时「和」字要小心：v0.9.25 把「柔和铺底」拆成了「柔」和「铺底」，v0.9.27 修好。
  - 新标签的 `tags.instruments` 是 `{Drums:[],Bass:[],Vocal:[],Melody:[]}`，由 AI 按音色在歌里的实际作用分组；旧标签是中文数组，由 `guessRole()` 按名称推角色，不花钱。读取一律用 `soundsOf()`。
  - Splice 搜索链接用 `filepath=` 参数，`q=` 不起作用。英文名没带特点时用 `SOUND_WORDS` 对照表把中文特点译成英文；遇到常见的可以往表里加。
  - **一直用同一个 Splice 标签页**（用户要求）：Splice 有 `X-Frame-Options: SAMEORIGIN`，嵌不进 Spotify；Spotify 把网址交给系统浏览器，每次都是新标签页。所以先打开中转页 `splice/index.html`（GitHub Pages）：第一次它留下来并打开 Splice；之后新开的中转页用 BroadcastChannel 把搜索词交给它，自己关掉，由它让那个 Splice 标签页跳转。中转页要留着；浏览器拦弹窗时第一次要点一下按钮。页面里的函数不能叫 `open`，会盖掉 `window.open`。用有界面的 Chromium 测过，Firefox 可能关不掉新开的那一页。
  - 旧标签想要 AI 听出来的角色，要用户自己点「正在听」页的「只重打没听过编曲角色的」；不要自动重跑（收费）。
- **AI 筛选**：用自然语言描述，转成筛选条件；需要时让 AI 逐首挑。
- **AI 听歌打标签**：情绪、场景、风格、音色、描述。音频来源依次是：Spotify 30 秒试听 → YouTube（只有 Gemini 能用）→ 按歌名推测。
  - 本地歌曲：先按歌名+艺人去 Spotify 曲库找同一首，借用那首的试听；找不到再走 YouTube 或推测。
  - 打标签用的模型可选豆包 / OpenAI / Gemini；每个标签记录了是哪个模型打的（`tags.model`），所以可以「只重打不是当前模型打的」或「全部重打」。
- **音色乐器分析**（v0.9.14 之前叫「音乐制作分析」，代码里仍用 `prod` 命名）：按 鼓 → 人声 → Lead → Chord → Pad → FX → Bass → 其他 逐类列出具体音色和乐器，不再写节奏、和声、编曲、混音和制作建议（用户 2026-12-24 要求）。提示词是 `PROD_SYSTEM`；改输出格式时把 `PROD_VER` 加 1，旧格式的缓存就不再显示。可选豆包 / OpenAI（中等思考（默认）、少量思考、深度思考）/ Gemini。
- **拆开听每种乐器**（v0.9.15）：「正在听」页的链接，打开独立项目「拆开听」，只带歌名、歌手、Spotify 地址和已有的音色乐器分析（放在 `#s=` 后面，base64url JSON），不带音频和 Key。
- **模型对比测试**：同一段试听让多个模型并排判断。
- **推荐**：候选来自种子歌的 Spotify 电台和 Last.fm 相似歌，再打分挑选。不用 AI。
  - v0.9.35（用户反馈「推荐的歌都不好听」）：以前不比较像不像，限定年份时按「年份最近」挑歌往外找，还会一层接一层走远，不像的 2026 年新歌也会被推出来。现在 `recommend()` 给每首歌打分：声音（BPM / 能量 / 情绪值 / 舞动 / 原声度，`soundSim()`）和风格（`genreSim()`）占 70%，被几个电台命中占 15%，热度（和种子比）占 15%，点赞歌曲里有这个歌手再加分。太不像的直接去掉（`REC_MIN_SIM`），只往外走一层，**同一个人只出现一首**（v0.9.37，用户 2026-12-28 要求；合作的歌手也算）。
  - v0.9.36：**不推任何改编版**（用户 2026-12-28 要求）：remix、别人的 mix / edit、翻唱、现场、不插电、加速 / 降速、伴奏等，`isDerivative()` 按歌名认，只看括号里和「 - 」后面的说明。各种 mix 只留 Original Mix，Extended / Club / Radio Mix 也不要（v0.9.38，用户看到 Extended Mix 后要求）；Radio Edit、Album Version、Remaster 算原曲，保留。歌名没写明的认不出来；诊断信息 `rec.derived` 是去掉的数量。
  - 够像的不到 20 首时**宁可少推也不凑数**，列表上方会提示放宽年份。
  - 权重和门槛是估的，没用真实电台数据调过。用户说还是不好听时，让他找完歌马上「复制诊断信息」，看 `rec`（种子的风格和数据、每首歌各项得分）再调。
  - v0.9.24：默认根据**正在播放的歌**；「套用当前筛选条件」勾选项换成「发行年份」双滑块（1980 到今年，默认 2026–2026，只存在内存里，重启回到默认；拉到两端 = 不限）。不打开歌单、不分析歌单也能用。
  - 限定年份时，一首歌的电台里往往只有几首符合，所以不够 20 首就再读电台里最像种子的歌的电台，最多 12 首（`REC_TARGET`、`REC_MAX_HOPS`）。
  - 本地歌先按歌名+艺人找 Spotify 上的同一首来当种子（`radioSeed`）。
- **播放栏**：
  - 上方白色标签条，显示完整标签，可收起；音色按四个角色各占一行（v0.9.26，用户要求不要堆在一起）；点音色或风格在浏览器打开 Splice 搜索（v0.9.27，`spliceQuery()`、`spliceLink()`），点其他地方仍是打开「正在听」；「正在听」页和模型对比测试里的标签也能点（v0.9.28，共用 `tagCard()`、`spliceTag()`）；点 × 只隐藏当前这首。
  - 歌名旁边显示 `发行日期 · BPM · 能量 · 情绪`，歌手下面一行显示风格。
  - 右下角有「清空播放队列」按钮，和「AI 推荐」按钮（星星图标，v0.9.24）：直接打开推荐页，再点一次关闭。
  - 右下角「把正在听的歌移到歌单最顶」按钮（向上箭头，v0.9.29，`moveNowToTop()`）：真的改歌单顺序，用 `PlaylistAPI.move(uri, [{uid, uri}], { before: "start" })`。先认播放来源的歌单，那里没有才看当前打开的歌单；同一首歌出现几次时按 `uid` 认正在放的那一行。点赞页不能移动，只给提示。
  - 「打开正在播放的歌单」按钮（v0.9.33，`openPlayingList()`，在「移到最顶」旁边）：按播放来源跳转，支持歌单、点赞、专辑、音乐人；播放来源统一用 `playingCtx()` 取，它会把 `spotify:internal:ai-filter` 还原成真实歌单。电台、搜索结果等没有页面的只给提示。
- **歌单列表「播放量」列和播放量排序**（v0.9.34）：
  - 加的列都在 `COLS` 里（播放量、发行日期），歌单和点赞页通用；排序状态 `viewSorts` 的值是 `{ key: "date"|"plays", dir, cache }`，统一用 `sortItems()`。点表头：大→小、小→大、原顺序；没有数据的排最后。
  - 播放量来自 MetadataService 的 `extensionKind 185`（ON_PLATFORM_REPUTATION_TRAIT），第 3 个字段 `totalPlays`，一次能要几百首（`needPlays()`）。只存在内存里。诊断信息的 `plays` 有成功 / 没数据 / 失败的数量。
  - 专辑页、音乐人热门、排行榜歌单自带播放量，不重复加列。自带的表头用 `data-aif-plays` 标箭头，点击在文档级的监听里处理。认 Spotify 自己的列看 React 的 key（`PLAYS`、`ADDED_AT`，`isNativeCol()`），不看界面语言。
  - **桌面版的专辑页和音乐人热门默认是旧的列表组件**（`enableAlbumTraits`、`enableArtistTopTracksListPlatform` 默认都是关的），歌曲存在组件的 ref 里，没有接口可接管。`embeddedListOf()` 从 React 数据里找到那个 ref 和重画函数，`syncEmbedded()` 直接换成排好的列表；Spotify 重建列表后会再排一次。音乐人热门的行只认歌曲地址，要先清空再放回去，序号才对。旧组件的热门只有 10 首，排序后播放也只有这 10 首。
- **「添加日期」写成 2025-10-20**（v0.9.34，用户要求，`fixAddedDates()`）：日期从 React 的 `dateAdded` 拿，按电脑时区，「3 天前」也会换掉。
- **歌单列表「发行日期」列**：点表头排序，依次是 新→旧、旧→新、原顺序。点 Spotify 自己的表头会取消日期排序。
- **音乐人主页「热门」列表也显示发行日期**（v0.9.30，`applyArtistCols()`）：在播放次数和时长之间，跟歌单列共用设置里的开关。那里没有表头，v0.9.31 自己加了一行 `.aif-arth`，点「发行日期 ⇅」按 新→旧、旧→新、原顺序 轮换（`togglePageSort()`）。
  - 热门列表的地址是 `spotify:list:…:artist_…`，一般有约 50 首，页面只显示前 5 / 10 首；排序在整个列表里排，所以排序后会出现原来没显示的歌。接管的是 `ListPlatformAPI.getListContents`，再调用 `itemsCache.invalidateCache()`；播放走原来的 `viewSorts` / `viewLast`。
  - 列表地址、缓存和接口都从 React 数据里找（`artistListOf()`），找不到就提示不支持。列表是虚拟滚动，别用 CSS 或挪 DOM 的办法排序。
  - 作品列表页（`/artist/x/discography`）不处理。页面结构是照 Spotify 网页版核对的（`role=row` > `[data-testid=tracklist-row]` > `gridcell`），桌面版认不出链接时从 React 数据里找歌曲地址。
- **设置页的「卡顿诊断」**：记录慢操作、卡死前在做什么、Spotify 实际调用了哪些读歌单接口，可「复制诊断信息」。

## 关键技术点

- **视图接管**：把 `PlaylistAPI.getContents`、`PlaylistAPI.getPlaylist`、`PlayerAPI.play`、`LibraryAPI.getTracks` 替换成自己的函数，用来显示筛选/排序结果，播放时也按这个顺序。
  - 原函数在加载时**只记一次**（`ORIG_*`），之后一直直接调用原函数，不在别的插件外面一层层再包。v0.9.1 之前曾和 Sort-Play 互相套娃，导致越来越卡。
  - 有筛选或排序时，有一个看门狗检查接管是否被别的插件覆盖，被覆盖就重新接上，但一分钟最多 5 次。
  - 「已点赞的歌曲」统一写成 `spotify:user:@me:collection`（见 `canon()`）。v0.9.5 才接管 `LibraryAPI.getTracks`。**点赞页筛选还没得到用户确认能正常显示**，不行就让用户发诊断信息，看 Spotify 实际用了哪个接口。
- **按排好的顺序播放**（v0.9.32，`playInOrder()`）：上下文地址用自己的 `spotify:internal:ai-filter`，**不能写真实歌单地址，也不能带 `url`**，否则 Spotify 会自己重读歌单、忽略 `pages`，按原顺序放。真实地址放在页的 `metadata.page_uri`，Spotify 读成 `state.index.pageURI`，歌单页靠它认出正在播放（高亮、暂停按钮），`moveNowToTop()` 也靠它找歌单。
  - 依据：用户按日期排序后播放，用 Spotify 连接器读到的队列就是歌单原顺序；再对照用户电脑上的 `xpui-modules.js`（`play`、`dO`、`db`）。Sort-Play 也用自己的地址。
  - 播放 2.5 秒后 `checkOrder()` 核对接下来的歌，结果在诊断信息的 `order` 里；随机播放开着时会提示。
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

## 「拆开听」已分成独立项目

用户 2026-12-24 要求分开（v0.9.23）。仓库 https://github.com/susanli92/music-stems ，网页 https://susanli92.github.io/music-stems/ ，那边有自己的 `CLAUDE.md`、版本号和测试；网页的功能都去那边改。

- 这边只剩：「正在听」页的链接（`STEMS_URL`、`stemsLink`），和 `stems/index.html` 跳转页（旧网址可能被收藏过，不要删）。
- `#s=` 后面的 JSON 格式 `{ t, a, u, p }` 要和那边 `dsp.js` 的 `decodeSong` 一致，改格式要两个仓库一起改。
- 那边的 AI 提示词最初抄自 `PROD_SYSTEM`，现在各改各的，不用同步。
- **本仓库也要保持公开**：私有后 Pages 停掉，跳转页和一键安装都会失效。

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
npm install        # 第一次需要（jsdom、fake-indexeddb、react）
npm test           # 依次跑 sounds / test / liked / queue / top / goto / order / rec / recsim / artist / plays / persist
```

- `sounds.mjs`：音色角色分组、特点、筛选、收起（断言式，几秒跑完）。
- `test.mjs`：主测试，大约 2–3 分钟。模拟了 Spotify、豆包（含额度用完）、OpenAI、Gemini、MusicBrainz、社区缓存；覆盖筛选、重新打标签、标签条、制作分析选模型、情绪来源、音色筛选、发行日期列和排序、播放栏信息、本地歌匹配。
- `liked.mjs`：点赞页（包括 `LibraryAPI.getTracks` 那条路径），以及「只自动分析已收藏的歌」。
- `queue.mjs`：清空播放队列按钮。
- `top.mjs`：把正在听的歌移到歌单最顶（断言式）。
- `goto.mjs`：打开正在播放的歌单（断言式）。
- `order.mjs`：按日期排序后播放的顺序，模拟了 Spotify「真实歌单地址就忽略 pages」的行为（断言式）。
- `rec.mjs`：播放栏「AI 推荐」按钮、默认当前歌曲、发行年份滑块、不够时继续往外找。
- `recsim.mjs`：推荐的选歌：不像的不推、只走一层、歌手上限、去重、口味加分、改编版的识别（断言式）。
- `artist.mjs`：音乐人主页的发行日期和排序（断言式）。
- `plays.mjs`：播放量列和排序（歌单、排行榜歌单、专辑、音乐人热门）、添加日期格式；旧列表用真的 React 渲染（断言式）。
- `persist.mjs`：localStorage 被清空后，设置能从 IndexedDB 恢复。
- 测试只看输出里的关键行（AI view、INST view、COL…、NP:、LOCALTAG…），不是断言式测试。改完后对比这些行有没有变化。
- 模拟 `Player.addEventListener` 时要支持注册多个监听器，插件注册了不止一个 `songchange`。

## 待办 / 没定下来的

- 用户还没确认的：
  - 播放量列、专辑页和音乐人主页按播放量排序、添加日期格式，在真实 Spotify 里正不正常（v0.9.34；照用户电脑上的 `xpui-modules.js` 写的，并用它的列表缓存代码跑过测试，没在真实客户端里点过）
  - 按发行日期排序（和筛选）后播放，下一首对不对、歌单页的高亮和暂停按钮正不正常（v0.9.32，可以用 Spotify 连接器的 `get_queue` 直接核对）
  - 「打开正在播放的歌单」在真实 Spotify 里能不能跳对（v0.9.33，测试是模拟接口）
  - 「移到歌单最顶」在真实 Spotify 里能不能移动、移动后接下来播哪首（v0.9.29，测试是模拟接口）
  - 音色角色分得准不准、特点写得好不好；旧标签按名称归组有没有归错（v0.9.25，测试是模拟接口）
  - 点音色、风格去 Splice，在用户的浏览器里是不是真的一直用同一个标签页（v0.9.27）
  - 音色乐器分析的效果：分类准不准、乐器写得够不够具体（v0.9.14，测试是模拟接口，没用真实模型听过）
  - 点赞页筛选后能不能正常显示（v0.9.5）
  - 发行日期列的列宽和对齐；音乐人主页的发行日期排序在桌面版里能不能用、播放顺序对不对（v0.9.31，接口在网页版上核对过；日期显示用户已确认正常）
  - 要不要「推荐过的歌 30 天内不再推荐」（2026-12-28 问的，用户问过为什么有些歌总是出现；没答复前不要做）
  - 推荐的歌有没有变好听、默认 2026 年时够不够多（v0.9.35，测试是模拟电台）
  - 播放栏信息的位置（v0.9.4）
  - 放本地歌时还卡不卡（v0.9.2）
- 用户还没回答的旧问题，没得到同意不要做：
  - Splice 相似素材的方案 A / B
  - 之前建议的其他新功能（推荐的是 1、2、7）
- 本地歌曲还不能进入歌单筛选（分析时只处理 `spotify:track:`）。
- 可以考虑：让用户在设置里选发行日期的显示格式（只显示年、年-月等）。
