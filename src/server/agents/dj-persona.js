/**
 * agents/dj-persona.js — DJ 人设 Agent
 *
 * 职责：生成 DJ 播报文本、推荐理由、歌曲 intro/outro。
 * 封装 llm.js（DeepSeek 调用）和 context.js（Prompt 组装）。
 */

const { BaseAgent } = require("./base-agent");
const { askLLM } = require("../llm");
const { buildPrompt } = require("../context");

class DJPersonaAgent extends BaseAgent {
  constructor() {
    super("DJPersona");
  }

  /**
   * 生成 DJ 播报
   * @param {Object} context
   * @param {string} context.userMessage - 用户原始消息
   * @param {Object} context.env - 环境信息 { weather, calendar, now }
   * @param {string} context.mode - "chat" | "play"
   * @param {Array}  context.playCandidates - 候选歌曲列表（mode="play" 时）
   * @returns {Promise<Object>} LLM 结构化响应
   */
  async run(context) {
    const { userMessage, env, mode, playCandidates } = context;
    this.log("info", `生成 DJ 播报 — mode=${mode}`);

    const startTime = Date.now();

    try {
      // 组装 Prompt
      const prompt = buildPrompt({
        userMessage,
        env,
        trace: { source: mode === "play" ? "curated" : "chat" },
      });

      // 调用 LLM
      const llmResponse = await askLLM(prompt);

      const latency = Date.now() - startTime;
      this.log("info", `DJ 播报生成完成`, { latency, intent: llmResponse.intent });

      return llmResponse;
    } catch (err) {
      this.log("error", `DJ 播报生成失败: ${err.message}`);
      return {
        intent: "chat",
        say: "抱歉，我现在有点卡壳了，稍等一下。",
        play: [],
        reason: `DJPersona 生成失败: ${err.message}`,
        segue: "",
      };
    }
  }

  /**
   * 纯闲聊回复（不推歌）
   */
  async chatReply(userMessage, env) {
    return this.run({ userMessage, env, mode: "chat", playCandidates: [] });
  }

  /**
   * 生成带歌曲推荐的播报
   */
  async generateShow(userMessage, env, playCandidates) {
    return this.run({ userMessage, env, mode: "play", playCandidates });
  }
}

module.exports = { DJPersonaAgent };
