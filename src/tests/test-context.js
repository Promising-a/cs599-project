/**
 * 测试 context.js — Prompt 组装逻辑
 */

const { describe, it } = require("node:test");
const assert = require("node:assert");
const { buildPrompt, loadPersona, loadUserTaste } = require("../server/context");

describe("context.js", () => {
  describe("loadPersona()", () => {
    it("应该返回非空的人设文本", () => {
      const persona = loadPersona();
      assert.ok(persona.length > 0, "人设文本不应为空");
      assert.ok(
        persona.includes("AIaudio") || persona.includes("DJ"),
        "人设应包含 DJ 身份"
      );
    });
  });

  describe("loadUserTaste()", () => {
    it("应该返回非空用户品味文本", () => {
      const taste = loadUserTaste();
      assert.ok(taste.length > 0, "用户品味不应为空");
    });
  });

  describe("buildPrompt()", () => {
    it("基础调用应返回非空 Prompt", () => {
      const prompt = buildPrompt({
        userMessage: "推荐几首爵士",
      });
      assert.ok(prompt.length > 0, "Prompt 不应为空");
      assert.ok(
        prompt.includes("推荐几首爵士"),
        "Prompt 应包含用户输入"
      );
    });

    it("应包含 DJ 人设", () => {
      const prompt = buildPrompt({ userMessage: "hello" });
      assert.ok(
        prompt.includes("AIaudio") || prompt.includes("DJ"),
        "Prompt 应包含 DJ 人设"
      );
    });

    it("应包含用户品味数据", () => {
      const prompt = buildPrompt({ userMessage: "音乐" });
      // user/ 目录下应该至少有 taste.md
      assert.ok(prompt.length > 100, "Prompt 应足够长（包含品味数据）");
    });

    it("应包含天气信息（当提供时）", () => {
      const prompt = buildPrompt({
        userMessage: "推荐",
        env: { weather: { description: "小雨", temp: 15 } },
      });
      assert.ok(prompt.includes("小雨"), "Prompt 应包含天气描述");
      assert.ok(prompt.includes("15"), "Prompt 应包含温度");
    });

    it("应包含当前时间", () => {
      const prompt = buildPrompt({ userMessage: "推荐" });
      // 应该有时间相关信息
      assert.ok(
        prompt.includes("当前时间"),
        "Prompt 应包含时间部分"
      );
    });

    it("应包含日程信息（当提供时）", () => {
      const prompt = buildPrompt({
        userMessage: "推荐",
        env: {
          calendar: [
            { title: "健身", start_time: "18:00" },
          ],
        },
      });
      assert.ok(prompt.includes("健身"), "Prompt 应包含日程");
    });

    it("应包含播放历史", () => {
      const prompt = buildPrompt({ userMessage: "推荐" });
      assert.ok(
        prompt.includes("播放历史") || prompt.includes("最近播放"),
        "Prompt 应有播放历史区域"
      );
    });

    it("长上下文不应无限增长", () => {
      const prompt = buildPrompt({
        userMessage: "推荐",
        toolResults: "x".repeat(15000),
      });
      // MAX_PROMPT_LENGTH = 8000
      assert.ok(
        prompt.length <= 8500,
        `Prompt 长度 ${prompt.length} 应不超过限制`
      );
    });

    it("应包含 scheduler trace（当提供时）", () => {
      const prompt = buildPrompt({
        userMessage: "",
        trace: { source: "scheduler", detail: "晨间音乐规划" },
      });
      assert.ok(
        prompt.includes("晨间音乐规划"),
        "Prompt 应包含调度轨迹"
      );
    });
  });
});
