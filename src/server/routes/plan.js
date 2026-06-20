/**
 * GET /api/plan/today — 获取今日播放规划
 */

const express = require("express");
const router = express.Router();
const state = require("../state");

router.get("/today", (req, res) => {
  const today = new Date().toISOString().split("T")[0];
  const plan = state.getDailyPlan(today);

  if (plan) {
    return res.json({
      date: today,
      plans: plan.plans || [],
    });
  }

  // 如果没有计划，返回默认空计划
  res.json({
    date: today,
    plans: [],
    message: "今日暂无播放规划，对 AIaudio 说「帮我规划今天的音乐」吧！",
  });
});

module.exports = router;
