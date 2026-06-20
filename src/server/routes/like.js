/**
 * LIKE.JS — 喜欢/取消喜欢路由
 *
 * POST /api/like   { song_id, song_name, song_artist }  →  切换喜欢状态
 * GET  /api/like                                         →  返回喜欢列表
 *
 * 数据存储在 user/like.json
 */

const express = require("express");
const fs = require("fs");
const path = require("path");
const router = express.Router();

const LIKE_FILE = path.join(__dirname, "..", "..", "user", "like.json");

function ensureFile() {
  const dir = path.dirname(LIKE_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(LIKE_FILE)) {
    fs.writeFileSync(LIKE_FILE, "[]", "utf-8");
  }
}

function readLikes() {
  ensureFile();
  try {
    return JSON.parse(fs.readFileSync(LIKE_FILE, "utf-8"));
  } catch (e) {
    console.error("[like] 读取 like.json 失败:", e.message);
    return [];
  }
}

function writeLikes(likes) {
  ensureFile();
  fs.writeFileSync(LIKE_FILE, JSON.stringify(likes, null, 2), "utf-8");
}

// GET /api/like — 获取所有喜欢的歌曲
router.get("/", (req, res) => {
  try {
    const likes = readLikes();
    res.json({ likes, total: likes.length });
  } catch (e) {
    console.error("[like] GET 失败:", e.message);
    res.status(500).json({ error: "读取喜欢列表失败" });
  }
});

// POST /api/like — 切换喜欢状态
router.post("/", (req, res) => {
  try {
    const { song_id, song_name, song_artist } = req.body || {};
    if (!song_name) {
      return res.status(400).json({ error: "song_name is required" });
    }

    const likes = readLikes();

    // 用 song_id 或 name+artist 判断是否已存在
    const matchIdx = likes.findIndex((s) => {
      if (song_id && s.id === song_id) return true;
      return s.name === song_name && s.artist === song_artist;
    });

    if (matchIdx >= 0) {
      // 已喜欢 → 取消喜欢
      likes.splice(matchIdx, 1);
      writeLikes(likes);
      console.log(`[like] ❤️→♡ 取消喜欢: ${song_name} - ${song_artist}`);
      return res.json({ liked: false, total: likes.length });
    }

    // 未喜欢 → 添加喜欢
    likes.push({
      name: song_name,
      artist: song_artist || "",
      id: song_id || null,
      liked_at: new Date().toISOString(),
    });
    writeLikes(likes);
    console.log(`[like] ♡→❤️ 喜欢: ${song_name} - ${song_artist}`);
    res.json({ liked: true, total: likes.length });
  } catch (e) {
    console.error("[like] POST 失败:", e.message);
    res.status(500).json({ error: "保存喜欢状态失败" });
  }
});

module.exports = router;
