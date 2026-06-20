/**
 * analyze-taste.js — 音乐品味分析模块（共享）
 *
 * 被 server/routes/taste.js（API）和 scripts/update-taste.js（脚本）共同引用。
 * 核心功能：读取 wyy_songs.json，统计艺人/流派，生成品味摘要。
 */

const fs = require("fs");
const path = require("path");

// ---- 艺人 → 流派映射表 ----

const ARTIST_GENRE_MAP = {
  // === 华语流行 ===
  "薛之谦": "华语流行（情歌/芭乐）",
  "G.E.M.邓紫棋": "华语流行",
  "陈奕迅": "华语流行",
  "孙燕姿": "华语流行",
  "林俊杰": "华语流行",
  "李荣浩": "华语流行",
  "张杰": "华语流行",
  "徐佳莹": "华语流行",
  "汪苏泷": "华语流行",
  "华晨宇": "华语流行",
  "萧敬腾": "华语流行（摇滚倾向）",
  "蔡依林": "华语流行",
  "莫文蔚": "华语流行",
  "梁静茹": "华语流行",
  "林忆莲": "华语流行",
  "杨丞琳": "华语流行",
  "盛哲": "华语流行",
  "张惠妹": "华语流行",
  "王心凌": "华语流行",
  "卢广仲": "华语流行",
  "许嵩": "华语流行",
  "黄丽玲": "华语流行",
  "许光汉": "华语流行",
  "金玟岐": "华语流行",
  "丁世光": "华语流行",
  "李圣杰": "华语流行",
  "芮恩": "华语流行",
  "陈伟霆": "华语流行",
  "周子洋": "华语流行",

  // === 华语 R&B ===
  "陶喆": "华语 R&B",
  "方大同": "华语 R&B",
  "王力宏": "华语流行 / R&B",

  // === 华语民谣 / 独立 ===
  "赵雷": "华语民谣",
  "陈粒": "华语民谣 / 独立流行",
  "毛不易": "华语民谣 / 抒情流行",
  "郭顶": "华语民谣 / 另类流行",
  "蔡健雅": "华语民谣 / 都市流行",

  // === 华语摇滚 / 独立摇滚 ===
  "五月天": "华语摇滚 / 流行摇滚",
  "梁博": "华语摇滚 / 蓝调摇滚",
  "逃跑计划": "独立摇滚",
  "告五人": "独立摇滚 / 独立流行",
  "张震岳": "华语流行摇滚",

  // === 欧美流行 ===
  "Taylor Swift": "欧美流行",
  "Ed Sheeran": "欧美流行 / 民谣流行",
  "Justin Bieber": "欧美流行",
  "Charlie Puth": "欧美流行",
  "Adele": "欧美流行 / Soul",
  "One Direction": "欧美流行 / 男团",
  "Maroon 5": "欧美流行摇滚",
  "Westlife": "欧美流行 / 情歌",
  "Adam Lambert": "欧美流行摇滚",
  "Troye Sivan": "欧美流行 / 电子流行",
  "Shawn Mendes": "欧美流行",
  "OneRepublic": "欧美流行摇滚",
  "Blue": "欧美流行 / R&B",

  // === 欧美摇滚 / 英伦 ===
  "Coldplay": "英伦摇滚 / 另类摇滚",
  "Imagine Dragons": "欧美摇滚",

  // === K-Pop ===
  "EXO": "K-Pop",

  // === 偶像团体 ===
  "TFBOYS": "华语流行 / 偶像团体",
  "Tension": "华语 R&B / 男团",
};

/**
 * 推断流派（映射表中未覆盖的艺人）
 */
function inferGenre(artist) {
  const hasChinese = /[一-鿿]/.test(artist);
  const hasKorean = /[가-힯]/.test(artist);
  const hasJapanese = /[぀-ゟ゠-ヿ]/.test(artist);

  if (hasKorean) return "K-Pop / 韩语流行";
  if (hasJapanese) return "J-Pop / 日语流行";
  if (hasChinese) return "华语流行";
  return "欧美流行";
}

/**
 * 获取艺人详细流派标签
 */
function getGenre(artist) {
  return ARTIST_GENRE_MAP[artist] || inferGenre(artist);
}

/**
 * 详细流派 → 粗粒度流派组
 */
function getGenreGroup(detailedGenre) {
  const g = detailedGenre;
  // 先判断欧美类（避免欧美流行/民谣流行被误分入华语民谣）
  if (g.startsWith("欧美流行")) return "欧美流行";
  if (g.startsWith("欧美摇滚") || g.startsWith("英伦")) return "欧美摇滚 / 英伦";
  if (g.includes("K-Pop")) return "K-Pop";
  // 华语类判断
  if (g.includes("R&B")) return "华语 R&B / 节奏蓝调";
  if (g.includes("民谣")) return "华语民谣 / 独立流行";
  if (g.includes("摇滚") && (g.includes("华语") || g.includes("独立")))
    return "华语摇滚 / 独立摇滚";
  if (g.includes("华语流行")) return "华语流行";
  return "其他";
}

// ---- 数据分析 ----

/**
 * 从 wyy_songs.json 加载并分析数据
 * @param {string} userDir - user/ 目录路径
 * @returns {{ totalSongs, totalArtists, topArtists, genreGroups, topGenres }}
 */
function analyze(userDir) {
  const songsPath = path.join(userDir, "wyy_songs.json");

  if (!fs.existsSync(songsPath)) {
    return null;
  }

  let songs;
  try {
    songs = JSON.parse(fs.readFileSync(songsPath, "utf-8"));
  } catch {
    return null;
  }

  if (!Array.isArray(songs) || songs.length === 0) {
    return null;
  }

  // 统计艺人频次
  const artistCount = {};
  for (const s of songs) {
    const artist = (s.artist || "").trim();
    if (artist) {
      artistCount[artist] = (artistCount[artist] || 0) + 1;
    }
  }

  // 排序
  const sortedArtists = Object.entries(artistCount).sort(
    (a, b) => b[1] - a[1]
  );

  // 按流派组聚合
  const genreGroupsMap = {};
  for (const [artist, count] of sortedArtists) {
    const detailedGenre = getGenre(artist);
    const group = getGenreGroup(detailedGenre);

    if (!genreGroupsMap[group]) {
      genreGroupsMap[group] = { totalSongs: 0, artists: [] };
    }
    genreGroupsMap[group].totalSongs += count;
    genreGroupsMap[group].artists.push({ name: artist, count, genre: detailedGenre });
  }

  // 排序流派组
  const genreGroups = Object.entries(genreGroupsMap)
    .sort((a, b) => b[1].totalSongs - a[1].totalSongs)
    .map(([name, info]) => ({
      name,
      totalSongs: info.totalSongs,
      percentage: ((info.totalSongs / songs.length) * 100).toFixed(1),
      topArtists: info.artists.slice(0, 6).map((a) => a.name),
    }));

  return {
    totalSongs: songs.length,
    totalArtists: sortedArtists.length,
    // Top 20 艺人（{name, count, genre}）
    topArtists: sortedArtists.slice(0, 20).map(([name, count]) => ({
      name,
      count,
      genre: getGenre(name),
    })),
    // Top 10 流派组
    genreGroups: genreGroups.slice(0, 10),
    // 流派名列表（简单版）
    topGenres: genreGroups.slice(0, 5).map((g) => g.name),
  };
}

module.exports = { analyze, getGenre, getGenreGroup, ARTIST_GENRE_MAP };
