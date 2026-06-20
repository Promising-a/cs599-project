# AIaudio — Architecture Spec（架构规格）

> **版本**: v1.2 | **更新日期**: 2026-06-19 | **基于代码版本**: master

## 1. 四层架构总览

```
┌──────────────────────────────────────────────────────────────────┐
│                    第四层：交互表层                                │
│          PWA (localhost:8080)                                    │
│  ┌──────────┐ ┌──────────┐                                     │
│  │ Player   │ │ Chat     │  2 个视图（Settings 待实现）          │
│  │ 播放器    │ │ 对话气泡  │                                     │
│  └──────────┘ └──────────┘                                     │
│  HTTP: /api/chat  /api/now  /api/next  /api/taste  /api/plan    │
│        /api/messages  /api/feedback  /api/greeting              │
│        /api/continue  /api/lyric/:id  /api/location             │
│        /api/like  /api/favorite                                  │
│  WebSocket: /stream  (实时推送 now-playing, new_message,        │
│                        greeting, scheduled_plan)                 │
└──────────────────────────┬───────────────────────────────────────┘
                           │
┌──────────────────────────▼───────────────────────────────────────┐
│                  第三层：运行时聚合 (Prompt 组装)                   │
│               CONTEXT WINDOW 每次推理拼接 6 段文本                  │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │ ① dj-persona.md  ─ 系统人设（含 DJ 自我介绍模板）           │  │
│  │ ② user/*.md      ─ 用户语料 (taste/routines/mood-rules)   │  │
│  │ ③ 实时环境        ─ weather + calendar + now               │  │
│  │ ④ 记忆上下文      ─ state.json · 最近 20 条播放记录 + 对话历史│  │
│  │ ④b 去重上下文    ─ 24h 内已播歌曲黑名单（⛔ 不要推荐）     │  │
│  │ ⑤ 用户输入/工具结果 ─ /api/chat + ncm search 结果           │  │
│  │ ⑥ 系统轨迹        ─ scheduler 触发 + webhook 回调          │  │
│  │ ⑥b 续播上下文    ─ 上一批主题 + 承接语（仅续播模式）      │  │
│  └───────────────────────────────────────────────────────────┘  │
│  输出结构化 JSON: {intent, say, play[], reason, segue,          │
│                    theme_tag, batch_index}                       │
└──────────────────────────┬───────────────────────────────────────┘
                           │
┌──────────────────────────▼───────────────────────────────────────┐
│                  第二层：本地大脑 (Core Logic)                      │
│  10 个核心模块 (Node.js) + 4 Agent + MCP 工具层                    │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐            │
│  │ROUTER.JS │ │CONTEXT.JS│ │ LLM.JS   │ │SCHEDULER │            │
│  │意图分流  │ │提示词组装│ │大脑适配器│ │.JS 节律  │            │
│  │          │ │          │ │HTTP API  │ │定时调度  │            │
│  └──────────┘ └──────────┘ └──────────┘ └──────────┘            │
│  ┌──────────┐ ┌──────────────┐ ┌────────────────────┐          │
│  │TTS.JS    │ │ANALYZE-TASTE │ │STATE (JSON 文件)    │          │
│  │声音管线  │ │.JS 品味分析  │ │对话·播放·计划·偏好  │          │
│  └──────────┘ └──────────────┘ └────────────────────┘          │
│  ┌───────────────────────────────────────────────────┐          │
│  │ ★ 多智能体层 (agents/)                            │          │
│  │   Orchestrator → DJPersona / MusicCurator /       │          │
│  │   UserProfiler (BaseAgent 基类)                   │          │
│  ├───────────────────────────────────────────────────┤          │
│  │ ★ MCP 工具层 (mcp/)                               │          │
│  │   ToolRegistry + 9 工具 (music/weather/calendar/  │          │
│  │   taste/player/upnp)                              │          │
│  ├───────────────────────────────────────────────────┤          │
│  │ ★ 可观测性 (logger + middleware + metrics)        │          │
│  │   结构化日志 + 请求追踪 + 指标收集                 │          │
│  └───────────────────────────────────────────────────┘          │
└──────────────────────────┬───────────────────────────────────────┘
                           │
┌──────────────────────────▼───────────────────────────────────────┐
│                  第一层：外部上下文 (Data Sources)                  │
│  ┌─────────┐ ┌────────────┐ ┌──────────────┐ ┌──────────────┐   │
│  │ USER/   │ │ BRAIN      │ │ MUSIC        │ │ VOICE·I/O   │   │
│  │ 品味语料│ │ DeepSeek   │ │ 网易云音乐    │ │ 语音输入输出 │   │
│  │         │ │ API        │ │              │ │              │   │
│  │taste.md │ │HTTP 调用   │ │search        │ │Qwen3/Fish  │   │
│  │routines │ │chat/       │ │song_url      │ │TTS 双引擎  │   │
│  │.md      │ │completions │ │lyric         │ │              │   │
│  │playlists│ │            │ │recommend     │ │Feishu 日历   │   │
│  │.json    │ │            │ │              │ │(当前 Mock)  │   │
│  │mood-    │ │            │ │              │ │Weather 3级  │   │
│  │rules.md │ │            │ │              │ │回退+UPnP    │   │
│  │wyy_     │ │            │ │              │ │              │   │
│  │songs    │ │            │ │              │ │              │   │
│  │.json    │ │            │ │              │ │              │   │
│  │like.json│ │            │ │              │ │              │   │
│  └─────────┘ └────────────┘ └──────────────┘ └──────────────┘   │
└──────────────────────────────────────────────────────────────────┘
```

## 2. 核心模块职责与接口

### 2.1 ROUTER.JS — 意图分流

```
输入: 用户消息 (string)
逻辑:
  if 消息匹配简单指令 (/play, /skip, /next) → 直接转发对应 handler
  if 其他所有消息 → 转发给 DeepSeek (通过 llm.js)
  注意: 不再使用关键词匹配预判"是否需要音乐"——该判断由 DeepSeek 在推理中完成，
         DeepSeek 返回的 intent 字段决定后续是否调用音乐 API
输出: 路由目标 + 参数
```

### 2.2 CONTEXT.JS — 提示词组装

```
输入: 路由结果 + 触发来源
拼接:
  片段① 读取 prompts/dj-persona.md（含 DJ 自我介绍模板和开场白规则）
  片段② 读取 user/*.md (taste, routines, mood-rules)
  片段③ 调用 weather API + calendar API + 当前时间
  片段④ 查询 state.json 最近 N 条对话消息(messages) + 最近 M 条播放记录(plays)
         CRITICAL: 对话消息让 DJ 拥有"记忆"——知道用户刚才说过什么、评价过什么
  片段⑤ 用户原始输入 + 工具调用返回（如 ncm search 结果）
  片段⑥ scheduler 触发上下文 / webhook 回调日志
输出: 完整 Prompt 字符串（≤ DeepSeek 上下文窗口限制，超出时优先截断最早的对话历史）
```

### 2.3 LLM.JS — 大脑适配器

```
输入: 完整 Prompt 字符串
调用: HTTP POST https://api.deepseek.com/v1/chat/completions
      (OpenAI 兼容格式)
      Headers: Authorization: Bearer {DEEPSEEK_API_KEY}
      Body: {
        model: "deepseek-v4-flash",
        messages: [
          { role: "system", content: SYSTEM_INSTRUCTIONS },
          { role: "user",   content: prompt }
        ],
        response_format: { type: "json_object" },
        temperature: 0.6,
        max_tokens: 4096
      }
输出: 解析后的结构化 JSON {intent, say, play[], reason, segue}
  字段说明:
    intent: 字符串, "chat" | "play"
            - "chat": 纯对话/闲聊/评价回复，后端不调用音乐 API，不播放歌曲
            - "play": DJ 判断需要推荐/播放歌曲，后端调用 ncm.enrichWithUrls() 获取音频
    say:    字符串, DJ 要说的话 (会进 TTS)
            - 当 intent="chat" 时，say 是纯文字回复（如对歌曲评价的回应、闲聊应答）
            - 当 intent="play" 时，say 是歌曲推荐语（如开场白、歌曲间过渡语）
    play[]: 数组, 本次推荐播放的歌曲列表 [{id, name, artist, reason}]
            - 当 intent="chat" 时，play[] 为空数组
    reason: 字符串, 推荐理由 (展示给用户)
    segue:  字符串, 下一段的承接语 (可选)

智能判断规则（在 dj-persona.md 中定义，由 DeepSeek 推理执行）:
  - 用户说"好听"/"这首歌不错" → intent="chat", 回应评价，不推新歌
  - 用户说"来首陶喆的"/"心情不好想听歌" → intent="play", 推荐歌曲
  - 用户说"随便来首歌"/"来点音乐" → intent="play", 理解为随机推荐（不是搜索"歌"字）
  - 用户闲聊"今天天气真好" → intent="chat", 闲聊回应，不推歌
  - Scheduler 定时触发 → intent="play", 主动推荐
  - 页面首次加载 → intent="play", DJ 开场白 + 推荐一首开场曲

推荐多样性规则（★ 更新）:
  - 已验证列表是参考而非限制 → 用户指定艺人在列表中不足 3 首时推荐该艺人其他代表作
  - 风格拓展：用户指定风格/语种时推荐同类未听过歌曲
  - 艺人多样性：同一批次同一艺人 ≤ 2 首（用户专门点名时 ≤ 3 首）
  - 新鲜感：用户说"新歌"/"没听过"时刻意避开已验证列表

意图校验兜底（在 chat.js 中实现）:
  - extractMusicPreferences() 从用户消息中提取明确偏好（歌手/风格）
  - 停用词过滤：排除"歌"、"歌曲"、"音乐"等通用词，防止被当作搜索关键词
  - 泛化请求检测：包含"随便"、"随意"、"随机"等词 → 不触发精确搜索兜底，完全信任 LLM
  - validatePlayMatchesRequest() 三维校验：歌手名匹配 + 歌名匹配（用户可能说歌名） + 风格匹配
  - 校验失败 → 直接搜索兜底：智能区分歌名请求（1首）和歌手/风格请求（多首）
  - play[] 经 enrichWithUrls 后执行歌名去重（ncm.normalizeText 归一化 + 优先级排序，保留最佳版本）
  - LLM 误判 chat 纠正：用户消息明确含点歌关键词时强制切换为 play
```

### 2.4 SCHEDULER.JS — 节律调度

```
定时任务:
  - 每天 07:00 → 触发晨间音乐规划
  - 每天 09:00 → 日间音乐检查
  - 每小时一次 → 情绪校验 (根据当前天气/时间微调)
  - 飞书日历 webhook → 日程事件触发
实现: node-cron + EventEmitter
```

### 2.5 TTS.JS — 声音管线（双引擎）

```
输入: DeepSeek 返回的 say 字段 (纯文本)
引擎选择: 由 TTS_PROVIDER 环境变量控制，默认 "qwen"

主引擎 — Qwen3 TTS (DashScope):
  1. 调用 DashScope API（默认 qwen3-tts-flash 模型，可通过 TTS_MODEL 环境变量覆盖）
  2. 声音：由 DASHSCOPE_VOICE 环境变量控制，默认 "Cherry"
  3. 两步流程：提交任务 → 下载音频 URL
  4. 输出格式: WAV
  5. 缓存至 pwa/assets/tts/{md5(provider+text)[:12]}.wav

备选引擎 — Fish Audio:
  1. 调用 Fish Audio API
  2. 声音：由 FISH_AUDIO_VOICE_ID 环境变量控制
  3. 输出格式: MP3
  4. 可能需要 HTTPS_PROXY 代理

环境变量总览:
  TTS_PROVIDER         — 引擎选择: "qwen"（默认）/ "fish"
  TTS_MODEL            — 模型覆盖（Qwen3: qwen3-tts-flash / qwen3-tts-turbo）
  DASHSCOPE_VOICE      — Qwen3 声音: Cherry（默认）/ Pony / Henry / Gary / Luna 等
  FISH_AUDIO_VOICE_ID  — Fish Audio 声音 ID

缓存策略:
  - 合成前先检查本地缓存（避免重复合成相同文本）
  - 最多保留 100 个缓存文件
输出: 本地音频文件路径
```

### 2.6 STATE — 状态持久化

```
存储引擎: JSON 文件 (data/state/state.json)
数据结构:
  - messages:    对话历史 [{ id, role, content, timestamp, metadata }]
                 role ∈ { "user", "assistant", "system" }
                 → 用于 Prompt 片段④，提供短期记忆
                 → 自动清理：超过 7 天的消息自动删除
  - plays:       播放记录 [{ song_id, song_name, artist, reason, source, timestamp }]
                 → 用于 Prompt 片段④，提供播放历史上下文
  - feedbacks:   用户反馈 [{ song_id, song_name, rating, comment, timestamp }]
                 rating ∈ { "like", "neutral", "dislike" }
                 → 用于更新用户偏好画像
  - daily_plans: 每日播放计划 [{ date, plan_json }]
  - preferences: 用户偏好快照 [{ key, value, updated_at }]
                 → 由 feedback 数据定期聚合更新
                 → 如: "favorite_artists", "disliked_genres", "mood_preferences"

用户数据文件 (user/):
  - taste.md        用户音乐品味文档
  - routines.md     日常作息
  - mood-rules.md   情绪-音乐匹配规则
  - playlists.json  自定义歌单
  - wyy_songs.json  网易云真实歌单数据（收藏功能通过 POST /api/favorite 追加）
  - like.json       用户喜欢的歌曲（通过 POST /api/like 切换，★ 新增）

记忆机制:
  短期记忆: messages 表最近的对话历史 → 注入 Prompt 片段④（每次推理可见）
  长期记忆: preferences 表 + user/*.md 文件 → 由反馈聚合更新
  反馈闭环: 用户评价歌曲 → feedbacks 表记录 → 定期聚合 → 更新 preferences
           → 下次 Prompt 组装时反映最新偏好
  显式操作: 用户点击🤍喜欢 → like.json → 页面加载时恢复状态
           用户点击☆收藏 → wyy_songs.json → 扩充已验证可播歌单
```

### 2.7 ANALYZE-TASTE.JS — 品味分析

```
输入: userDir (user/ 目录路径)
数据源: user/wyy_songs.json（网易云导入的真实歌曲数据）
核心能力:
  - 艺人统计: 按出现频率排序，输出 Top 15
  - 流派映射: ARTIST_GENRE_MAP 硬编码 ~60 个知名艺人→流派
              未映射艺人通过语言推断（中文→华语流行，英文→欧美流行）
  - 流派分组: 细分流派（华语R&B、华语民谣）→ 粗分组（华语R&B/节奏蓝调）
  - 输出: { totalSongs, totalArtists, topArtists[], genreGroups[], topGenres[] }

被 routes/taste.js 和 scripts/update-taste.js 共用
```

### 2.8 AGENTS/ — 多智能体协作层（★ v1.2 新增）

```
架构: BaseAgent 基类 + 4 个专职 Agent
启动方式: 环境变量 USE_AGENTS=true 启用（与现有单管线并行，不破坏原有功能）

OrchestratorAgent (编排器):
  输入: { message, env, traceId }
  流程:
    1. 调用 ROUTER.JS analyzeIntent() 做指令分流
    2. 自然语言 → DJPersonaAgent 生成回复
    3. intent=play → MusicCuratorAgent 搜索候选曲 + DJPersonaAgent 生成播报
    4. 异步触发 UserProfilerAgent 更新画像
    5. 聚合结果 → state.saveMessage()
  输出: { intent, say, say_audio_url, play[], reason, segue }

DJPersonaAgent (DJ 人设):
  封装 llm.js + context.js
  能力: chatReply() — 纯闲聊回复; generateShow() — 带歌曲推荐的播报

MusicCuratorAgent (音乐策展):
  封装 ncm.js 的 search/songUrl/enrichWithUrls
  流程: 搜索 → 去重(24h) → 打分(ncm.scoreCandidate) → 补充URL
  智能识别: 歌手请求取热门代表作 · 歌名请求取最佳匹配

UserProfilerAgent (用户画像):
  封装 state.js + analyze-taste.js
  能力: 自动检测评价关键词 → record feedback → 触发品味分析

BaseAgent (基类):
  提供: name, log(level, msg, meta), metrics 统一接口
```

### 2.9 MCP/ — 工具注册表（★ v1.2 新增）

```
ToolRegistry: 轻量 MCP 协议实现（不依赖外部 SDK）
  - registerTool({ name, description, inputSchema, handler })
  - listTools() → Tool[]
  - callTool(name, args) → { content: [{ type: "text", text: "..." }] }
  - getOpenAIToolDefs() → OpenAI Function Calling 格式

9 个已注册工具:
  music_search     → ncm.search(query, limit)
  music_url        → ncm.songUrl(id) / ncm.songUrlBatch(ids)
  music_lyric      → ncm.lyric(songId)
  weather_current  → weatherService.getCurrent(city)
  calendar_today   → feishuService.getTodayEvents()
  taste_profile    → analyzeTaste.analyze(userDir)
  player_state     → state.getRecentPlays(1)
  state_history    → state.getRecentPlays(count) + messages
  upnp_discover    → upnp.discover()
```

### 2.10 MIDDLEWARE/ + LOGGER + METRICS — 可观测性（★ v1.2 新增）

```
LOGGER (server/logger.js):
  轻量结构化日志器，基于 Node.js 内置模块
  - 级别: debug / info / warn / error（LOG_LEVEL 环境变量控制）
  - 输出: 控制台 ANSI 彩色 + 文件持久化 (logs/combined-{date}.log)
  - API: logger.info(msg, { module, traceId, ... })

TRACING (server/middleware/tracing.js):
  Express 中间件，为每个请求分配 traceId
  - 继承 x-trace-id 请求头或 crypto.randomUUID() 生成
  - 注入 req.traceId，响应头返回 x-trace-id
  - 记录请求方法、URL、IP、响应状态码、延迟

METRICS (server/metrics.js):
  MetricsCollector 单例
  - counters: Map<string, number> — llm.calls.total, api.ncm.calls 等
  - histograms: Map<string, number[]> — llm.latency, api.ncm.latency 等
  - recordLLMCall({ latency, tokens, success, model })
  - recordAPICall(service, latency, success)
  - recordHTTPRequest() / recordUserInteraction() / recordFeedback(rating)
  - getSnapshot() → { uptime, counters, histograms }
  - 每小时自动输出控制台摘要
```

## 3. 数据流时序

### 3.1 场景 A：纯闲聊/评价（intent = "chat"，不触发音乐 API）

```
场景：用户对当前歌曲评价"好听"

PWA UI                 ROUTER.JS           CONTEXT.JS       LLM.JS            STATE
  │                        │                    │                │               │
  │─ POST /api/chat ──────→│                    │                │               │
  │  {message: "好听"}     │─ 转 LLM ─────────→│                │               │
  │                        │                    │─ 拼接 Prompt   │               │
  │                        │                    │  ④ 加载对话历史 │──────────────→│
  │                        │                    │  (包含上一条    │← messages[]   │
  │                        │                    │   歌曲推荐记录) │               │
  │                        │                    │                │               │
  │                        │                    │─ 完整 Prompt ─→│               │
  │                        │                    │                │─ DeepSeek推理 │
  │                        │                    │                │  判断: 纯评价  │
  │                        │                    │                │← intent=chat  │
  │                        │                    │                │  play[]=[]    │
  │                        │                    │                │  say="谢谢！" │
  │                        │                    │← 解析结果      │               │
  │                        │← intent=chat       │                │               │
  │                        │  → 跳过音乐 API    │                │               │
  │                        │  → 跳过 TTS        │                │               │
  │                        │                    │                │               │
  │                        │─ 保存消息 ─────────────────────────────────────────→│
  │                        │─ 记录反馈("好听") ──────────────────────────────────→│
  │                        │                    │                │               │
  │← 响应 {say, play:[]}──│                    │                │               │
  │  (仅文字回复)          │                    │                │               │
```

### 3.2 场景 B：点歌/情绪需求（intent = "play"，触发音乐 API）

```
场景：用户说"今天下雨心情不太好，推荐几首歌"

PWA UI                 ROUTER.JS           CONTEXT.JS       LLM.JS           网易云API      Fish Audio
  │                        │                    │                │               │              │
  │─ POST /api/chat ──────→│                    │                │               │              │
  │                        │─ 转 LLM ─────────→│                │               │              │
  │                        │                    │─ 拼接 Prompt   │               │              │
  │                        │                    │  ① persona    │               │              │
  │                        │                    │  ② user taste │               │              │
  │                        │                    │  ③ weather!───│──────────────→│              │
  │                        │                    │  ④ 对话历史+播放│               │              │
  │                        │                    │  ⑤ user input │               │              │
  │                        │                    │                │               │              │
  │                        │                    │─ 完整 Prompt ─→│               │              │
  │                        │                    │                │─ DeepSeek推理 │              │
  │                        │                    │                │  判断: 需要推歌│              │
  │                        │                    │                │← intent=play  │              │
  │                        │                    │                │  play[]=[5-8首] │              │
  │                        │                    │← 解析结果      │               │              │
  │                        │← intent=play       │                │               │              │
  │                        │                    │                │               │              │
  │                        │─ 根据 play[] ─────────────────────→│               │              │
  │                        │← 音频直链 URL ──────────────────────│               │              │
  │                        │                    │                │               │              │
  │                        │─ say 文本 ────────────────────────────────────────→│              │
  │                        │← MP3 文件路径 ──────────────────────────────────────│              │
  │                        │                    │                │               │              │
  │← WebSocket /stream ───│ 推送 new_message   │                │               │              │
  │  + now_playing        │                    │                │               │              │
  │                        │                    │                │               │              │
  │  存入 state.json ─────│──────────────────────────────────────────────────────│
```

### 3.3 场景 C：页面首次加载 — DJ 开场白

```
场景：用户打开 PWA 页面

PWA UI                 SERVER              CONTEXT.JS       LLM.JS            STATE
  │                        │                    │                │               │
  │─ GET /api/greeting ──→│                    │                │               │
  │                        │─ 获取天气 ────────→│                │               │
  │                        │─ 获取时间/日期     │                │               │
  │                        │─ 加载用户偏好 ────────────────────────────────────→│
  │                        │                    │─ 拼接开场 Prompt│               │
  │                        │                    │  (强调: 需要    │               │
  │                        │                    │   自我介绍+     │               │
  │                        │                    │   推荐1首开场曲  │               │
  │                        │                    │   包含歌曲背景)  │               │
  │                        │                    │                │               │
  │                        │                    │─ 完整 Prompt ─→│               │
  │                        │                    │                │← intent=play  │
  │                        │                    │                │  say="早上好， │
  │                        │                    │                │  我是你的私人  │
  │                        │                    │                │  电台，现在阳光│
  │                        │                    │                │  正好，不如听  │
  │                        │                    │                │  一首舒缓轻快  │
  │                        │                    │                │  的《xxx》..."  │
  │                        │                    │                │  play[]=[1首]  │
  │                        │                    │                │               │
  │                        │─ 获取歌曲 URL ────→ 网易云 API       │               │
  │                        │─ TTS 合成 ────────→ Fish Audio      │               │
  │                        │                    │                │               │
  │← 响应 {say,           │                    │                │               │
  │   say_audio_url,      │                    │                │               │
  │   play: [{name,       │                    │                │               │
  │     artist, url}]}    │                    │                │               │
  │                        │                    │                │               │
  │  UI: DJ 消息气泡出现   │                    │                │               │
  │  自动播放 TTS 语音     │                    │                │               │
  │  自动播放推荐曲目      │                    │                │               │
```

### 3.4 场景 D：自动续播 — 队列耗尽前静默追加

```
场景：播放器队列剩余 ≤ 2 首，前端触发自动续播

PWA Player            SERVER (continue.js)  CONTEXT.JS       LLM.JS            网易云API
  │                        │                    │                │               │
  │ 队列剩余 ≤ 2 首        │                    │                │               │
  │─ POST /api/continue ──→│                    │                │               │
  │  { previousTheme,      │─ buildPrompt({     │                │               │
  │    lastSegue }         │    continuationMode:│               │               │
  │                        │    true }) ────────→│               │               │
  │                        │                    │─ 拼接 Prompt   │               │
  │                        │                    │  ① persona     │               │
  │                        │                    │  ② user taste  │               │
  │                        │                    │  ④ 播放历史(20) │               │
  │                        │                    │  ④b 去重黑名单  │               │
  │                        │                    │  ⑥b 续播上下文  │               │
  │                        │                    │                │               │
  │                        │                    │─ 完整 Prompt ─→│               │
  │                        │                    │                │─ DeepSeek推理 │
  │                        │                    │                │← intent=play  │
  │                        │                    │                │  play[]=[5-10首]│
  │                        │                    │                │  theme_tag,   │
  │                        │                    │                │  segue        │
  │                        │                    │← 解析结果      │               │
  │                        │                    │                │               │
  │                        │─ enrichWithUrls ───────────────────────────────────→│
  │                        │← 音频 URL ──────────────────────────────────────────│
  │                        │                    │                │               │
  │                        │─ savePlay() 记录   │                │               │
  │                        │  (source=          │                │               │
  │                        │   "continuation")  │                │               │
  │                        │                    │                │               │
  │← { play[], theme_tag, │                    │                │               │
  │    segue, batch_index }│                   │                │               │
  │                        │                    │                │               │
  │  addToQueue(play)      │                    │                │               │
  │  ★ 不中断当前播放       │                    │                │               │
  │  ★ 合成完整 TTS 播报（say + intro/outro + segue）│                │               │
  │  ★ 不显示聊天气泡       │                    │                │               │
```

### 3.5 歌曲间 DJ 播报

```
播放器内部流（前端 player.js）：

歌曲 N 播放完毕（audio.ended）
    │
    ├── ★ 将转场词作为聊天气泡插入对话区
    │       │  window.AIaudioChat.addMessageBubble({
    │       │    role: 'assistant',  content: intro|outro 文本,
    │       │    metadata: { intent: 'transition', ... }
    │       │  })
    │       │  同时保留播放器 updateDJSay()（双表面展示）
    │
    ├── check: 歌曲 N 有 outro_audio_url? → 播放 outro TTS
    │       │
    │       └── outro TTS 结束
    │
    ├── check: 歌曲 N+1 有 intro_audio_url? → 播放 intro TTS
    │       │
    │       └── intro TTS 结束
    │
    └── playSong(歌曲 N+1)  ← 实际歌曲开始播放

特殊规则:
  - 第一首歌的 intro 不播放（say 已作为整批开场白）
  - intro 和 outro 不同时使用（避免重复过渡，优先 intro）
  - TTS 播放出错时直接跳过，不阻塞切歌
  - 播放 TTS 期间，前端同时在播放器区域和对话区域显示 DJ 播报文字和推荐理由
  - 转场气泡使用 role='assistant'，intent='transition'，与普通对话气泡样式一致
  - ★ playTTS() 通过一次性 ended 事件监听器驱动 TTS 播放链
    （修复：原先 onEnd 回调仅在 .catch() 播放失败时调用，成功时链条断裂）
```

### 3.5b TTS 语音配置

| 环境变量 | 说明 | 默认值 |
|---------|------|--------|
| `TTS_PROVIDER` | TTS 引擎选择 | `qwen` |
| `TTS_MODEL` | 覆盖默认语音模型（Qwen3: qwen3-tts-flash / qwen3-tts-turbo） | `qwen3-tts-flash` |
| `DASHSCOPE_VOICE` | Qwen3 声音角色（Cherry / Pony / Henry / Gary / Luna / Anne / Lily 等） | `Cherry` |
| `FISH_AUDIO_VOICE_ID` | Fish Audio 声音 ID | `default` |
```

### 3.6 前端队列管理

```
播放器队列生命周期：

setQueue(songs)           ← 用户主动交互 / 页面加载（替换队列）
      │
      ▼
  checkQueueLevel()       ← 初始化水位监测
      │
      ▼
  播放中...
      │
      ├── ended 事件 → nextSong() → checkQueueLevel()
      ├── error 事件 → nextSong() → checkQueueLevel()
      │
      ▼
  剩余 ≤ LOW_QUEUE_THRESHOLD (2 首)?
      │
      ├── 是 → requestContinuation()
      │         │
      │         ├── POST /api/continue
      │         ├── 获取 5-10 首新歌
      │         └── addToQueue(play)  ← 追加到队尾（去重 + 上限裁剪）
      │
      └── 否 → 继续播放

addToQueue 保障：
  - 去重：过滤已在队列中的 song_id
  - 上限：MAX_QUEUE_SIZE = 50，超出时从队首移除已播歌曲
  - 防并发：continuationPending 标志防止重复请求
  - 重试：失败后 10 秒自动重试，空列表 30 秒后重试
```

## 4. 错误处理策略

| 故障场景 | 处理方式 |
|---------|---------|
| DeepSeek API 超时 (>20s) | 重试 1 次 → 回退至硬编码兜底响应；intent 默认为 "chat" |
| DeepSeek 返回非 JSON | llm.js 容错正则提取 + 默认兜底响应 |
| DeepSeek 返回缺少 intent 字段 | 根据 play[] 是否为空推断：play[] 非空 → "play"，否则 → "chat" |
| 网易云 API 无结果 | 返回 DeepSeek 推荐的歌名 + 提示"这首歌暂时找不到，换一首吧" |
| TTS 失败（Qwen3 / Fish 均不可用） | 跳过语音播报，仅文字展示（不阻塞消息发送） |
| Weather API 全部超时 | 三级回退：QWeather → OpenWeather → Mock 模拟 |
| UPnP 设备不可达 | 回退至 PWA 内置 audio 标签播放 |
| state.json 写入失败 | 内存缓存 + 定时重试持久化 |
| 对话历史过长超出上下文窗口 | 优先截断最早的对话记录，保留最近 20 轮 + 播放记录 |
| 用户反馈记录失败 | 不阻塞主流程，异步重试写入 |
| Agent 编排失败 | 回退至单管线模式 + 兜底响应 |

## 5. 可观测性架构（★ v1.2 新增）

### 5.1 三层可观测性

```
┌─────────────────────────────────────────────────────────────┐
│  第一层：结构化日志 (Logger)                                 │
│  ┌─────────────────────────────────────────────────────┐    │
│  │ 级别: DEBUG → INFO → WARN → ERROR                   │    │
│  │ 输出: 控制台(ANSI彩色) + 文件(JSON Lines)            │    │
│  │ 文件: logs/combined-{date}.log + error-{date}.log   │    │
│  │ 元数据: module, traceId, latency, error              │    │
│  └─────────────────────────────────────────────────────┘    │
├─────────────────────────────────────────────────────────────┤
│  第二层：请求追踪 (Tracing)                                  │
│  ┌─────────────────────────────────────────────────────┐    │
│  │ traceId = x-trace-id 继承 或 crypto.randomUUID()    │    │
│  │ 注入: req.traceId → 所有下游模块                     │    │
│  │ 记录: METHOD URL → STATUS (latency ms)              │    │
│  │ 端到端: 前端 → HTTP → LLM → 响应 全程可追踪          │    │
│  └─────────────────────────────────────────────────────┘    │
├─────────────────────────────────────────────────────────────┤
│  第三层：指标收集 (Metrics)                                  │
│  ┌─────────────────────────────────────────────────────┐    │
│  │ 计数器: llm.calls, api.{ncm,weather,tts}.calls      │    │
│  │         http.requests, user.interactions            │    │
│  │ 直方图: llm.latency, api.*.latency                  │    │
│  │ 端点: GET /api/metrics → JSON 快照                  │    │
│  │ 摘要: 每小时自动控制台输出                            │    │
│  └─────────────────────────────────────────────────────┘    │
└─────────────────────────────────────────────────────────────┘
```

## 6. 多智能体数据流（★ v1.2 新增）

### 6.1 场景 E：多智能体协作路径（USE_AGENTS=true）

```
PWA UI    chat.js       Orchestrator    DJPersona    MusicCurator  UserProfiler
  │          │               │               │              │            │
  │─ POST ──→│               │               │              │            │
  │          │  USE_AGENTS?  │               │              │            │
  │          │  ─→ handleNaturalWithAgents() │              │            │
  │          │               │─ run(msg, env)│              │            │
  │          │               │  analyzeIntent│              │            │
  │          │               │─ 自然语言 ──→│              │            │
  │          │               │              │─ buildPrompt+askLLM        │
  │          │               │              │← {intent,say}│            │
  │          │               │  if play:    │              │            │
  │          │               │──────────────search+dedup──→│            │
  │          │               │←──{candidates}──────────────│            │
  │          │               │─ generateShow(candidates) ──→│           │
  │          │               │  ★ playCandidates 传入但当前版│              │           │
  │          │               │    本暂未注入 LLM Prompt（DJ  │              │           │
  │          │               │    通过自身推理生成播报）      │              │           │
  │          │               │              │←──{say,play}──│           │
  │          │               │─ recordInteraction() ───────────────────→│
  │          │               │← 聚合结果    │              │            │
  │          │← {intent,say,play[]}         │              │            │
  │          │─ TTS + savePlay              │              │            │
  │← 响应 ──│                               │              │            │
```

## 7. 部署架构
