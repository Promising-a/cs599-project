/**
 * GET /api/taste — 读取用户听歌偏好
 *
 * 数据来源优先级：
 *   1. wyy_songs.json（真实网易云歌单 → 艺人/流派统计）★ 主数据源
 *   2. user/taste.md（AI 可读品味文档）
 *   3. mood-rules.md（情绪匹配规则）
 *   4. playlists.json（自定义歌单）
 */

const express = require("express");
const router = express.Router();
const fs = require("fs");
const path = require("path");
const state = require("../state");
const { analyze } = require("../analyze-taste");

router.get("/", (req, res) => {
  const USER_DIR = path.join(__dirname, "..", "..", "user");

  // ── 1. 读取 wyy_songs.json 分析数据（主数据源）──
  const tasteData = analyze(USER_DIR);

  let topArtists = [];
  let topGenres = [];
  let genreDistribution = [];

  if (tasteData) {
    // 艺人 Top 15
    topArtists = tasteData.topArtists.map((a) => a.name);

    // 流派 Top 8
    topGenres = tasteData.genreGroups.map((g) => g.name);

    // 流派分布（含百分比）
    genreDistribution = tasteData.genreGroups.map((g) => ({
      genre: g.name,
      count: g.totalSongs,
      percentage: g.percentage,
      top_artists: g.topArtists,
    }));
  }

  // 如果 wyy_songs.json 不可用，回退到 playlists.json 统计
  if (topArtists.length === 0) {
    const playlistPath = path.join(USER_DIR, "playlists.json");
    if (fs.existsSync(playlistPath)) {
      try {
        const data = JSON.parse(fs.readFileSync(playlistPath, "utf-8"));
        const artistCount = {};
        for (const pl of data.playlists || []) {
          for (const song of pl.songs || []) {
            artistCount[song.artist] = (artistCount[song.artist] || 0) + 1;
          }
        }
        topArtists = Object.entries(artistCount)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 15)
          .map(([artist]) => artist);
      } catch {}
    }
  }

  // ── 2. 读取 mood-rules.md ──
  let moodRules = {};
  const moodPath = path.join(USER_DIR, "mood-rules.md");
  if (fs.existsSync(moodPath)) {
    const content = fs.readFileSync(moodPath, "utf-8");
    const lines = content.split("\n");
    for (const line of lines) {
      const match = line.match(/^\|\s*(.+?)\s*\|\s*(.+?)\s*\|/);
      if (match && !match[1].includes("情绪") && !match[1].includes("---")) {
        const mood = match[1].replace(/[😔😊😤🏃📚😴]/g, "").trim();
        const genre = match[2].trim();
        if (mood && genre) {
          moodRules[mood] = genre;
        }
      }
    }
  }

  // ── 3. 读取 taste.md（供前端展示）──
  let tasteMarkdown = "";
  const tastePath = path.join(USER_DIR, "taste.md");
  if (fs.existsSync(tastePath)) {
    tasteMarkdown = fs.readFileSync(tastePath, "utf-8");
  }

  // ── 4. 构建响应 ──
  const response = {
    // 简版（兼容旧前端）
    top_genres: topGenres.length > 0
      ? topGenres
      : ["华语流行", "欧美流行", "华语 R&B"],
    top_artists: topArtists.length > 0
      ? topArtists
      : [],
    mood_rules: moodRules,

    // 增强版（供前端详细展示）
    genre_distribution: genreDistribution,
    taste_markdown: tasteMarkdown,
    data_source: tasteData
      ? `wyy_songs.json · ${tasteData.totalSongs} 首歌 · ${tasteData.totalArtists} 位艺人`
      : "playlists.json（wyy_songs.json 未找到）",

    updated_at: new Date().toISOString(),
  };

  // ── 补充 Spec 要求的字段 ──
  try {
    response.favorite_songs = state.getFavoriteSongs
      ? state.getFavoriteSongs()
      : [];
    response.disliked_genres = state.getDislikedGenres
      ? state.getDislikedGenres()
      : [];
    response.feedback_count = state.getFeedbackCount
      ? state.getFeedbackCount()
      : 0;
  } catch {
    response.favorite_songs = [];
    response.disliked_genres = [];
    response.feedback_count = 0;
  }

  res.json(response);
});

module.exports = router;
