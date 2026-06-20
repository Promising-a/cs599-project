# AIaudio — API Spec（接口规格）

> **版本**: v1.2 | **更新日期**: 2026-06-19 | **基于代码版本**: master

## 1. PWA ↔ 服务端 HTTP 接口

### 1.1 POST /api/chat — 对话交互

```
说明: 用户与 DJ 的核心对话接口。由 DeepSeek 推理判断 intent，
     后端根据 intent 决定是否调用音乐 API。

     意图校验 + 兜底（★ 更新）：
       - extractMusicPreferences() 从用户消息提取关键词
       - validatePlayMatchesRequest() 校验 play[] 是否匹配用户请求
         · 歌手名匹配 + 歌名匹配（用户可能说歌名而非歌手名）
       - 校验失败 → 直接搜索兜底：
         · 关键词匹配搜索结果中的艺人名 → 歌手请求（取 3 首）
         · 关键词不匹配艺人名 → 歌名请求（取 1 首最佳匹配）
       - 兜底 say 格式: "为你找到了{artist}的「{name}」，马上播放～"
       - play 数组经 enrichWithUrls 后执行歌名去重（同一首歌多个版本只保留最佳版本）

Request:
  Content-Type: application/json
  Body: {
    "message": "string",        // 用户输入（必填）
    "context": {                // 可选：前端附加上下文
      "location": "string",     // 城市名
      "mood": "string"          // 用户手动标记的心情
    }
  }

Response:
  Content-Type: application/json
  Body: {
    "intent": "chat" | "play",  // ★ 新增：对话意图类型
                                //   "chat" → 纯文字回复，play[] 为空
                                //   "play" → 包含歌曲推荐，需要播放
    "say": "string",            // DJ 播报文本
    "say_audio_url": "string",  // TTS 音频 URL（intent="chat" 时可为 null）
    "play": [
      {
        "id": "number",
        "name": "string",
        "artist": "string",
        "url": "string",           // 音频直链
        "lyric": "string",         // 歌词（可选）
        "picUrl": "string",        // 专辑封面（可选）
        "reason": "string",        // 单曲推荐理由
        "intro": "string",         // ★ 歌曲介绍语（DJ 在歌曲播放前朗读）
        "intro_audio_url": "string", // intro 的 TTS 音频 URL
        "outro": "string",         // 歌曲后过渡语（可选）
        "outro_audio_url": "string" // outro 的 TTS 音频 URL
      }
    ],
    "reason": "string",         // 整体推荐理由
    "segue": "string"           // 下一段承接语
  }

intent 判断示例:
  用户说"好听"              → intent="chat",  say="很高兴你喜欢！...", play=[]
  用户说"来个周杰伦的"      → intent="play",  say="好的，为你找了几首...", play=[...]
  用户说"随便来首歌"        → intent="play",  say="好的，为你随机推荐...", play=[...]（不是搜索"歌"）
  用户说"今天天气真好"      → intent="chat",  say="确实，阳光灿烂...", play=[]
  用户说"心情不好想听歌"    → intent="play",  say="理解，来点舒缓的...", play=[...]
  用户说"这首歌叫什么名字"  → intent="chat",  say="这首歌叫《xxx》...", play=[]
  用户说"换一首"            → intent="play",  say="好的，听听这首...", play=[...]

错误响应:
  400: { "error": "message is required" }
  500: { "error": "内部错误", "detail": "..." }
```

### 1.2 GET /api/now — 获取当前播放内容

```
Response: {
  "current": { "id": "number", "name": "string", "artist": "string" },
  "progress": "number",         // 播放进度 秒
  "say": "string",              // 当前/最近一条 DJ 播报
  "next_up": { "id": "number", "name": "string" }
}
```

### 1.3 GET /api/next — 获取下一首

```
Response: {
  "song": { "id": "number", "name": "string", "artist": "string" },
  "planned_at": "ISO8601"       // 计划播放时间
}
```

### 1.4 GET /api/taste — 读取用户听歌偏好（更新）

```
说明: 返回用户当前的音乐偏好画像。数据来源：
      - user/*.md 静态文件（初始偏好配置）
      - state.json feedbacks（动态反馈聚合）
      - state.json preferences（聚合后的偏好快照）

Response:
  Content-Type: application/json
  Body: {
    "top_genres": ["pop", "jazz"],
    "top_artists": ["artist_a"],
    "favorite_songs": [{ "id": 123, "name": "...", "artist": "..." }],
    "disliked_genres": ["heavy_metal"],
    "mood_rules": { "rain": "jazz", "sunny": "pop" },
    "updated_at": "ISO8601",
    "feedback_count": 42      // ★ 新增：累计收到的反馈数量
  }
```

### 1.5 GET /api/plan/today — 获取今日播放规划

```
Response: {
  "date": "2026-06-12",
  "plans": [
    { "time": "07:00", "theme": "晨间唤醒", "songs": [] },
    { "time": "09:00", "theme": "工作专注", "songs": [] }
  ]
}
```

### 1.6 GET /api/greeting — 页面加载时获取 DJ 开场白

```
说明: 用户打开 PWA 页面时调用。DJ 根据当前时间、天气、用户偏好
      生成个性化的自我介绍 + 推荐一首开场曲。

Request: 无参数（服务端自动获取时间和天气）

Response:
  Content-Type: application/json
  Body: {
    "say": "string",            // DJ 开场白，如：
                                // "早上好，我是你的私人电台 AIaudio。
                                //  现在阳光正好，不如听一首舒缓轻快的
                                //  《Sunny》来开启新的一天吧！
                                //  这首歌来自 Bobby Hebb，1966年发行，
                                //  被誉为'史上最乐观的歌曲'..."
    "say_audio_url": "string",  // 开场白 TTS 音频 URL
    "play": [
      {
        "id": "number",
        "name": "string",       // 开场曲名
        "artist": "string",
        "url": "string",
        "reason": "string"      // 为什么推荐这首作为开场曲
      }
    ],
    "reason": "string"
  }

开场白生成规则:
  - 根据时间段问候：早上好(6-12) / 下午好(12-18) / 晚上好(18-24) / 夜深了(0-6)
  - 提及天气：阳光正好 / 雨声淅沥 / 夜幕降临 等
  - DJ 自我介绍：体现 AIaudio 的人格特色
  - 推荐 1 首开场曲 + 简短歌曲背景介绍（时代背景、创作故事、音乐特色）
  - 语言风格：温暖、叙事化，像真人电台主持人

错误响应:
  500: { "error": "greeting generation failed" }
```

### 1.6b POST /api/continue — 自动续播（★ 新增）

```
说明: 播放器队列即将耗尽时，前端自动请求下一批歌曲。
      追加而非替换，保持主题连贯。合成完整 DJ 播报 TTS（开场白 + 每首转场词 + 承接语）。

Request:
  Content-Type: application/json
  Body: {
    "previousTheme": "string",   // 上一批主题标签
    "lastSegue": "string"        // 上一批承接语
  }

Response:
  Content-Type: application/json
  Body: {
    "play": [
      {
        "id": "number",
        "name": "string",
        "artist": "string",
        "url": "string",
        "lyric": "string",
        "picUrl": "string",
        "reason": "string",
        "intro_audio_url": "string",   // ★ 歌曲介绍 TTS 音频 URL
        "outro_audio_url": "string"    // ★ 歌曲后过渡 TTS 音频 URL
      }
    ],
    "theme_tag": "string",          // 本批主题标签，供下次续播使用
    "segue": "string",              // 承接语文本
    "say": "string",                // ★ DJ 开场白文本（续播批次）
    "say_audio_url": "string",      // ★ DJ 开场白 TTS 音频 URL
    "segue_audio_url": "string",    // ★ 承接语 TTS 音频 URL
    "batch_index": 0                // 批次序号，递进
  }

续播规则:
  - 推荐 5-10 首歌曲（比主动交互更多，保证连续播放）
  - 合成完整 DJ 播报 TTS（say + intro/outro + segue），像电台一样持续陪伴
  - 不保存 chat message（非用户可见对话）
  - 保持主题连贯：基于上一批 theme_tag 推荐，风格自然过渡
  - 去重：过滤 24 小时内已播放歌曲（按 song_id）
  - 歌名去重：同一首歌多个版本只保留最佳版本（按 normalizeText 归一化后去重）

错误响应:
  500: { "error": "续播请求失败", "play": [], "theme_tag": "", "segue": "", "batch_index": 0 }
```

### 1.7 GET /api/messages — 获取对话历史

```
说明: 返回当前会话的对话消息列表，用于前端加载/恢复聊天记录。

Request:
  Query: ?mode=today            // 默认，返回今日消息
  Query: ?mode=before&cursor=<ts>&limit=N  // 分页：加载指定时间之前的消息

Response:
  Content-Type: application/json
  Body: {
    "messages": [
      {
        "id": "string",
        "role": "user" | "assistant" | "system",
        "content": "string",      // 消息文本内容
        "timestamp": "ISO8601",
        "metadata": {             // 仅 assistant 消息带有
          "intent": "chat" | "play",
          "audio_url": "string",  // TTS 语音回放 URL（如有）
          "songs": [              // 推荐歌曲（如有）
            { "id": "number", "name": "string", "artist": "string" }
          ]
        }
      }
    ],
    "has_more": true | false
  }

错误响应:
  500: { "error": "failed to load messages" }
```

### 1.8 POST /api/feedback — 记录用户对歌曲的评价

```
说明: 当用户对歌曲做出评价（"好听"、"太吵了"等），
      系统从对话中提取评价并写入反馈记录，
      用于长期更新用户音乐偏好画像。

      注意: 此接口处理从对话文本中自动提取的评价。
           前端"喜欢"按钮（🤍/❤️）使用独立的 POST /api/like 接口（见 1.10）。
           feedback 侧重对话语义分析，like 侧重 UI 显式操作。

Request:
  Content-Type: application/json
  Body: {
    "song_id": "number",       // 歌曲 ID（可选）
    "song_name": "string",     // 歌曲名（可选）
    "song_artist": "string",   // 艺人名（可选）
    "rating": "like" | "neutral" | "dislike",  // 评价类型
    "comment": "string"        // 用户原始评价文本
  }

  注意: 此接口通常由后端在 /api/chat 处理过程中自动调用，
        前端也可在用户点击"喜欢/不喜欢"按钮时主动调用。

Response:
  Content-Type: application/json
  Body: {
    "ok": true,
    "id": "string"             // 反馈记录 ID
  }

错误响应:
  400: { "error": "rating is required (like/neutral/dislike)" }
  500: { "error": "failed to save feedback" }
```

### 1.8b GET /api/location — IP 定位获取城市

```
说明: 通过客户端 IP 自动检测用户所在城市，用于天气查询。
      被 chat.js 和 greeting.js 依赖。

Request: 无参数（服务端从 x-forwarded-for 或 req.ip 获取 IP）

Response:
  Content-Type: application/json
  Body: {
    "city": "string",          // 城市名（如 "上海"）
    "country": "string",       // 国家代码
    "lat": "number",           // 纬度
    "lon": "number",           // 经度
    "detected": true           // 是否成功检测
  }

检测失败:
  { "city": null, "detected": false }

数据源: ip-api.com（免费，无需 API Key）
隐私: 忽略本地/私有 IP（127.0.0.1, 192.168.x.x, 10.x.x.x 等）
```

### 1.8c GET /api/lyric/:id — 获取歌词

```
说明: 根据网易云歌曲 ID 获取 LRC 格式歌词。

Request:
  Param: :id 为网易云歌曲 ID（纯数字）

Response:
  Content-Type: application/json
  Body: {
    "id": "number",
    "lyric": "string"          // LRC 格式歌词文本
  }

错误响应:
  400: { "error": "id must be a number" }
```

### 1.9 WS /stream — WebSocket 实时数据流

```
方向: Server → Client (双向: Client 可发送 pong)
连接: ws://localhost:8080/stream

消息类型:
  now_playing:    { type: "now_playing", song: {...}, progress: 0, say: "..." }
                  当前播放内容变化时推送

  plan_changed:   { type: "plan_changed", new_plan: {...} }
                  播放计划更新时推送

  dj_speaking:    { type: "dj_speaking", audio_url: "/tts/xxx.wav" }
                  DJ 语音播报时推送（前端自动播放音频）

  new_message:    { type: "new_message",
                    message: {
                      "id": "string",
                      "role": "assistant" | "system",
                      "content": "string",
                      "timestamp": "ISO8601",
                      "intent": "chat" | "play",
                      "audio_url": "string"
                    }}
                  服务端主动推送的新消息（如定时调度触发 DJ 说话）

  greeting:       { type: "greeting",
                    message: {...} }
                  页面首次连接时推送 DJ 开场白消息

  scheduled_plan: { type: "scheduled_plan",
                    theme: "string",
                    songs: [{ name, artist, reason }],
                    say: "string",
                    timestamp: "ISO8601" }
                  Scheduler 定时触发 LLM 生成播放计划后推送到前端
                  （仅在用户空闲 > 30 分钟时推送，避免打扰）

  error:          { type: "error", message: "..." }

心跳: 每 30 秒发送 { type: "ping" }，客户端应回复 { type: "pong" }
      30 秒无响应则服务端断开连接

连接时行为: 客户端连接后，服务端自动推送当前播放状态（now_playing）
```

### 1.10 POST /api/like + GET /api/like — 喜欢/取消喜欢（★ 新增）

```
说明: 前端播放器"喜欢"按钮（🤍/❤️）的切换接口。
      数据存储在 user/like.json。

POST /api/like — 切换喜欢状态:
  Request:
    Content-Type: application/json
    Body: {
      "song_id": "number|null",   // 歌曲 ID（可选）
      "song_name": "string",      // 歌曲名（必填）
      "song_artist": "string"     // 艺人名
    }

  Response:
    Content-Type: application/json
    Body: {
      "liked": true | false,      // true=已喜欢, false=已取消
      "total": 0                  // 当前喜欢总数
    }

  逻辑: 若歌曲已在列表 → 取消喜欢（删除）；若不在 → 添加喜欢

GET /api/like — 获取喜欢列表:
  Response:
    Content-Type: application/json
    Body: {
      "likes": [
        {
          "name": "string",
          "artist": "string",
          "id": "number|null",
          "liked_at": "ISO8601"
        }
      ],
      "total": 0
    }

  用途: 页面加载时预加载，恢复按钮状态

错误响应:
  400: { "error": "song_name is required" }
  500: { "error": "读取喜欢列表失败" }
```

### 1.11 POST /api/favorite — 收藏歌曲到歌单（★ 新增）

```
说明: 前端播放器"收藏"按钮（☆/★）的接口。
      将歌曲追加到 user/wyy_songs.json（如不存在）。

POST /api/favorite:
  Request:
    Content-Type: application/json
    Body: {
      "song_id": "number|null",   // 歌曲 ID（可选）
      "song_name": "string",      // 歌曲名（必填）
      "song_artist": "string"     // 艺人名
    }

  Response:
    Content-Type: application/json
    Body: {
      "saved": true | false,       // true=已保存, false=已存在
      "already_exists": true | false,
      "total": 0                   // 歌单当前总数
    }

  逻辑: 若歌曲已存在（按 name+artist 去重）→ 跳过；
        否则追加 { name, artist, id, collected_at }

错误响应:
  400: { "error": "song_name is required" }
  500: { "error": "收藏失败" }
```

### 1.12 GET /api/health — 健康检查

```
说明: Docker HEALTHCHECK 及监控探活使用。
      在 server/index.js 内联实现。

Response:
  Content-Type: application/json
  Body: {
    "status": "ok",
    "time": "ISO8601"
  }
```

### 1.13 GET /api/metrics — 系统指标（★ v1.2 新增）

```
说明: 返回系统运行指标 JSON 快照，供监控和评估使用。

Response:
  Content-Type: application/json
  Body: {
    "uptime": 3600,                    // 运行秒数
    "uptimeDisplay": "1h 0m 0s",       // 可读格式
    "bootTime": "2026-06-19T08:00:00.000Z",
    "counters": {
      "llm.calls.total": 42,
      "llm.calls.success": 40,
      "llm.calls.failure": 2,
      "llm.tokens.prompt": 250000,
      "llm.tokens.completion": 18000,
      "api.ncm.calls": 85,
      "api.ncm.errors": 3,
      "api.weather.calls": 12,
      "api.weather.errors": 0,
      "api.tts.calls": 15,
      "api.tts.errors": 1,
      "http.requests.total": 128,
      "user.interactions": 35,
      "user.feedbacks": 15
    },
    "histograms": {
      "llm.latency": {
        "count": 42, "avg": 2340, "p50": 2100,
        "p95": 4500, "p99": 5200, "min": 1200, "max": 5500
      },
      "api.ncm.latency": {
        "count": 85, "avg": 890, "p50": 750,
        "p95": 1800, "p99": 2500, "min": 200, "max": 3200
      }
    }
  }
```

---

## 2. 服务端 ↔ 外部 API 接口

### 2.1 网易云音乐 API (NeteaseCloudMusicApi)

```
调用方式: require("NeteaseCloudMusicApi")

接口列表:
  search({ keywords, limit: 10, type: 1 })
    → { result: { songs: [{ id, name, artists: [{name}], album: {name} }] } }

  song_url({ id })
    → { data: [{ url: "音频直链", br: 码率 }] }

  lyric({ id })
    → { lrc: { lyric: "歌词文本" } }

  recommend({ playlist_id })
    → { playlist: { tracks: [...] } }
```

### 2.2 TTS API — 语音合成（双引擎）

**引擎选择**: 由 `TTS_PROVIDER` 环境变量控制，默认 `"qwen"`
**语音模型**: 由 `TTS_MODEL` 环境变量覆盖默认模型（Qwen3 默认 `qwen3-tts-flash`）
**声音选择**: Qwen3 由 `DASHSCOPE_VOICE` 控制（默认 `Cherry`），Fish Audio 由 `FISH_AUDIO_VOICE_ID` 控制

#### 2.2.1 Qwen3 TTS（DashScope，默认引擎）

```
调用方式: HTTP POST
端点: https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation
认证: Authorization: Bearer {DASHSCOPE_API_KEY}
模型: 由 TTS_MODEL 环境变量控制，默认 qwen3-tts-flash（可选 qwen3-tts-turbo）
声音: 由 DASHSCOPE_VOICE 控制，默认 Cherry
      可选: Cherry / Pony / Henry / Gary / Luna / Anne / Lily 等
语言: 中文
输出格式: WAV

流程:
  1. POST 提交合成任务
  2. 从响应中提取音频 URL
  3. 下载音频内容写入本地文件
```

#### 2.2.2 Fish Audio TTS（备选引擎）

```
调用方式: HTTP POST
端点: https://api.fish.audio/v1/tts
认证: Authorization: Bearer {FISH_AUDIO_API_KEY}

请求:
  Content-Type: application/json
  Body: {
    "text": "string",
    "voice": "string",           // 声音 ID（由 FISH_AUDIO_VOICE_ID 环境变量控制）
    "format": "mp3"
  }

返回: audio/mpeg 二进制流
注意: Fish Audio 可能需要通过 HTTPS_PROXY 访问
```

**缓存策略**: `pwa/assets/tts/{md5(provider + text)[:12]}.{wav|mp3}`
  合成前先检查本地缓存（最多保留 100 个文件），命中则直接返回文件路径

### 2.3 飞书日历 API

```
调用方式: HTTP GET (飞书开放平台)
认证: tenant_access_token (通过 app_id + app_secret 换取)

端点: https://open.feishu.cn/open-apis/calendar/v4/calendars/{calendar_id}/events
参数: start_time, end_time (ISO8601)

返回: {
  items: [{ summary: "会议", start_time: "...", end_time: "..." }]
}

使用: 读取用户当日日程，注入 Prompt 片段③
```

### 2.4 天气 API — 三级回退链

**回退顺序**: QWeather → OpenWeather → Mock

#### 2.4.1 QWeather（和风天气，首选）

```
调用方式: HTTP GET
端点: https://devapi.qweather.com/v7/weather/now
认证: X-QW-Api-Key: {QWEATHER_API_KEY}
参数: location={city_id}

返回: {
  now: { temp, feelsLike, text: "晴", windDir, humidity }
}

优势: 中国城市低延迟
```

#### 2.4.2 OpenWeather（全球备选）

```
调用方式: HTTP GET
端点: https://api.openweathermap.org/data/2.5/weather
参数: q={city}&appid={API_KEY}&units=metric&lang=zh_cn

返回: {
  weather: [{ main: "Rain", description: "小雨" }],
  main: { temp: 15, humidity: 80 }
}
```

#### 2.4.3 Mock（兜底）

当以上两个 API 均失败时，根据当前季节和时间段生成符合常理的模拟天气数据。

使用: 注入 Prompt 片段③，影响歌曲推荐情绪倾向

### 2.5 UPnP (Naim 音响)

```
调用方式: node-upnp-client 或 node-ssdp

能力:
  - discover(): 发现局域网内 UPnP 设备
  - play(url): 推送音频 URL 到设备
  - pause(): 暂停
  - setVolume(n): 设置音量

协议: SSDP 发现 + AVTransport 控制
```

---

## 3. DeepSeek API 调用规范

### 3.1 请求格式

```
端点: POST https://api.deepseek.com/v1/chat/completions
认证: Authorization: Bearer {DEEPSEEK_API_KEY}
Content-Type: application/json

请求体:
{
  "model": "deepseek-v4-flash",
  "messages": [
    { "role": "system", "content": "<SYSTEM_INSTRUCTIONS>" },
    { "role": "user",   "content": "<prompt>" }
  ],
  "response_format": { "type": "json_object" },
  "temperature": 0.6,
  "max_tokens": 4096
}
```

- 接口兼容 OpenAI Chat Completions 格式
- `response_format: { type: "json_object" }` 强制模型返回合法 JSON（无需手动剥 markdown 包裹）
- `temperature: 0.6` 在创意和一致性间取得平衡
- `max_tokens: 4096` 覆盖最长 DJ 播报 + 多首歌曲推荐
- `model` 由 `DEEPSEEK_MODEL` 环境变量控制，默认 `deepseek-chat`，当前生产使用 `deepseek-v4-flash`

### 3.2 Prompt 结构

```
系统指令（来自 dj-persona.md）:
  你是一个个人 AI 电台 DJ，名叫 AIaudio...

用户偏好数据（来自 user/*.md）:
  用户喜欢的流派: ...
  日常作息: ...

实时环境（来自 services）:
  当前时间: 2026-06-12 周五 18:30
  天气: 小雨，15°C
  今日日程: 18:00 健身

历史播放（来自 state.json）:
  最近播放: ...

用户输入:
  今天下雨心情不太好，推荐几首歌

请以 JSON 格式返回你的推荐...
```

### 3.3 输出 JSON Schema

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "required": ["intent", "say", "play", "reason", "segue"],
  "properties": {
    "intent": {
      "type": "string",
      "enum": ["chat", "play"],
      "description": "对话意图类型。chat=纯文字回复，不需要音乐；play=推荐歌曲，后端调用音乐API获取音频URL"
    },
    "say": {
      "type": "string",
      "description": "DJ 要说的话。intent=chat 时是纯对话回复；intent=play 时是歌曲推荐播报语（会通过 TTS 合成语音）"
    },
    "play": {
      "type": "array",
      "description": "推荐歌曲列表。intent=chat 时为空数组 []；intent=play 时包含 1-3 首歌曲",
      "items": {
        "type": "object",
        "required": ["name", "artist"],
        "properties": {
          "id": { "type": "number", "description": "网易云歌曲 ID（可选，用于精确获取音频URL）" },
          "name": { "type": "string" },
          "artist": { "type": "string" },
          "reason": { "type": "string", "description": "每首歌的推荐理由（一句话）" }
        }
      }
    },
    "reason": {
      "type": "string",
      "description": "整体推荐逻辑（展示给用户看）"
    },
    "segue": {
      "type": "string",
      "description": "下一段的承接语（可选，用于多轮对话间的自然过渡）"
    }
  }
}
```

### 3.4 容错策略

```
1. API 超时: 20 秒 HTTP 超时 + 1 次重试 → 返回硬编码兜底响应
2. JSON 解析失败: json_object 模式大幅降低此概率；仍有问题时正则提取 say/play 字段兜底
3. play[] 为空但 intent="play": 使用 state.json 中最常播放的歌曲作为兜底
4. API 返回非 200: 记录状态码 + 响应体，返回兜底
5. 完全失败: 返回 { say: "抱歉，我暂时有点问题...", play: [], ... }
```

---

## 4. Agent 内部接口（★ v1.2 新增）

### 4.1 OrchestratorAgent

```
入口: POST /api/chat → handleNaturalWithAgents() (USE_AGENTS=true 时)
输入: { message: string, env: { weather, calendar, now }, traceId: string }
输出: { intent: "chat"|"play", say: string, say_audio_url: string|null,
        play: [{ id, name, artist, url, lyric, reason }],
        reason: string, segue: string }

内部流程:
  1. ROUTER.analyzeIntent(message) → 指令/自然语言
  2. 自然语言 → DJPersonaAgent.run({ message, env, mode })
  3. if intent=play → MusicCuratorAgent.run({ preferences, limit })
  4. UserProfilerAgent.run({ message, llmResponse, intent }) (异步)
  5. state.saveMessage() + 聚合返回
```

### 4.2 DJPersonaAgent

```
输入: { userMessage, env, mode: "chat"|"play", playCandidates? }
输出: LLM 结构化响应 { intent, say, play[], reason, segue }
封装: llm.js askLLM() + context.js buildPrompt()
方法:
  chatReply(userMessage, env) → 纯闲聊回复
  generateShow(userMessage, env, playCandidates) → 带推荐播报
```

### 4.3 MusicCuratorAgent

```
输入: { preferences: { artist?, genre?, keyword? }, limit: number }
输出: { candidates: [{ id, name, artist, url, lyric, picUrl }],
        searchLog: object }

内部流程:
  _searchByArtist(artist) → ncm.search + 过滤匹配艺人
  _searchByGenre(genre)   → ncm.search
  _dedupRecent()          → 排除 24h 已播 (state.getRecentPlays)
  _scoreAndRank()         → ncm.scoreCandidate 打分排序
  _enrich()               → ncm.enrichWithUrls 补充音频 URL
```

### 4.4 UserProfilerAgent

```
输入: { userMessage, llmResponse, intent }
输出: { feedbackDetected: boolean, preferencesUpdated: boolean, insights: [] }

内部流程:
  1. _detectFeedback(message) → "like"|"dislike"|null
  2. state.saveFeedback() 写入评价
  3. analyzeTaste.analyze(userDir) 品味分析
  4. state.touchSession() 更新时间戳
```

---

## 5. MCP 工具注册表接口（★ v1.2 新增）

### 5.1 ToolRegistry

```
类: ToolRegistry (单例)
方法:
  registerTool({ name, description, inputSchema, handler })
    → 注册一个新工具到全局注册表

  listTools()
    → [{ name, description, inputSchema }]  工具发现

  callTool(name, args)
    → { content: [{ type: "text", text: "JSON结果" }], isError?: true }
       JSON-RPC 风格调用结果

  getOpenAIToolDefs()
    → [{ type: "function", function: { name, description, parameters } }]
       OpenAI Function Calling 兼容格式

属性:
  count → 已注册工具数量
```

### 5.2 已注册工具一览

| 工具名 | 描述 | 参数 | 对应服务 |
|--------|------|------|----------|
| `music_search` | 网易云曲库搜索 | `{ query, limit? }` | ncm.search() |
| `music_url` | 获取歌曲播放URL | `{ songId? }` 或 `{ songIds[] }` | ncm.songUrl/songUrlBatch() |
| `music_lyric` | 获取歌词 | `{ songId }` | ncm.lyric() |
| `weather_current` | 当前天气查询 | `{ city }` | weather.getCurrent() |
| `calendar_today` | 今日日程 | `{}` | feishu.getTodayEvents() |
| `taste_profile` | 用户音乐品味 | `{}` | analyzeTaste.analyze() |
| `player_state` | 播放器状态 | `{}` | state.getRecentPlays(1) |
| `state_history` | 播放/对话历史 | `{ count? }` | state.getRecentPlays/Messages() |
| `upnp_discover` | UPnP设备发现 | `{}` | upnp.discover() |
