/**
 * CONTINUE.JS — 自动续播路由
 *
 * POST /api/continue
 * 当播放器队列即将耗尽时，前端自动请求下一批歌曲。
 * 特点：追加而非替换、保持主题连贯。含 TTS 语音播报。
 */

const express = require("express");
const router = express.Router();
const path = require("path");
const context = require("../context");
const llm = require("../llm");
const ncm = require("../services/ncm");
const state = require("../state");
const tts = require("../tts");

router.post("/", async (req, res) => {
  const { previousTheme, lastSegue } = req.body || {};

  console.log("[continue] 收到续播请求", previousTheme ? `(上一批主题: ${previousTheme})` : "");

  try {
    // 1. 组装续播 Prompt
    const prompt = context.buildPrompt({
      userMessage: "[系统] 自动续播请求 — 队列即将耗尽，请推荐下一批歌曲",
      env: { weather: null, calendar: [], now: new Date() },
      trace: { source: "scheduler", detail: "队列续播" },
      continuationMode: true,
      previousTheme: previousTheme || "",
      lastSegue: lastSegue || "",
    });

    // 2. 调用 LLM
    const llmResponse = await llm.askLLM(prompt);

    // 3. 强制设置为 play 模式
    if (llmResponse.intent !== "play") {
      llmResponse.intent = "play";
    }

    const playSongs = llmResponse.play || [];

    if (playSongs.length === 0) {
      console.log("[continue] LLM 未返回歌曲，返回空列表");
      return res.json({
        play: [],
        theme_tag: "",
        segue: "",
        batch_index: 0,
        say: "",
        say_audio_url: null,
        segue_audio_url: null,
      });
    }

    // 4. 服务端去重：过滤掉 24 小时内已播放的歌曲
    const recentIds = state.getRecentPlayIds(1440);
    const dedupedSongs = playSongs.filter((s) => !s.id || !recentIds.includes(s.id));

    if (dedupedSongs.length === 0) {
      console.log("[continue] 所有推荐歌曲都在 24 小时内播过，使用原始列表");
      // 如果全部重复，仍然使用原始列表（去重是软性的）
    }

    const songsToEnrich = dedupedSongs.length > 0 ? dedupedSongs : playSongs;

    // 5. 补充音频 URL
    let enrichedPlay;
    try {
      enrichedPlay = await ncm.enrichWithUrls(songsToEnrich);
    } catch (e) {
      console.error("[continue] 音频 URL 补充失败:", e.message);
      enrichedPlay = songsToEnrich.map((s) => ({
        ...s,
        url: null,
        lyric: null,
        picUrl: null,
        _matchInfo: { failed: true },
      }));
    }

    // 6. 歌名去重：同一首歌的多个版本（原版/Live/不同专辑）只保留最佳版本
    const seenBaseNames = new Map();
    for (const song of enrichedPlay) {
      const baseName = ncm.normalizeText(song.name);
      const info = song._matchInfo || {};
      let priority = 0;
      if (!song.url) priority = 9;
      else if (info.isCover) priority = 3;
      else if (info.versionDiff) priority = 2;
      else if (!info.isExact) priority = 1;
      const score = info.score ?? 0;

      const existing = seenBaseNames.get(baseName);
      if (!existing || priority < existing.priority || (priority === existing.priority && score > existing.score)) {
        seenBaseNames.set(baseName, { song, priority, score });
      }
    }
    if (seenBaseNames.size < enrichedPlay.length) {
      console.log(`[continue] 歌名去重: ${enrichedPlay.length} → ${seenBaseNames.size}`);
    }
    enrichedPlay = Array.from(seenBaseNames.values()).map((v) => v.song);

    // 7. 保存播放记录（source="continuation"）
    for (const song of enrichedPlay) {
      if (song.url) {
        try {
          state.savePlay({
            id: song.id || null,
            name: song.name,
            artist: song.artist,
            reason: song.reason || "",
            source: "continuation",
          });
        } catch (e) {
          console.error("[continue] 保存播放记录失败:", e.message);
        }
      }
    }

    // 7. TTS 合成（DJ 开场白 + 歌曲间转场词）
    let sayAudioUrl = null;
    try {
      if (llmResponse.say && llmResponse.say.trim()) {
        const audioPath = await tts.synthesize(llmResponse.say);
        if (audioPath) {
          sayAudioUrl = `/tts/${path.basename(audioPath)}`;
        }
      }
    } catch (e) {
      console.error("[continue] say TTS 合成失败:", e.message);
    }

    // 逐首合成 intro/outro TTS（歌曲间 DJ 播报）
    for (const song of enrichedPlay) {
      const introText = song.intro || "";
      const outroText = song.outro || "";
      if (introText) {
        try {
          const introPath = await tts.synthesize(introText);
          if (introPath) {
            song.intro_audio_url = `/tts/${path.basename(introPath)}`;
          }
        } catch (e) {
          console.error(`[continue] intro TTS 合成失败 (${song.name}):`, e.message);
        }
      }
      if (outroText) {
        try {
          const outroPath = await tts.synthesize(outroText);
          if (outroPath) {
            song.outro_audio_url = `/tts/${path.basename(outroPath)}`;
          }
        } catch (e) {
          console.error(`[continue] outro TTS 合成失败 (${song.name}):`, e.message);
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
            song.intro_audio_url = `/tts/${path.basename(fbPath)}`;
            if (!song.intro) song.intro = fallbackText;
            console.log(`[continue] fallback intro 已生成: ${song.name}`);
          }
        } catch (e) {
          console.error(`[continue] fallback intro TTS 失败 (${song.name}):`, e.message);
        }
      }
    }

    // 合成 segue TTS（批次收尾语）
    let segueAudioUrl = null;
    try {
      if (llmResponse.segue && llmResponse.segue.trim()) {
        const seguePath = await tts.synthesize(llmResponse.segue);
        if (seguePath) {
          segueAudioUrl = `/tts/${path.basename(seguePath)}`;
        }
      }
    } catch (e) {
      console.error("[continue] segue TTS 合成失败:", e.message);
    }

    // 8. 返回结果（含 TTS 音频）
    const result = {
      play: enrichedPlay.filter((s) => s.url), // 只返回有 URL 的
      theme_tag: llmResponse.theme_tag || llmResponse.reason || "",
      segue: llmResponse.segue || "",
      batch_index: (llmResponse.batch_index || 0) + 1,
      say: llmResponse.say || "",
      say_audio_url: sayAudioUrl,
      segue_audio_url: segueAudioUrl,
    };

    console.log(`[continue] 续播返回 ${result.play.length} 首歌曲`);
    res.json(result);
  } catch (e) {
    console.error("[continue] 续播失败:", e.message);
    res.status(500).json({
      error: "续播请求失败",
      play: [],
      theme_tag: "",
      segue: "",
      batch_index: 0,
      say: "",
      say_audio_url: null,
      segue_audio_url: null,
    });
  }
});

module.exports = router;
