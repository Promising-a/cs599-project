/**
 * GET /api/lyric/:id — 获取歌曲歌词
 */
const express = require("express");
const router = express.Router();
const ncm = require("../services/ncm");

router.get("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || isNaN(Number(id))) {
      return res.status(400).json({ error: "invalid id", lyric: "" });
    }

    const lrc = await ncm.lyric(id);
    res.json({ id: Number(id), lyric: lrc || "" });
  } catch (e) {
    console.error("[lyric] 获取歌词失败:", e.message);
    res.status(500).json({ error: e.message, lyric: "" });
  }
});

module.exports = router;
