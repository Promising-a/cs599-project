/**
 * mcp/tool-registry.js — 轻量 MCP 工具注册表
 *
 * 不依赖外部 MCP SDK，基于 Node.js 内置模块实现。
 * 支持：工具注册、发现、调用、OpenAI Function Calling 格式导出。
 */

const { logger } = require("../logger");

class ToolRegistry {
  constructor() {
    /** @type {Map<string, { name: string, description: string, inputSchema: Object, handler: Function }>} */
    this.tools = new Map();
  }

  /**
   * 注册一个工具
   * @param {Object} toolDef
   * @param {string} toolDef.name - 工具名称
   * @param {string} toolDef.description - 工具描述
   * @param {Object} toolDef.inputSchema - JSON Schema 格式的输入参数定义
   * @param {Function} toolDef.handler - async (args) => result
   */
  registerTool({ name, description, inputSchema, handler }) {
    if (!name || !handler) {
      throw new Error("工具注册缺少 name 或 handler");
    }
    this.tools.set(name, {
      name,
      description: description || "",
      inputSchema: inputSchema || { type: "object", properties: {} },
      handler,
    });
    logger.info(`MCP 工具已注册: ${name}`, { module: "mcp" });
  }

  /**
   * 列出所有已注册的工具
   * @returns {Array<{name, description, inputSchema}>}
   */
  listTools() {
    return Array.from(this.tools.values()).map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema,
    }));
  }

  /**
   * 调用指定工具
   * @param {string} name - 工具名称
   * @param {Object} args - 输入参数
   * @returns {Promise<Object>} { content: [{ type: "text", text: "..." }] }
   */
  async callTool(name, args = {}) {
    const tool = this.tools.get(name);
    if (!tool) {
      return {
        content: [{ type: "text", text: `Error: 未知工具 "${name}"` }],
        isError: true,
      };
    }

    try {
      const result = await tool.handler(args);
      return {
        content: [
          {
            type: "text",
            text: typeof result === "string" ? result : JSON.stringify(result, null, 2),
          },
        ],
      };
    } catch (err) {
      logger.error(`MCP 工具调用失败: ${name}`, {
        module: "mcp",
        error: err.message,
      });
      return {
        content: [{ type: "text", text: `Error: ${err.message}` }],
        isError: true,
      };
    }
  }

  /**
   * 导出为 OpenAI Function Calling 格式
   * 用于传递给 LLM 的 tools 参数
   */
  getOpenAIToolDefs() {
    return Array.from(this.tools.values()).map((t) => ({
      type: "function",
      function: {
        name: t.name,
        description: t.description,
        parameters: t.inputSchema,
      },
    }));
  }

  /**
   * 获取工具数量
   */
  get count() {
    return this.tools.size;
  }
}

// 全局单例
const registry = new ToolRegistry();

module.exports = { ToolRegistry, registry };
