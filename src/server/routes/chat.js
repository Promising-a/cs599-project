/**
 * POST /api/chat — 对话交互
 *
 * 用户与 DJ 的核心对话接口。由 DeepSeek 推理判断 intent，
 * 后端根据 intent 决定是否调用音乐 API。
 */
const express = require("express");
const router = express.Router();

const { analyzeIntent } = require("../router");
const { buildPrompt } = require("../context");
const { askLLM } = require("../llm");
const weather = require("../services/weather");
const feishu = require("../services/feishu");
const ncm = require("../services/ncm");
const state = require("../state");
const tts = require("../tts");
const { UserProfilerAgent } = require("../agents/user-profiler");

// 已知的风格/流派关键词（用于校验 play 数组是否匹配用户请求）
const GENRE_KEYWORDS = [
  "爵士", "Jazz", "摇滚", "Rock", "民谣", "Folk", "流行", "Pop", "古典",
  "Classical", "嘻哈", "Hip-Hop", "说唱", "Rap", "电子", "Electronic",
  "R&B", "节奏蓝调", "蓝调", "Blues", "轻音乐", "纯音乐", "轻音乐",
  "动漫", "ACG", "儿歌", "粤语", "国语", "华语", "欧美", "日语", "韩语",
];

// 停用词：提取点歌关键词时应忽略的通用词，不能当作歌手名
const STOP_WORDS = ["歌", "歌曲", "音乐", "一首", "一首歌", "几首", "几首歌", "曲子"];

// 泛化/随机请求标记词：用户只是"随便听听"，没有明确偏好
const GENERIC_MARKERS = ["随便", "随意", "随机", "任意", "都行", "都可以"];

/**
 * 从用户输入中提取明确的音乐偏好（歌手/风格/情绪）
 * 规则：
 *   - 点歌句型
 *   - 停用词过滤：排除"歌"、"歌曲"等
 *   - 泛化请求："随便来首"不触发精确搜索
 */
function extractMusicPreferences(message) {
  const msg = message.trim();
  const result = {};

  // 0. 泛化/随机请求 —— 不提取任何偏好，完全交给 LLM
  if (GENERIC_MARKERS.some((m) => msg.includes(m))) {
    result.isGeneric = true;
    return result;
  }

  // 1. 常见点歌句型匹配
  const patterns = [
    /来(?:一)?首\s*([^\s，。！？,.!?、的]{1,20})(?:\s*(?:的)?(?:歌|歌曲|音乐|的))?/,
    /放\s*(?:一?首)?\s*([^\s，。！？,.!?、的]{1,20})(?:\s*(?:的)?(?:歌|歌曲|音乐|的))?/,
    /来\s*(?:一?首|点|个)\s*([^\s，。！？,.!?、的]{1,20})(?:\s*(?:的)?(?:歌|歌曲|音乐|的))?/,
    /有没有\s*([^\s，。！？,.!?、的]{1,20})(?:\s*(?:的)?(?:歌|歌曲|音乐|的))?/,
    /来点\s*([^\s，。！？,.!?、的]{1,20})(?:\s*(?:的)?(?:歌|歌曲|音乐|的))?/,
    /听\s*([^\s，。！？,.!?、的]{1,20})(?:\s*(?:的)?(?:歌|歌曲|音乐|的))?/,
    /推荐\s*(?:一?首)?\s*([^\s，。！？,.!?、的]{1,20})(?:\s*(?:的)?(?:歌|歌曲|音乐|的))?/,
    /([^\s，。！？,.!?、]{2,20})\s*(?:的歌|的歌曲|的音乐)/,
  ];
  for (const p of patterns) {
    const m = msg.match(p);
    if (m && m[1]) {
      result.rawKeyword = m[1];
      break;
    }
  }

  // 1.5 过滤停用词
  if (result.rawKeyword && STOP_WORDS.includes(result.rawKeyword)) {
    console.log(`[chat] 提取的关键词 "${result.rawKeyword}" 是停用词，已忽略`);
    result.rawKeyword = undefined;
  }

  // 2. 判断是风格还是歌手
  if (result.rawKeyword) {
    const kw = result.rawKeyword;
    const genreHit = GENRE_KEYWORDS.find(
      (g) => kw.includes(g) || g.toLowerCase().includes(kw.toLowerCase())
    );
    if (genreHit) {
      result.genre = genreHit;
    } else {
      result.artist = kw;
    }
  }

  // 3. 整句中扫描风格关键词（补充）
  if (!result.genre) {
    for (const g of GENRE_KEYWORDS) {
      if (msg.includes(g)) {
        result.genre = g;
        if (!result.rawKeyword) result.rawKeyword = g;
        break;
      }
    }
  }

  return result;
}

/**
 * 校验 play 数组是否与用户明确要求匹配
 * @returns { matched: boolean, reason?: string }
 */
function validatePlayMatchesRequest(play, preferences) {
  if (!preferences || (!preferences.artist && !preferences.genre)) {
    return { matched: true }; // 用户没明确要求，不必校验
  }
  if (!Array.isArray(play) || play.length === 0) {
    return { matched: false, reason: "play 数组为空" };
  }

  let matchCount = 0;
  // 用户输入的关键词可能是歌名而非歌手名，提取出来用于歌名模糊匹配
  const keyword = (preferences.rawKeyword || preferences.artist || "").toLowerCase();
  for (const song of play) {
    let ok = false;
    // 歌手匹配
    if (preferences.artist && song.artist) {
      const a = String(song.artist).toLowerCase();
      const target = preferences.artist.toLowerCase();
      if (a.includes(target) || target.includes(a)) ok = true;
    }
    // 歌名匹配（用户说的可能是歌名，"来首普通朋友" → 关键词是歌名不是歌手）
    if (!ok && keyword && song.name) {
      const n = String(song.name).toLowerCase();
      if (n.includes(keyword) || keyword.includes(n)) ok = true;
    }
    // 风格匹配（简单名字里包含风格词）
    if (!ok && preferences.genre && song.artist) {
      const combined = String(song.artist + " " + (song.name || "")).toLowerCase();
      if (combined.includes(preferences.genre.toLowerCase())) ok = true;
    }
    if (ok) matchCount++;
  }

  // 至少 1 首匹配算通过
  if (matchCount === 0) {
    return {
      matched: false,
      reason: `你请求的是「${preferences.rawKeyword || preferences.artist || preferences.genre}」，但 play 数组里没有一首匹配`,
    };
  }
  return { matched: true };
}

/**
 * 从用户消息中自动检测评价并记录反馈
 */
function detectAndRecordFeedback(userMessage) {
  // ★ 统一使用 UserProfilerAgent.extractKeywords() 检测评价
  const feedback = UserProfilerAgent.extractKeywords(userMessage);
  if (feedback) {
    const recentPlays = state.getRecentPlays(1);
    const lastPlay = recentPlays.length > 0 ? recentPlays[0] : null;

    state.saveFeedback({
      song_id: lastPlay?.song_id || null,
      song_name: lastPlay?.song_name || "未知歌曲",
      artist: lastPlay?.artist || null,
      rating: feedback.rating,
      comment: userMessage,
    });

    console.log(`[chat] 自动记录反馈: rating=${feedback.rating}, comment="${userMessage}"`);
    return true;
  }
  return false;
}

router.post("/", async (req, res) => {
  try {
    const { message, context = {} } = req.body;

    if (!message || !message.trim()) {
      return res.status(400).json({ error: "message is required" });
    }

    // 记录用户交互时间（用于 scheduler 空闲检测）
    state.touchSession();

    // 意图分流
    const intent = analyzeIntent(message);

    // 简单指令处理
    if (intent.type === "command") {
      return handleCommand(intent, res);
    }

    // ---- 自然语言 ----

    // 获取实时环境
    let city = context.location;
    if (!city) {
      try {
        const ip = (req.headers["x-forwarded-for"] || "").split(",")[0].trim()
          || req.ip || req.socket?.remoteAddress || "";
        const loc = await require("../services/location").detectCity(ip);
        if (loc && loc.city) city = loc.city;
      } catch {}
    }
    city = city || process.env.DEFAULT_CITY || "北京";
    const [weatherData, calendarEvents] = await Promise.allSettled([
      weather.getCurrent(city),
      feishu.getTodayEvents(),
    ]);

    const env = {
      weather: weatherData.status === "fulfilled" ? weatherData.value : null,
      calendar:
        calendarEvents.status === "fulfilled" ? calendarEvents.value : [],
      now: new Date(),
    };

    // ★ 多智能体路径（环境变量 USE_AGENTS=true 时启用）
    if (process.env.USE_AGENTS === "true") {
      return handleNaturalWithAgents(req, res, message, env);
    }

    // 组装 Prompt
    const prompt = buildPrompt({
      userMessage: message,
      env,
      trace: { source: "user" },
    });

    // 调用 DeepSeek
    const llmResponse = await askLLM(prompt);
    let llmIntent = llmResponse.intent || "chat";

    // 保存用户消息
    state.saveMessage("user", message);

    // ★ 自动检测评价并记录反馈
    detectAndRecordFeedback(message);

    // ★ 兜底：当 LLM 误判为 "chat" 但用户消息明确包含点歌请求时，强制覆盖为 play
    //    DeepSeek 有时会因 prompt 过长/注意力分散而把"来首陶喆的歌"误判为闲聊
    if (llmIntent === "chat") {
      const forcePrefs = extractMusicPreferences(message);
      if (forcePrefs.artist || forcePrefs.genre) {
        console.log(
          `[chat] ⚠️ LLM 误判为 chat，但用户明确请求了 "${forcePrefs.rawKeyword || forcePrefs.artist || forcePrefs.genre}"，强制切换为 play`
        );
        llmIntent = "play";
        // 构造空 play 响应，后续 validatePlayMatchesRequest 会检测到不匹配并触发直接搜索兜底
        llmResponse.play = [];
        llmResponse.say = "";
        llmResponse.reason = "用户明确点歌，强制 play（LLM 误判纠正）";
      }
    }

    // ★ 根据 intent 分支处理
    let enrichedPlay = [];
    let sayAudioUrl = null;

    if (llmIntent === "play") {
      // ---- intent = "play"：调用音乐 API 和 TTS ----

      // ★ 用户明确点歌校验 + 兜底
      // 如果用户说"来首薛之谦的歌"，但 LLM 却推荐了 Norah Jones，
      // 则忽略 LLM 的 play 数组，直接搜索用户指定的关键词。
      const prefs = extractMusicPreferences(message);
      const hasExplicitRequest = !!(prefs.artist || prefs.genre);

      if (hasExplicitRequest) {
        const validation = validatePlayMatchesRequest(
          llmResponse.play || [],
          prefs
        );
        if (!validation.matched) {
          console.warn(
            `[chat] LLM 推荐与用户点歌不匹配: ${validation.reason} → 改用直接搜索兜底`
          );

          // 直接搜索用户关键词，按请求类型决定返回数量
          // 规则：关键词匹配到歌手名 → 歌手请求（多首）；否则 → 歌名请求（1首）
          try {
            const keyword = prefs.rawKeyword || prefs.artist || prefs.genre || "";
            const searchResults = await ncm.search(keyword, 5);
            if (searchResults.length > 0) {
              // 判断关键词是歌手名还是歌名：搜索结果中是否有艺人名包含关键词
              const kwLower = keyword.toLowerCase();
              const isArtistRequest = searchResults.some(
                (s) => s.artist && String(s.artist).toLowerCase().includes(kwLower)
              );
              // 风格请求也保留多首
              const isGenreRequest = !!prefs.genre;

              if (isArtistRequest || isGenreRequest) {
                // 歌手/风格请求 → 多首
                const top = searchResults.slice(0, 3);
                llmResponse.play = top.map((s, i) => ({
                  name: s.name,
                  artist: s.artist,
                  reason: `为你搜索到的「${keyword}」热门作品`,
                  intro: i === 0 ? "" : (
                    s.album
                      ? `接下来是${s.artist}的《${s.name}》，收录在专辑《${s.album}》中，是「${keyword}」相关作品中非常受欢迎的一首。`
                      : `接下来是${s.artist}的《${s.name}》——在「${keyword}」相关的作品中，这首歌被很多乐迷视为必听之作，让我们一起来感受。`
                  ),
                  id: s.id,
                  picUrl: s.picUrl || null,
                  album: s.album || "",
                }));
                const names = top
                  .map((s) => `「${s.name}」${s.artist ? " - " + s.artist : ""}`)
                  .join("、");
                llmResponse.say = `好的，为你搜索了${keyword}的热门作品${names}，马上播放～`;
              } else {
                // 歌名请求 → 只取第一首最佳匹配
                const best = searchResults[0];
                llmResponse.play = [
                  {
                    name: best.name,
                    artist: best.artist,
                    reason: `你点播的「${keyword}」`,
                    intro: "",
                    id: best.id,
                    picUrl: best.picUrl || null,
                    album: best.album || "",
                  },
                ];
                llmResponse.say = `好的，为你找到了${best.artist}的「${best.name}」，马上播放～`;
              }
            } else {
              llmResponse.say = `抱歉，我暂时搜不到${keyword}的可播放曲目，试试换一个关键词？`;
              llmResponse.play = [];
            }
          } catch (e) {
            console.error("[chat] 兜底搜索失败:", e.message);
            llmResponse.play = [];
            llmResponse.say = `抱歉，搜索${prefs.rawKeyword || ""}时出现了问题，稍后再试试？`;
          }
        }
      }

      // 补充音频 URL（多候选搜索 + 打分排序 + 批量 URL + 候选兜底）
      try {
        enrichedPlay = await ncm.enrichWithUrls(llmResponse.play);
      } catch (e) {
        console.error("[chat] 音频 URL 补充失败:", e.message);
        enrichedPlay = llmResponse.play.map((s) => ({
          ...s,
          url: null,
          lyric: null,
          picUrl: null,
          _matchInfo: { failed: true },
        }));
      }

      // --- 歌名去重：同一首歌的多个版本（原版/Live/不同专辑）只保留最佳版本 ---
      const seenBaseNames = new Map(); // baseName → { song, priority, score }
      for (const song of enrichedPlay) {
        const baseName = ncm.normalizeText(song.name);
        const info = song._matchInfo || {};
        // 优先级：精确匹配(0) > 非翻唱且无版本差(1) > 有版本差但非翻唱(2) > 翻唱(3) > 无URL(9)
        let priority = 0;
        if (!song.url) priority = 9;
        else if (info.isCover) priority = 3;
        else if (info.versionDiff) priority = 2;
        else if (!info.isExact) priority = 1;
        const score = info.score ?? 0;

        const existing = seenBaseNames.get(baseName);
        if (
          !existing ||
          priority < existing.priority ||
          (priority === existing.priority && score > existing.score)
        ) {
          seenBaseNames.set(baseName, { song, priority, score });
        }
      }
      if (seenBaseNames.size < enrichedPlay.length) {
        const removed = enrichedPlay.length - seenBaseNames.size;
        console.log(
          `[chat] 歌名去重: ${enrichedPlay.length} → ${seenBaseNames.size}（移除 ${removed} 首同歌不同版本）`
        );
      }
      enrichedPlay = Array.from(seenBaseNames.values()).map((v) => v.song);

      // 兜底：enrichWithUrls 返回的歌曲若缺少歌词，直接用 ncm.lyric() 补拉
      for (const song of enrichedPlay) {
        if (!song.lyric && song.id) {
          try {
            const lrc = await ncm.lyric(song.id);
            song.lyric = lrc || "";
            if (!song.lyric) {
              console.log(`[chat] 补拉歌词仍为空 — ${song.name} (id=${song.id})`);
            }
          } catch (e) {
            console.error(`[chat] 补拉歌词失败 — ${song.name}:`, e.message);
          }
        }
      }

      // --- 根据匹配信息调整 DJ say，确保"推荐文字"与"实际歌曲"一致 ---
      const matchNotes = []; // DJ 在句末追加的小注
      const playedNames = []; // 用于"找不到"时的提示（用实际歌名而非 LLM 名）

      for (const song of enrichedPlay) {
        const info = song._matchInfo || {};
        if (info.failed || !song.url) {
          // 这首歌最终没能拿到 URL
          playedNames.push(`「${song.name}」`);
          continue;
        }

        playedNames.push(`「${song.name} - ${song.artist}」`);

        if (!info.isExact && info.llmName && info.llmName !== song.name) {
          // LLM 说的歌名 与 实际可播放的歌曲名/艺人 不完全一致
          // 例：LLM 说 "安静 - 周杰伦" → 实际播放到 "安静 (Live版) - 周杰伦"
          if (info.versionDiff) {
            matchNotes.push(`（「${info.llmName}」的原版暂不可播，已为你切换到现场/Live 版本）`);
          } else {
            matchNotes.push(`（为你找到的是「${song.name} - ${song.artist}」，与你说的「${info.llmName} - ${info.llmArtist}」略有不同）`);
          }
        }
      }

      // 统计可播放数量
      const playableCount = enrichedPlay.filter((s) => s.url).length;
      if (playableCount === 0 && enrichedPlay.length > 0) {
        const names = playedNames.length > 0 ? playedNames.join("、") : "你推荐的歌曲";
        llmResponse.say += ` 抱歉，${names} 在曲库中暂时找不到可播放的版本，试试对我说"换几首"或换个更常见的版本？`;
      } else if (matchNotes.length > 0) {
        // 至少有一首能播放，但有版本差异 → 轻柔提示
        llmResponse.say = `${llmResponse.say} ${matchNotes.join(" ")}`;
      }

      // 保存播放记录
      for (const song of enrichedPlay) {
        state.savePlay({
          id: song.id,
          name: song.name,
          artist: song.artist,
          reason: song.reason || "",
          url: song.url || undefined,
        });
      }

      // TTS 合成（DJ 开场白）
      try {
        const audioPath = await tts.synthesize(llmResponse.say);
        if (audioPath) {
          sayAudioUrl = `/tts/${require("path").basename(audioPath)}`;
        }
      } catch (e) {
        console.error("[chat] TTS 合成失败:", e.message);
      }

      // ★ 逐首合成 intro TTS（歌曲间 DJ 播报）
      for (const song of enrichedPlay) {
        const introText = song.intro || "";
        const outroText = song.outro || "";
        if (introText) {
          try {
            const introPath = await tts.synthesize(introText);
            if (introPath) {
              song.intro_audio_url = `/tts/${require("path").basename(introPath)}`;
            }
          } catch (e) {
            console.error(`[chat] intro TTS 合成失败 (${song.name}):`, e.message);
          }
        }
        if (outroText) {
          try {
            const outroPath = await tts.synthesize(outroText);
            if (outroPath) {
              song.outro_audio_url = `/tts/${require("path").basename(outroPath)}`;
            }
          } catch (e) {
            console.error(`[chat] outro TTS 合成失败 (${song.name}):`, e.message);
          }
        }
      }

      // ★ Fallback：为缺少 intro_audio_url 的歌曲生成兜底转场词
      for (const song of enrichedPlay) {
        if (!song.intro_audio_url && song.url) {
          const reasonSuffix = song.reason ? `。${song.reason}` : '';
          const albumHint = song.album ? `，收录在《${song.album}》中` : '';
          const fallbackText = song.intro
            || `接下来为你送上${song.artist}的《${song.name}》${albumHint}${reasonSuffix}，让我们一起来听。`;
          try {
            const fbPath = await tts.synthesize(fallbackText);
            if (fbPath) {
              song.intro_audio_url = `/tts/${require("path").basename(fbPath)}`;
              if (!song.intro) song.intro = fallbackText;
              console.log(`[chat] fallback intro 已生成: ${song.name}`);
            }
          } catch (e) {
            console.error(`[chat] fallback intro TTS 失败 (${song.name}):`, e.message);
          }
        }
      }
    }
    // intent = "chat"：不做任何音乐/语音操作，纯文字回复

    // 保存 DJ 回复
    state.saveMessage("assistant", llmResponse.say, {
      intent: llmIntent,
      audio_url: sayAudioUrl,
      songs: enrichedPlay.map((s) => ({
        id: s.id,
        name: s.name,
        artist: s.artist,
      })),
    });

    // 构建响应
    const response = {
      intent: llmIntent,
      say: llmResponse.say,
      say_audio_url: sayAudioUrl,
      play: enrichedPlay,
      reason: llmResponse.reason || "",
      segue: llmResponse.segue || "",
    };

    // 注意：不在此处 broadcast new_message
    // 因为前端 sendMessage() 已经从 HTTP 响应中渲染了气泡，
    // 再 broadcast 会导致重复渲染。
    // WebSocket new_message 仅用于服务端主动推送（如 scheduler 触发）。

    res.json(response);
  } catch (e) {
    console.error("[chat] 处理失败:", e);
    res.status(500).json({
      error: "内部错误",
      intent: "chat",
      say: "抱歉，播放系统出了点问题，请稍后再试。",
      play: [],
      reason: "",
      segue: "",
    });
  }
});

/**
 * 处理简单指令
 */
function handleCommand(intent, res) {
  const commands = {
    play: () =>
      res.json({
        intent: "play",
        say: "好的，继续为你播放。",
        say_audio_url: null,
        play: [],
        reason: "恢复播放",
        segue: "",
      }),
    pause: () =>
      res.json({
        intent: "chat",
        say: "已暂停。随时叫我继续。",
        say_audio_url: null,
        play: [],
        reason: "暂停播放",
        segue: "",
      }),
    skip: () =>
      res.json({
        intent: "play",
        say: "好的，换下一首。",
        say_audio_url: null,
        play: [],
        reason: "跳过",
        segue: "",
      }),
    stop: () =>
      res.json({
        intent: "chat",
        say: "已停止播放，下次见。",
        say_audio_url: null,
        play: [],
        reason: "停止",
        segue: "",
      }),
    volume: () =>
      res.json({
        intent: "chat",
        say: `音量已调整${intent.params?.value ? "到 " + intent.params.value : ""}。`,
        say_audio_url: null,
        play: [],
        reason: "音量调整",
        segue: "",
      }),
    help: () =>
      res.json({
        intent: "chat",
        say: "你好！我是 AIaudio，你的个人 AI 电台 DJ。你可以告诉我你的心情、场景，或者直接说「来点爵士」，我会为你推荐最合适的音乐。你也可以试试这些指令：/play 播放 /pause 暂停 /skip 跳过 /taste 查看品味 /plan 今日规划",
        say_audio_url: null,
        play: [],
        reason: "",
        segue: "",
      }),
    taste: () => {
      const preferences = state.getAllPreferences();
      const recentPlays = state.getRecentPlays(10);
      res.json({
        intent: "chat",
        say: "这是你最近的听歌记录和偏好。",
        say_audio_url: null,
        play: [],
        reason: JSON.stringify({ preferences, recentPlays }, null, 2),
        segue: "",
      });
    },
    plan: () => {
      const today = new Date().toISOString().split("T")[0];
      const plan = state.getDailyPlan(today);
      res.json({
        intent: "chat",
        say: plan
          ? `今天是${today}，来看看今天的播放计划。`
          : `今天是${today}，还没有制定播放计划，对我说「帮我规划今天的音乐」吧。`,
        say_audio_url: null,
        play: [],
        reason: JSON.stringify(plan || {}, null, 2),
        segue: "",
      });
    },
  };

  const handler = commands[intent.command];
  if (handler) {
    handler();
  } else {
    res.json({
      intent: "chat",
      say: "收到，但我不太确定该怎么处理这个指令。",
      say_audio_url: null,
      play: [],
      reason: "未知指令",
      segue: "",
    });
  }
}

// ---- 多智能体路径 ----

/**
 * 使用多智能体架构处理自然语言交互
 * 仅在 USE_AGENTS=true 时调用（与现有 pipeline 并行）
 */
async function handleNaturalWithAgents(req, res, message, env) {
  console.log("[chat:agents] 使用多智能体路径");

  try {
    const { OrchestratorAgent } = require("../agents/orchestrator");
    const orchestrator = new OrchestratorAgent();

    const result = await orchestrator.run({
      message,
      env,
      traceId: req.traceId,
    });

    // TTS 合成（DJ 开场白）
    let sayAudioUrl = null;
    if (result.say && result.intent === "play") {
      try {
        const audioPath = await tts.synthesize(result.say);
        if (audioPath) {
          sayAudioUrl = `/tts/${require("path").basename(audioPath)}`;
        }
      } catch (e) {
        console.error("[chat:agents] TTS 合成失败:", e.message);
      }
    }

    // 保存播放记录
    if (result.play && result.play.length > 0) {
      for (const song of result.play) {
        state.savePlay({
          id: song.id,
          name: song.name,
          artist: song.artist,
          reason: song.reason || "",
          url: song.url || undefined,
        });
      }
    }

    res.json({
      intent: result.intent || "chat",
      say: result.say || "",
      say_audio_url: sayAudioUrl,
      play: result.play || [],
      reason: result.reason || "",
      segue: result.segue || "",
    });
  } catch (e) {
    console.error("[chat:agents] 多智能体处理失败:", e);
    res.status(500).json({
      error: "内部错误",
      intent: "chat",
      say: "抱歉，播放系统出了点问题，请稍后再试。",
      play: [],
      reason: "",
      segue: "",
    });
  }
}

// ★ 导出供 orchestrator.js 等多 Agent 模块复用
module.exports = router;
module.exports.extractMusicPreferences = extractMusicPreferences;
module.exports.validatePlayMatchesRequest = validatePlayMatchesRequest;
module.exports.GENRE_KEYWORDS = GENRE_KEYWORDS;
module.exports.STOP_WORDS = STOP_WORDS;
module.exports.GENERIC_MARKERS = GENERIC_MARKERS;
