/**
 * CONTEXT.JS — 提示词组装模块
 * 每次 AI 推理触发时，拼接 6 段 Prompt 片段，生成完整上下文窗口
 */

const fs = require("fs");
const path = require("path");
const state = require("./state");

// ---- 配置 ----

const USER_DIR = path.join(__dirname, "..", "user");
const PROMPTS_DIR = path.join(__dirname, "prompts");
const MAX_PROMPT_LENGTH = 12000; // 安全限制，防止超出上下文窗口（连续播放需要更大上下文）

// ---- 片段加载 ----

/**
 * 片段①：系统人设 — dj-persona.md
 */
function loadPersona() {
  const personaPath = path.join(PROMPTS_DIR, "dj-persona.md");
  if (fs.existsSync(personaPath)) {
    return fs.readFileSync(personaPath, "utf-8").trim();
  }
  return "你是一个个人 AI 电台 DJ，名叫 AIaudio。请根据用户的需求推荐音乐。";
}

/**
 * 片段②：用户私人语料 — user/*.md + playlists.json
 */
function loadUserTaste() {
  const fragments = [];

  const files = ["taste.md", "routines.md", "mood-rules.md"];
  for (const file of files) {
    const filePath = path.join(USER_DIR, file);
    if (fs.existsSync(filePath)) {
      const content = fs.readFileSync(filePath, "utf-8").trim();
      if (file === "taste.md") {
        fragments.push(`## 用户音乐品味\n${content}`);
      } else if (file === "routines.md") {
        fragments.push(`## 用户日常作息\n${content}`);
      } else if (file === "mood-rules.md") {
        fragments.push(`## 情绪-音乐匹配规则\n${content}`);
      }
    }
  }

  // 歌单 JSON
  const playlistPath = path.join(USER_DIR, "playlists.json");
  if (fs.existsSync(playlistPath)) {
    try {
      const playlists = JSON.parse(fs.readFileSync(playlistPath, "utf-8"));
      fragments.push(
        `## 用户歌单\n${JSON.stringify(playlists, null, 2)}`
      );
    } catch (e) {
      // 文件损坏则跳过
    }
  }

  // 网易云歌单数据 wyy_songs.json — 自动统计艺人偏好
  const wyyPath = path.join(USER_DIR, "wyy_songs.json");
  if (fs.existsSync(wyyPath)) {
    try {
      const songs = JSON.parse(fs.readFileSync(wyyPath, "utf-8"));
      if (Array.isArray(songs) && songs.length > 0) {
        // 统计艺人频次
        const artistCount = {};
        for (const s of songs) {
          const artist = s.artist || "未知";
          artistCount[artist] = (artistCount[artist] || 0) + 1;
        }
        const topArtists = Object.entries(artistCount)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 15)
          .map(([name, count]) => `${name} (${count}首)`)
          .join("、");

        fragments.push(
          `## 📊 网易云歌单数据分析\n` +
            `共 ${songs.length} 首歌曲，来自用户真实网易云歌单。\n` +
            `高频艺人: ${topArtists}\n` +
            `注意：以上数据直接反映用户真实听歌偏好，优先级最高。推荐歌曲时应优先匹配这些艺人及其风格。`
        );

        // 提取 Top 30 高频歌曲作为"已验证可播"提示
        const songCount = {};
        for (const s of songs) {
          const key = `${s.name || ""}|${s.artist || "未知"}`;
          songCount[key] = (songCount[key] || 0) + 1;
        }
        const topSongs = Object.entries(songCount)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 30)
          .map(([key]) => {
            const [name, artist] = key.split("|");
            return `${name} - ${artist}`;
          });

        fragments.push(
          `## ✅ 已验证可播歌曲（用户真实听过，可放心推荐）\n` +
            `以下歌曲来自用户的真实网易云歌单，在网易云上已确认存在。推荐时优先从以下列表中选择：\n` +
            `${topSongs.join("、")}\n` +
            `如需推荐列表外的歌曲，确保是主流热门曲目，避免冷门或搜索不到的作品。`
        );
      }
    } catch (e) {
      // 文件损坏则跳过
    }
  }

  return fragments.join("\n\n") || "（暂无用户语料数据）";
}

/**
 * 片段③：实时环境 — 天气 + 日程 + 当前时间
 * @param {Object} env - { weather, calendar, now }
 */
function buildEnvironmentContext(env = {}) {
  const now = env.now || new Date();
  const timeStr = now.toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  // 直接通过 toLocaleString 获取 Asia/Shanghai 时区的小时数（更可靠）
  const hour = parseInt(
    now.toLocaleString("en-US", {
      timeZone: "Asia/Shanghai",
      hour: "numeric",
      hour12: false,
    }),
    10
  );
  let period = "日常";
  if (hour >= 6 && hour < 12) period = "早上";
  else if (hour >= 12 && hour < 14) period = "中午";
  else if (hour >= 14 && hour < 18) period = "下午";
  else if (hour >= 18 && hour < 22) period = "晚上";
  else if (hour >= 22 || hour < 6) period = "深夜";

  const parts = [`当前时间: ${timeStr}`, `当前时段: ${period}`];

  if (env.weather) {
    parts.push(
      `天气: ${env.weather.description || env.weather.main || "未知"}, ${env.weather.temp ?? "?"}°C`
    );
  }

  if (env.calendar && env.calendar.length > 0) {
    const events = env.calendar
      .map((e) => `  - ${e.start_time} ${e.title || e.summary}`)
      .join("\n");
    parts.push(`今日日程:\n${events}`);
  }

  return parts.join("\n");
}

/**
 * 片段④：历史记忆 — state.db 近期播放记录
 */
function loadHistoryContext() {
  const recentPlays = state.getRecentPlays(20);
  if (recentPlays.length === 0) {
    return "最近播放: （暂无记录）";
  }
  const list = recentPlays
    .map((p) => `  - ${p.song_name} — ${p.artist || "未知"} (${p.reason || ""})`)
    .join("\n");
  return `最近播放:\n${list}`;
}

/**
 * 片段④b：去重上下文 — 告诉 LLM 哪些歌曲不能推荐
 */
function loadDedupContext() {
  const recentPlays = state.getRecentPlays(20);
  if (recentPlays.length === 0) {
    return "去重要求: （暂无已播放记录）";
  }
  const list = recentPlays
    .map((p) => `  - ⛔ ${p.song_name} — ${p.artist || "未知"}`)
    .join("\n");
  return `## ⛔ 去重要求 — 以下歌曲 24 小时内已播过，不要再次推荐:\n${list}`;
}

/**
 * 片段⑥b：续播上下文 — 连续播放模式下的主题连贯信息
 */
function loadContinuationContext(options = {}) {
  if (!options.continuationMode) return "";
  const parts = ["## 🎯 连续播放 — 续播模式"];
  if (options.previousTheme) {
    parts.push(`上一批主题: ${options.previousTheme}`);
  }
  if (options.lastSegue) {
    parts.push(`上一批承接语: ${options.lastSegue}`);
  }
  parts.push("请推荐 5-10 首歌曲，保持风格连贯但适当变化。");
  parts.push("这是自动续播模式。say 字段填写本批歌曲的简短开场白（1-2 句），将作为语音播报。每首歌的 intro 字段必填（包括第一首），因为续播时没有用户交互开场。");
  return parts.join("\n");
}

/**
 * 片段⑤：用户输入 / 工具返回结果
 * @param {string} userMessage - 用户原始输入
 * @param {string} toolResults - 可选，工具调用返回结果（如 ncm search）
 */
function buildInputContext(userMessage, toolResults = "") {
  const parts = [`用户输入: ${userMessage}`];
  if (toolResults) {
    parts.push(`工具返回结果:\n${toolResults}`);
  }
  return parts.join("\n\n");
}

/**
 * 片段⑥：系统轨迹 — scheduler 触发 / webhook 回调
 * @param {Object} trace - { source: 'scheduler'|'webhook'|'user', detail: string }
 */
function buildTraceContext(trace = {}) {
  if (!trace.source) return "";
  if (trace.source === "scheduler") {
    return `[系统] 定时调度触发: ${trace.detail || "例行音乐规划"}`;
  }
  if (trace.source === "webhook") {
    return `[系统] 外部回调触发: ${trace.detail || "未知事件"}`;
  }
  return "";
}

// ---- 主函数：组装完整 Prompt ----

/**
 * 组装完整 Prompt，返回给 claude.js 调用
 * @param {Object} options
 * @param {string} options.userMessage - 用户输入
 * @param {Object} options.env - 环境信息 { weather, calendar, now }
 * @param {string} options.toolResults - 工具返回结果
 * @param {Object} options.trace - 触发来源
 * @param {boolean} options.continuationMode - 是否为续播模式
 * @param {string} options.previousTheme - 上一批主题（续播模式）
 * @param {string} options.lastSegue - 上一批承接语（续播模式）
 * @returns {string} 完整 Prompt
 */
function buildPrompt(options = {}) {
  const { userMessage = "", env = {}, toolResults = "", trace = {},
          continuationMode = false, previousTheme = "", lastSegue = "" } = options;

  const fragments = [
    loadPersona(),
    "",
    "---",
    "",
    loadUserTaste(),
    "",
    "---",
    "",
    "## 当前环境",
    buildEnvironmentContext(env),
    "",
    "---",
    "",
    "## 播放历史",
    loadHistoryContext(),
    "",
    "---",
    "",
    loadDedupContext(),
    "",
    "---",
    "",
    buildInputContext(userMessage, toolResults),
  ];

  // 续播模式上下文
  const contCtx = loadContinuationContext({ continuationMode, previousTheme, lastSegue });
  if (contCtx) {
    fragments.push("");
    fragments.push("---");
    fragments.push("");
    fragments.push(contCtx);
  }

  const traceStr = buildTraceContext(trace);
  if (traceStr) {
    fragments.push("");
    fragments.push("---");
    fragments.push("");
    fragments.push(traceStr);
  }

  let fullPrompt = fragments.join("\n");

  // 安全截断（防止超出上下文窗口），提高到 12000 以容纳更多上下文
  if (fullPrompt.length > MAX_PROMPT_LENGTH) {
    fullPrompt =
      fullPrompt.substring(0, MAX_PROMPT_LENGTH) +
      "\n\n[提示：上下文过长，已截断。请基于已有信息给出推荐。]";
  }

  return fullPrompt;
}

module.exports = { buildPrompt, loadPersona, loadUserTaste, loadDedupContext, loadContinuationContext };
