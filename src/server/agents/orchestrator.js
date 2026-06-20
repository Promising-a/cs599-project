/**
 * agents/orchestrator.js — 编排 Agent
 *
 * 职责：接收用户消息 → 意图分类 → 分派子 Agent → 聚合结果。
 *
 * ★ v1.3 升级：策展先行流程
 *   1. 先用 extractMusicPreferences() 提取用户明确偏好
 *   2. 有明确偏好（歌手/风格/歌名）→ MusicCurator 直接搜索 → DJPersona 围绕结果播报
 *   3. 无明确偏好（泛化请求/闲聊）→ DJPersona 让 LLM 自行判断 chat/play
 *   4. UserProfilerAgent 异步更新画像（统一使用 extractKeywords 静态方法）
 */

const { BaseAgent } = require("./base-agent");
const { DJPersonaAgent } = require("./dj-persona");
const { MusicCuratorAgent } = require("./music-curator");
const { UserProfilerAgent } = require("./user-profiler");
const state = require("../state");

// 复用 chat.js 中的关键工具函数（避免重复实现）
let _extractMusicPreferences = null;
function getExtractMusicPreferences() {
  if (!_extractMusicPreferences) {
    _extractMusicPreferences = require("../routes/chat").extractMusicPreferences;
  }
  return _extractMusicPreferences;
}

class OrchestratorAgent extends BaseAgent {
  constructor() {
    super("Orchestrator");
    this.djPersona = new DJPersonaAgent();
    this.musicCurator = new MusicCuratorAgent();
    this.userProfiler = new UserProfilerAgent();
  }

  /**
   * 处理用户消息，返回 AI 响应
   * @param {Object} input
   * @param {string} input.message - 用户消息
   * @param {Object} input.env - 环境上下文 { weather, calendar, now }
   * @param {string} input.traceId - 请求追踪 ID
   * @returns {Promise<Object>} { intent, say, say_audio_url, play[], reason, segue }
   */
  async run(input) {
    const { message, env, traceId } = input;
    this.log("info", `处理用户消息`, { traceId });

    const startTime = Date.now();

    try {
      // Step 1: 使用现有意图分析（router.js 的 analyzeIntent）
      const { analyzeIntent } = require("../router");
      const intentResult = analyzeIntent(message);

      // Step 2: 根据意图类型分派
      let result;
      if (intentResult.type === "command") {
        result = this._buildCommandResponse(intentResult);
      } else {
        // 自然语言 → 策展先行流程
        result = await this._handleNaturalLanguage(message, env, traceId);
      }

      // Step 3: 异步更新用户画像
      this.userProfiler.run({
        userMessage: message,
        llmResponse: result,
        intent: result.intent,
      }).catch((err) => this.log("warn", `画像更新失败: ${err.message}`));

      // Step 4: 保存交互记录
      state.saveMessage("user", message);
      state.saveMessage("assistant", result.say, {
        intent: result.intent,
        audio_url: result.say_audio_url,
        songs: (result.play || []).map((s) => ({
          id: s.id,
          name: s.name,
          artist: s.artist,
        })),
      });

      const latency = Date.now() - startTime;
      this.log("info", `编排完成 — intent=${result.intent}`, { latency, traceId });

      return result;
    } catch (err) {
      this.log("error", `编排失败: ${err.message}`, { traceId });
      return this._fallbackResponse(err.message);
    }
  }

  /**
   * ★ 自然语言处理 — 策展先行流程
   *
   * 与常规路径的差异：
   *   常规路径: LLM 产出 play[] → ncm.enrichWithUrls() 补充 URL（LLM 驱动搜索）
   *   Agent 路径: 先提取用户偏好 → MusicCurator 直接搜索 → DJPersona 围绕结果播报
   *   好处: 搜索更精准（不受 LLM 幻觉影响）、Agent 独立可追踪、偏好提取复用
   */
  async _handleNaturalLanguage(message, env, traceId) {
    // Step 1: 提取用户明确偏好（复用 chat.js 的丰富逻辑）
    const extractMusicPreferences = getExtractMusicPreferences();
    const preferences = extractMusicPreferences
      ? extractMusicPreferences(message)
      : {};

    const hasExplicitRequest = !!(
      preferences.artist ||
      preferences.genre ||
      preferences.rawKeyword
    );
    const isGeneric = preferences.isGeneric === true;

    this.log("info", `偏好分析: explicit=${hasExplicitRequest} generic=${isGeneric}`, {
      preferences: JSON.stringify(preferences).slice(0, 100),
    });

    // Step 2: 策展先行 或 LLM 主导
    let play = [];
    let llmResponse;

    if (hasExplicitRequest && !isGeneric) {
      // ── ★ 策展先行：用户有明确偏好 → MusicCurator 直接搜索 ──
      this.log("info", `策展先行: ${preferences.rawKeyword || preferences.artist || preferences.genre}`);

      const curatorResult = await this.musicCurator.run({
        preferences: {
          artist: preferences.artist,
          genre: preferences.genre,
          keyword: preferences.rawKeyword,
        },
        limit: preferences.genre || preferences.artist ? 5 : 1,
      });

      if (curatorResult.candidates.length > 0) {
        play = curatorResult.candidates;
        // 让 DJPersona 围绕已搜索到的真实歌曲生成播报
        llmResponse = await this.djPersona.generateShow(message, env, play);
      } else {
        // 搜索无结果：仍走 LLM 让 DJ 给出替代推荐
        llmResponse = await this.djPersona.run({
          userMessage: message,
          env,
          mode: "play",
        });
      }
    } else {
      // ── LLM 主导：无明确偏好或泛化请求 → DJPersona 自行判断 chat/play ──
      this.log("info", `LLM 主导: 无明确偏好`);
      llmResponse = await this.djPersona.run({
        userMessage: message,
        env,
        mode: "play", // 让 LLM 自己决定 intent=chat 还是 play
      });

      // LLM 决定要播放时，用 MusicCurator 补充真实音频 URL
      if (llmResponse.intent === "play" && llmResponse.play && llmResponse.play.length > 0) {
        // 从 LLM 响应中提取搜索偏好
        const llmPrefs = this._extractPreferencesFromLLM(llmResponse);
        if (llmPrefs.artist || llmPrefs.keyword) {
          const curatorResult = await this.musicCurator.run({
            preferences: llmPrefs,
            limit: Math.max(llmResponse.play.length, 5),
          });
          if (curatorResult.candidates.length > 0) {
            play = curatorResult.candidates;
          }
        }
      }
    }

    return {
      intent: llmResponse?.intent || "chat",
      say: llmResponse?.say || "",
      say_audio_url: null,
      play,
      reason: llmResponse?.reason || "",
      segue: llmResponse?.segue || "",
    };
  }

  /**
   * 从 LLM 响应中提取搜索偏好（兜底：LLM 说了要推歌但没给明确搜索词时）
   */
  _extractPreferencesFromLLM(llmResponse) {
    const playList = llmResponse.play || [];
    if (playList.length > 0 && playList[0].artist) {
      return { artist: playList[0].artist };
    }
    return {};
  }

  /**
   * 构建指令响应
   */
  _buildCommandResponse(intentResult) {
    const commands = {
      play: { intent: "play", say: "好的，继续为你播放。" },
      pause: { intent: "chat", say: "已暂停。随时叫我继续。" },
      skip: { intent: "play", say: "好的，换下一首。" },
      stop: { intent: "chat", say: "已停止播放，下次见。" },
      help: {
        intent: "chat",
        say: "你好！我是 AIaudio，你的个人 AI 电台 DJ。你可以告诉我你的心情、场景，或者直接说「来点爵士」，我会为你推荐最合适的音乐。",
      },
    };
    const cmd = commands[intentResult.command] || { intent: "chat", say: "收到！" };
    return { ...cmd, say_audio_url: null, play: [], reason: "", segue: "" };
  }

  /**
   * 兜底响应
   */
  _fallbackResponse(reason = "") {
    return {
      intent: "chat",
      say: "抱歉，播放系统出了点问题，请稍后再试。",
      say_audio_url: null,
      play: [],
      reason: `系统回退: ${reason}`,
      segue: "",
    };
  }
}

module.exports = { OrchestratorAgent };
