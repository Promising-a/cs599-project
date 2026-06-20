/**
 * agents/base-agent.js — Agent 基类
 *
 * 所有 Agent 继承自此基类，提供统一的日志、指标接口。
 */

const { logger } = require("../logger");
const { metrics } = require("../metrics");

class BaseAgent {
  /**
   * @param {string} name - Agent 名称（用于日志标识）
   */
  constructor(name) {
    this.name = name;
    this.logger = logger;
    this.metrics = metrics;
  }

  /**
   * 记录 Agent 活动日志
   */
  log(level, message, meta = {}) {
    this.logger[level](`[${this.name}] ${message}`, {
      module: `agent:${this.name}`,
      ...meta,
    });
  }

  /**
   * 子类必须实现此方法
   * @param {Object} context - Agent 输入上下文
   * @returns {Promise<Object>} Agent 输出
   */
  async run(context) {
    throw new Error(`Agent "${this.name}" 未实现 run() 方法`);
  }
}

module.exports = { BaseAgent };
