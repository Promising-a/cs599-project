/**
 * GET /api/next — 获取下一首待播放曲目
 */

const express = require("express");
const router = express.Router();
const state = require("../state");

router.get("/", (req, res) => {
  const recentPlays = state.getRecentPlays(5);

  // 从每日计划中查找下一首
  const today = new Date().toISOString().split("T")[0];
  const plan = state.getDailyPlan(today);

  let nextSong = null;
  let plannedAt = null;

  if (plan && plan.plans && plan.plans.length > 0) {
    const now = new Date();
    const currentHour = now.getHours();
    const currentMinute = now.getMinutes();

    // 找下一个未到时间的计划
    for (const p of plan.plans) {
      const [h, m] = (p.time || "00:00").split(":").map(Number);
      if (
        h > currentHour ||
        (h === currentHour && m > currentMinute)
      ) {
        if (p.songs && p.songs.length > 0) {
          nextSong = p.songs[0];
          plannedAt = p.time;
          break;
        }
      }
    }
  }

  res.json({
    song: nextSong || null,
    planned_at: plannedAt
      ? `${today}T${plannedAt}:00+08:00`
      : null,
  });
});

module.exports = router;
