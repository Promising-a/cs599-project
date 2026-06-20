/**
 * ROUTER.JS — 意图分流模块
 *
 * 判断用户输入的类型，路由到不同的处理逻辑：
 *   简单指令 → 直接 handler
 *   其他所有消息 → Claude 判断意图（chat 或 play）
 *
 * 注意：不再使用关键词匹配预判"是否需要音乐"——
 *       该判断完全由 Claude 在推理中完成（通过 intent 字段）。
 */

// 简单指令匹配表
const SIMPLE_COMMANDS = {
  "/play": "play",
  "/pause": "pause",
  "/skip": "skip",
  "/next": "skip",
  "/stop": "stop",
  "/volume": "volume",
  "/help": "help",
  "/taste": "taste",
  "/plan": "plan",
};

/**
 * 分析用户意图
 * @param {string} message - 用户原始输入
 * @returns {Object} { type: 'command'|'natural', command?: string, params?: Object }
 */
function analyzeIntent(message) {
  const msg = message.trim();
  const lowerMsg = msg.toLowerCase();

  // 1. 检查简单指令（/开头的命令）
  for (const [cmd, action] of Object.entries(SIMPLE_COMMANDS)) {
    if (lowerMsg.startsWith(cmd)) {
      const params = lowerMsg.slice(cmd.length).trim();
      return {
        type: "command",
        command: action,
        params: params ? { value: params } : {},
      };
    }
  }

  // 2. 所有其他消息 → 交给 Claude 判断意图
  return { type: "natural" };
}

module.exports = { analyzeIntent };
