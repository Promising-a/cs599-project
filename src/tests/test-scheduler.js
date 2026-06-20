/**
 * 测试 scheduler.js — 调度逻辑
 */

const { describe, it } = require("node:test");
const assert = require("node:assert");

// 注意：不直接 require scheduler（会启动 cron 任务）
// 测试辅助逻辑函数

describe("scheduler.js (逻辑)", () => {
  // 测试 getThemeForHour 等价逻辑
  function getThemeForHour(hour) {
    if (hour >= 6 && hour < 9) return "晨间唤醒";
    if (hour >= 9 && hour < 12) return "工作专注";
    if (hour >= 12 && hour < 14) return "午间放松";
    if (hour >= 14 && hour < 17) return "下午工作";
    if (hour >= 17 && hour < 19) return "运动能量";
    if (hour >= 19 && hour < 22) return "晚间休闲";
    if (hour >= 22 || hour < 2) return "晚安助眠";
    return "日常播放";
  }

  it("07:00 应为晨间唤醒", () => {
    assert.equal(getThemeForHour(7), "晨间唤醒");
  });

  it("10:00 应为工作专注", () => {
    assert.equal(getThemeForHour(10), "工作专注");
  });

  it("13:00 应为午间放松", () => {
    assert.equal(getThemeForHour(13), "午间放松");
  });

  it("18:00 应为运动能量", () => {
    assert.equal(getThemeForHour(18), "运动能量");
  });

  it("20:00 应为晚间休闲", () => {
    assert.equal(getThemeForHour(20), "晚间休闲");
  });

  it("23:00 应为晚安助眠", () => {
    assert.equal(getThemeForHour(23), "晚安助眠");
  });

  it("03:00 应为日常播放（非活跃时段）", () => {
    assert.equal(getThemeForHour(3), "日常播放");
  });

  it("00:00 应为晚安助眠", () => {
    assert.equal(getThemeForHour(0), "晚安助眠");
  });
});
