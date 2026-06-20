/**
 * STATE.DB — 状态持久化模块
 * 使用 JSON 文件存储，无需数据库编译依赖
 * 数据结构：对话消息、播放记录、每日计划、用户偏好
 */

const fs = require("fs");
const path = require("path");

const DATA_DIR = path.join(__dirname, "..", "data", "state");
const DB_FILE = path.join(DATA_DIR, "state.json");

// 内存缓存
let store = {
  messages: [],
  plays: [],
  daily_plans: {},
  preferences: {},
  feedbacks: [],
  last_interaction_at: null,
};

// ---- 初始化 ----

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function load() {
  ensureDir();
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, "utf-8");
      const loaded = JSON.parse(raw);
      store = {
        messages: loaded.messages || [],
        plays: loaded.plays || [],
        daily_plans: loaded.daily_plans || {},
        preferences: loaded.preferences || {},
        feedbacks: loaded.feedbacks || [],
        last_interaction_at: loaded.last_interaction_at || null,
      };
    } catch (e) {
      console.error("[state] 数据文件损坏，使用空存储:", e.message);
      store = { messages: [], plays: [], daily_plans: {}, preferences: {}, feedbacks: [], last_interaction_at: null };
    }
  }
}

function save() {
  ensureDir();
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(store, null, 2), "utf-8");
  } catch (e) {
    console.error("[state] 保存失败:", e.message);
  }
}

// 启动时加载并清理过期数据
load();
cleanOldMessages(7);

// ---- 对话消息 ----

function saveMessage(role, content, metadata = {}) {
  const msg = {
    id: Date.now(),
    role,
    content,
    timestamp: new Date().toISOString(),
    metadata: {
      intent: metadata.intent || null,
      audio_url: metadata.audio_url || null,
      songs: metadata.songs || [],
    },
  };
  store.messages.push(msg);
  save();
  return msg;
}

function getRecentMessages(limit = 20) {
  return store.messages.slice(-limit);
}

/**
 * 清理超过指定天数的旧消息
 * @param {number} days - 保留天数，默认 7 天
 */
function cleanOldMessages(days = 7) {
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  const before = store.messages.length;
  store.messages = store.messages.filter((m) => {
    const ts = m.timestamp ? new Date(m.timestamp).getTime() : 0;
    return ts > cutoff;
  });
  if (store.messages.length < before) {
    console.log(`[state] 清理了 ${before - store.messages.length} 条过期消息（${days} 天前）`);
    save();
  }
}

/**
 * 获取当天的消息（从 00:00:00 至今）
 * @returns {Object[]} 消息数组
 */
function getTodayMessages() {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const ts = todayStart.getTime();
  return store.messages.filter((m) => {
    const mt = m.timestamp ? new Date(m.timestamp).getTime() : 0;
    return mt >= ts;
  });
}

/**
 * 获取指定时间戳之前的 N 条消息（用于分页加载更早的历史）
 * @param {string} cursor - ISO8601 时间戳
 * @param {number} limit - 返回条数
 * @returns {Object[]} 消息数组
 */
function getMessagesBefore(cursor, limit = 50) {
  const cursorTs = new Date(cursor).getTime();
  const filtered = store.messages.filter((m) => {
    const mt = m.timestamp ? new Date(m.timestamp).getTime() : 0;
    return mt < cursorTs;
  });
  return filtered.slice(-limit);
}

/**
 * 检查是否存在今天之前的消息
 * @returns {boolean}
 */
function hasMessagesBeforeToday() {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const ts = todayStart.getTime();
  return store.messages.some((m) => {
    const mt = m.timestamp ? new Date(m.timestamp).getTime() : 0;
    return mt < ts;
  });
}

// ---- 播放记录 ----

function savePlay(song) {
  const record = {
    id: Date.now(),
    song_id: song.id || null,
    song_name: song.name || "未知歌曲",
    artist: song.artist || null,
    reason: song.reason || null,
    source: song.source || "claude",
    timestamp: new Date().toISOString(),
  };
  store.plays.push(record);
  save();
  return record;
}

function getRecentPlays(limit = 10) {
  return store.plays.slice(-limit);
}

function getTopPlays(limit = 20) {
  const countMap = {};
  for (const p of store.plays) {
    const key = `${p.song_name}|${p.artist || ""}`;
    countMap[key] = (countMap[key] || 0) + 1;
  }
  const sorted = Object.entries(countMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([key, count]) => {
      const [song_name, artist] = key.split("|");
      return { song_name, artist: artist || null, play_count: count };
    });
  return sorted;
}

// ---- 每日计划 ----

function saveDailyPlan(date, planJson) {
  store.daily_plans[date] = {
    plan: planJson,
    updated_at: new Date().toISOString(),
  };
  save();
}

function getDailyPlan(date) {
  const entry = store.daily_plans[date];
  return entry ? entry.plan : null;
}

// ---- 用户偏好 ----

function setPreference(key, value) {
  store.preferences[key] = {
    value,
    updated_at: new Date().toISOString(),
  };
  save();
}

function getPreference(key) {
  const entry = store.preferences[key];
  return entry ? entry.value : null;
}

function getAllPreferences() {
  return Object.entries(store.preferences).map(([key, data]) => ({
    key,
    value: data.value,
    updated_at: data.updated_at,
  }));
}

// ---- 反馈记录 ----

function saveFeedback(feedback) {
  const record = {
    id: Date.now(),
    song_id: feedback.song_id || null,
    song_name: feedback.song_name || "未知歌曲",
    artist: feedback.artist || null,
    rating: feedback.rating || "neutral",
    comment: feedback.comment || "",
    timestamp: new Date().toISOString(),
  };
  if (!store.feedbacks) store.feedbacks = [];
  store.feedbacks.push(record);
  save();
  return record;
}

// ---- 去重工具 ----

/**
 * 获取最近 N 分钟内已播放的歌曲 ID 列表（用于去重）
 * @param {number} minutes - 时间窗口（分钟），默认 1440 = 24 小时
 * @returns {number[]} 歌曲 ID 数组
 */
function getRecentPlayIds(minutes = 1440) {
  const cutoff = Date.now() - minutes * 60 * 1000;
  return store.plays
    .filter((p) => {
      const ts = p.timestamp ? new Date(p.timestamp).getTime() : 0;
      return ts > cutoff;
    })
    .map((p) => p.song_id)
    .filter(Boolean);
}

// ---- 会话追踪 ----

function touchSession() {
  store.last_interaction_at = new Date().toISOString();
  save();
}

function getLastInteractionAt() {
  return store.last_interaction_at || null;
}

function getLastInteractionMinutes() {
  if (!store.last_interaction_at) return Infinity;
  return (Date.now() - new Date(store.last_interaction_at).getTime()) / 60000;
}

/**
 * 获取用户喜欢的歌曲列表（来自 user/like.json）
 */
function getFavoriteSongs() {
  const likePath = path.join(__dirname, "..", "user", "like.json");
  if (fs.existsSync(likePath)) {
    try {
      const data = JSON.parse(fs.readFileSync(likePath, "utf-8"));
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * 获取用户不喜欢的歌曲/流派（来自反馈中 rating=dislike 的记录）
 */
function getDislikedGenres() {
  if (!store.feedbacks) return [];
  const disliked = store.feedbacks
    .filter((f) => f.rating === "dislike")
    .map((f) => f.song_name)
    .filter(Boolean);
  return [...new Set(disliked)];
}

/**
 * 获取累计反馈数量
 */
function getFeedbackCount() {
  return (store.feedbacks || []).length;
}

// ---- 工具 ----

function close() {
  save();
}

module.exports = {
  saveMessage,
  getRecentMessages,
  cleanOldMessages,
  getTodayMessages,
  getMessagesBefore,
  hasMessagesBeforeToday,
  savePlay,
  getRecentPlays,
  getTopPlays,
  saveDailyPlan,
  getDailyPlan,
  setPreference,
  getPreference,
  getAllPreferences,
  saveFeedback,
  getRecentPlayIds,
  touchSession,
  getLastInteractionAt,
  getLastInteractionMinutes,
  getFavoriteSongs,
  getDislikedGenres,
  getFeedbackCount,
  close,
};
