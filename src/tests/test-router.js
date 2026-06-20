/**
 * 测试 router.js — 意图分流逻辑
 */

const { describe, it } = require("node:test");
const assert = require("node:assert");
const { analyzeIntent } = require("../server/router");

describe("router.js", () => {
  describe("analyzeIntent()", () => {
    it("应识别 /play 指令", () => {
      const result = analyzeIntent("/play");
      assert.equal(result.type, "command");
      assert.equal(result.command, "play");
    });

    it("应识别 /pause 指令", () => {
      const result = analyzeIntent("/pause");
      assert.equal(result.type, "command");
      assert.equal(result.command, "pause");
    });

    it("应识别 /skip 指令", () => {
      const result = analyzeIntent("/skip");
      assert.equal(result.type, "command");
      assert.equal(result.command, "skip");
    });

    it("应识别 /help 指令", () => {
      const result = analyzeIntent("/help");
      assert.equal(result.type, "command");
      assert.equal(result.command, "help");
    });

    it("应识别 /volume 50 带参数", () => {
      const result = analyzeIntent("/volume 50");
      assert.equal(result.type, "command");
      assert.equal(result.command, "volume");
      assert.equal(result.params.value, "50");
    });

    it("音乐推荐关键词应返回 music 类型", () => {
      const tests = [
        "推荐几首歌",
        "来点爵士",
        "想听周杰伦",
        "今天下雨适合听什么",
        "播放轻松的音乐",
      ];
      for (const msg of tests) {
        const result = analyzeIntent(msg);
        assert.equal(
          result.type,
          "music",
          `"${msg}" 应返回 music 类型，实际: ${result.type}`
        );
      }
    });

    it("普通对话应返回 chat 类型", () => {
      const result = analyzeIntent("你好啊");
      assert.equal(result.type, "chat");
    });

    it("空消息应正确路由", () => {
      const result = analyzeIntent("");
      assert.ok(result.type, "应有路由结果");
    });
  });
});
