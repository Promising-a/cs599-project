/**
 * FAVORITE.JS — 收藏路由
 *
 * POST /api/favorite  { song_name, song_artist, song_id }  →  收藏到 wyy_songs.json
 *
 * 数据追加到 user/wyy_songs.json（网易云真实歌单数据）
 */

const express = require("express");
const fs = require("fs");
const path = require("path");
const router = express.Router();

const WYY_FILE = path.join(__dirname, "..", "..", "user", "wyy_songs.json");

function readSongs() {
  if (!fs.existsSync(WYY_FILE)) return [];
  try {
    return JSON.parse(fs.readFileSync(WYY_FILE, "utf-8"));
  } catch (e) {
    console.error("[favorite] 读取 wyy_songs.json 失败:", e.message);
    return [];
  }
}

function writeSongs(songs) {
  const dir = path.dirname(WYY_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(WYY_FILE, JSON.stringify(songs, null, 2), "utf-8");
}

// POST /api/favorite — 收藏歌曲到 wyy_songs.json
router.post("/", (req, res) => {
  try {
    const { song_name, song_artist, song_id } = req.body || {};
    if (!song_name) {
      return res.status(400).json({ error: "song_name is required" });
    }

    const songs = readSongs();

    // 检查是否已存在（按歌名+艺人去重）
    const exists = songs.some(
      (s) => s.name === song_name && (s.artist || "") === (song_artist || "")
    );
    if (exists) {
      console.log(`[favorite] ★ 已存在，跳过: ${song_name} - ${song_artist}`);
      return res.json({ saved: false, already_exists: true, total: songs.length });
    }

    // 追加到列表
    songs.push({
      name: song_name,
      artist: song_artist || "",
      id: song_id || null,
      collected_at: new Date().toISOString(),
    });
    writeSongs(songs);
    console.log(`[favorite] ☆→★ 已收藏: ${song_name} - ${song_artist} (总计 ${songs.length} 首)`);
    res.json({ saved: true, already_exists: false, total: songs.length });
  } catch (e) {
    console.error("[favorite] POST 失败:", e.message);
    res.status(500).json({ error: "收藏失败" });
  }
});

module.exports = router;
