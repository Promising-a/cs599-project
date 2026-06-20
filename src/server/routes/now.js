/**
 * GET /api/now — 获取当前播放内容
 */

const express = require("express");
const router = express.Router();
const state = require("../state");

// 内存中的当前播放状态（简化实现，生产环境可用 Redis）
let currentState = {
  current: null,
  progress: 0,
  say: "",
  next_up: null,
};

router.get("/", (req, res) => {
  const recentPlays = state.getRecentPlays(1);
  if (recentPlays.length > 0 && !currentState.current) {
    const last = recentPlays[recentPlays.length - 1];
    currentState.current = {
      id: last.song_id,
      name: last.song_name,
      artist: last.artist,
    };
    currentState.say = last.reason || "";
  }

  res.json(currentState);
});

// 导出供其他模块更新当前状态
function updateNow(data) {
  currentState = { ...currentState, ...data };
}

module.exports = router;
module.exports.updateNow = updateNow;
