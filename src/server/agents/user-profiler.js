/**
 * agents/user-profiler.js — 用户画像 Agent
 *
 * 职责：分析用户交互，提取偏好信号，更新用户画像。
 * 封装 state.js（持久化）和 analyze-taste.js（品味分析）。
 *
 * 同时作为反馈关键词的「单一来源」：
 * - FEEDBACK_KEYWORDS 常量：统一维护 like/dislike 关键词
 * - UserProfilerAgent.extractKeywords() 静态方法：供 chat.js 等模块复用
 */

const fs = require("fs");
const path = require("path");
const { BaseAgent } = require("./base-agent");
const state = require("../state");
const { analyze } = require("../analyze-taste");

const USER_DIR = path.join(__dirname, "..", "..", "user");
const TASTE_FILE = path.join(USER_DIR, "taste.md");

// ★ 反馈关键词 — 单一定义，被 chat.js 等复用
const FEEDBACK_KEYWORDS = {
  like: [
    "好听", "不错", "喜欢", "爱听", "棒", "赞", "舒服",
    "温柔", "轻快", "燃", "太棒了", "真不错", "真好听", "绝了", "爱了",
  ],
  dislike: [
    "太吵", "难听", "不好听", "无聊", "腻了", "烦",
    "不喜欢", "听腻了", "不怎么样", "太慢了", "太快了",
  ],
};

class UserProfilerAgent extends BaseAgent {
  constructor() {
    super("UserProfiler");
  }

  /**
   * ★ 静态方法：从用户消息中检测评价信号
   * 供 chat.js 等外部模块复用，避免关键词列表分散维护
   * @param {string} userMessage
   * @returns {{ rating: "like"|"dislike" } | null}
   */
  static extractKeywords(userMessage) {
    const msg = userMessage.trim();
    if (FEEDBACK_KEYWORDS.like.some((kw) => msg.includes(kw))) {
      return { rating: "like" };
    }
    if (FEEDBACK_KEYWORDS.dislike.some((kw) => msg.includes(kw))) {
      return { rating: "dislike" };
    }
    return null;
  }

  /**
   * 分析用户交互并更新画像
   * @param {Object} context
   * @param {string} context.userMessage - 用户消息
   * @param {Object} context.llmResponse - LLM 响应
   * @param {string} context.intent - play | chat
   * @returns {Promise<Object>} 分析结果
   */
  async run(context) {
    const { userMessage, llmResponse, intent } = context;
    this.log("info", `分析用户交互 — intent=${intent}`);

    const result = {
      feedbackDetected: false,
      preferencesUpdated: false,
      insights: [],
    };

    try {
      // 1. 检测并记录反馈（使用统一的静态方法）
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
        result.feedbackDetected = true;
        result.insights.push(`反馈: ${feedback.rating} — "${userMessage.slice(0, 50)}"`);
        this.log("info", `用户反馈: ${feedback.rating}`);
      }

      // 2. 尝试分析品味变化
      try {
        const tasteData = analyze(USER_DIR);
        if (tasteData && tasteData.topArtists) {
          result.preferencesUpdated = true;
          result.insights.push(
            `品味概览: ${tasteData.topArtists.slice(0, 3).join("、")}`
          );
        }
      } catch (e) {
        this.log("warn", `品味分析跳过: ${e.message}`);
      }

      // 3. 记录交互时间戳
      state.touchSession();

      return result;
    } catch (err) {
      this.log("error", `画像分析失败: ${err.message}`);
      return result;
    }
  }
}

module.exports = { UserProfilerAgent, FEEDBACK_KEYWORDS };
