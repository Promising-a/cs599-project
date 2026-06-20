/**
 * POST /api/feedback — 记录用户对歌曲的评价
 *
 * 当用户对歌曲做出评价（"好听"、"太吵了"等），
 * 系统从对话中提取评价并写入反馈记录，
 * 用于长期更新用户音乐偏好画像。
 */
const express = require("express");
const router = express.Router();
const state = require("../state");

router.post("/", async (req, res) => {
  try {
    const { song_id, song_name, song_artist, rating, comment } = req.body;

    if (!rating || !["like", "neutral", "dislike"].includes(rating)) {
      return res.status(400).json({
        error: "rating is required (like/neutral/dislike)",
      });
    }

    const fb = state.saveFeedback({
      song_id: song_id || null,
      song_name: song_name || "未知歌曲",
      artist: song_artist || null,
      rating,
      comment: comment || "",
    });

    res.json({
      ok: true,
      id: String(fb.id),
    });
  } catch (e) {
    console.error("[feedback] 保存失败:", e);
    res.status(500).json({ error: "failed to save feedback" });
  }
});

module.exports = router;
