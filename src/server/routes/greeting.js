/**
 * GET /api/greeting — 页面加载时获取 DJ 开场白
 *
 * DJ 根据当前时间、天气、用户偏好生成个性化的自我介绍 + 推荐 1 首开场曲。
 */
const express = require("express");
const router = express.Router();

const { buildPrompt } = require("../context");
const { askLLM } = require("../llm");
const weather = require("../services/weather");
const feishu = require("../services/feishu");
const ncm = require("../services/ncm");
const state = require("../state");
const tts = require("../tts");

router.get("/", async (req, res) => {
  try {
    // 记录用户交互时间（用于 scheduler 空闲检测）
    state.touchSession();

    // 获取城市（从 query 或默认）
    const city = req.query.city || process.env.DEFAULT_CITY || "北京";

    // 获取实时环境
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

    // 构建开场 Prompt（强调自我介绍 + 推荐开场曲 + 歌曲背景）
    const greetingPrompt = buildPrompt({
      userMessage:
        "★ 这是页面首次加载的开场白场景。请做自我介绍，并根据当前时间、天气推荐 1 首开场曲，附带歌曲背景简介。intent 必须是 play。",
      env,
      trace: { source: "user", detail: "页面加载 — DJ 开场白" },
    });

    // 调用 DeepSeek
    const llmResponse = await askLLM(greetingPrompt);

    // 确保 intent 为 play（即使 DeepSeek 误判也强制纠正）
    if (llmResponse.intent !== "play") {
      console.warn("[greeting] DeepSeek 返回 intent=" + llmResponse.intent + "，强制纠正为 play");
      llmResponse.intent = "play";
      if (!llmResponse.play || llmResponse.play.length === 0) {
        llmResponse.play = [
          {
            name: "Sunny",
            artist: "Bobby Hebb",
            reason: "温暖的开场曲，开启美好一天",
          },
        ];
      }
    }

    // 保存开场白到对话历史
    state.saveMessage("assistant", llmResponse.say, {
      intent: "play",
      songs: llmResponse.play.map((s) => ({
        id: s.id,
        name: s.name,
        artist: s.artist,
      })),
    });

    // 为歌曲补充音频 URL（不过滤无 URL 的歌曲，全部返回给前端展示）
    let enrichedPlay = [];
    try {
      enrichedPlay = await ncm.enrichWithUrls(llmResponse.play.slice(0, 1));
      // ★ 不再过滤 —— 前端 playSong() 会自动跳过 url 为 null 的歌曲
    } catch (e) {
      console.error("[greeting] 音频 URL 补充失败:", e.message);
      enrichedPlay = llmResponse.play.slice(0, 1).map((s) => ({ ...s, url: null, lyric: null, picUrl: null }));
    }

    // 兜底：补拉缺失歌词
    for (const song of enrichedPlay) {
      if (!song.lyric && song.id) {
        try {
          const lrc = await ncm.lyric(song.id);
          song.lyric = lrc || "";
        } catch (e) {
          console.error(`[greeting] 补拉歌词失败 — ${song.name}:`, e.message);
        }
      }
    }

    // 保存播放记录
    for (const song of enrichedPlay) {
      state.savePlay({ ...song, source: "greeting" });
    }

    // TTS 合成开场白语音
    let sayAudioUrl = null;
    try {
      const audioPath = await tts.synthesize(llmResponse.say);
      if (audioPath) {
        sayAudioUrl = `/tts/${require("path").basename(audioPath)}`;
      }
    } catch (e) {
      console.error("[greeting] TTS 合成失败:", e.message);
    }

    // ★ 逐首合成 intro TTS（歌曲间 DJ 播报）
    for (const song of enrichedPlay) {
      const introText = song.intro || "";
      if (introText) {
        try {
          const introPath = await tts.synthesize(introText);
          if (introPath) {
            song.intro_audio_url = `/tts/${require("path").basename(introPath)}`;
          }
        } catch (e) {
          console.error(`[greeting] intro TTS 合成失败 (${song.name}):`, e.message);
        }
      }
    }

    // 返回响应
    res.json({
      intent: "play",
      say: llmResponse.say,
      say_audio_url: sayAudioUrl,
      play: enrichedPlay,
      reason: llmResponse.reason || "开场曲推荐",
      segue: llmResponse.segue || "",
    });
  } catch (e) {
    console.error("[greeting] 处理失败:", e);
    res.status(500).json({
      error: "greeting generation failed",
      say: "你好！我是 AIaudio，你的个人 AI 电台 DJ。告诉我你的心情，我来为你推荐合适的音乐。",
      say_audio_url: null,
      play: [],
      reason: "",
      segue: "",
    });
  }
});

module.exports = router;
