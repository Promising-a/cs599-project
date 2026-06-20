/**
 * mcp/tools.js — MCP 工具注册
 *
 * 将现有服务封装为 MCP 工具，注册到全局 ToolRegistry。
 * 共 9 个工具：music_search, music_url, music_lyric, weather_current,
 *              calendar_today, taste_profile, player_state, upnp_discover,
 *              state_history
 */

const { registry } = require("./tool-registry");

// 懒加载以避免循环依赖
function getNCM() {
  return require("../services/ncm");
}
function getWeather() {
  return require("../services/weather");
}
function getFeishu() {
  return require("../services/feishu");
}
function getState() {
  return require("../state");
}
function getAnalyzeTaste() {
  return require("../analyze-taste");
}
function getUPnP() {
  try {
    return require("../services/upnp");
  } catch {
    return null;
  }
}

// ---- 注册所有工具 ----

/**
 * 工具 1: music_search — 搜索网易云音乐
 */
registry.registerTool({
  name: "music_search",
  description: "在网易云音乐曲库中搜索歌曲。返回匹配的歌曲列表（含 id、歌名、歌手、专辑、封面）。",
  inputSchema: {
    type: "object",
    properties: {
      query: {
        type: "string",
        description: "搜索关键词（歌手名、歌名、专辑名等）",
      },
      limit: {
        type: "number",
        description: "返回结果数量（默认 10，最大 50）",
      },
    },
    required: ["query"],
  },
  handler: async (args) => {
    const ncm = getNCM();
    const limit = Math.min(args.limit || 10, 50);
    const results = await ncm.search(args.query, limit);
    return results.map((s) => ({
      id: s.id,
      name: s.name,
      artist: s.artist,
      album: s.album || "",
      picUrl: s.picUrl || null,
    }));
  },
});

/**
 * 工具 2: music_url — 获取歌曲播放 URL
 */
registry.registerTool({
  name: "music_url",
  description: "获取指定歌曲的播放 URL 和歌词。单首或批量（最多 20 首）。",
  inputSchema: {
    type: "object",
    properties: {
      songId: {
        type: "string",
        description: "歌曲 ID（单首查询）",
      },
      songIds: {
        type: "array",
        items: { type: "string" },
        description: "歌曲 ID 列表（批量查询，最多 20 首）",
      },
    },
  },
  handler: async (args) => {
    const ncm = getNCM();
    if (args.songIds && Array.isArray(args.songIds)) {
      const ids = args.songIds.slice(0, 20);
      return ncm.songUrlBatch(ids);
    }
    if (args.songId) {
      return ncm.songUrl(args.songId);
    }
    return { error: "请提供 songId 或 songIds" };
  },
});

/**
 * 工具 3: music_lyric — 获取歌词
 */
registry.registerTool({
  name: "music_lyric",
  description: "获取指定歌曲的歌词文本。",
  inputSchema: {
    type: "object",
    properties: {
      songId: {
        type: "string",
        description: "歌曲 ID",
      },
    },
    required: ["songId"],
  },
  handler: async (args) => {
    const ncm = getNCM();
    return ncm.lyric(args.songId);
  },
});

/**
 * 工具 4: weather_current — 获取当前天气
 */
registry.registerTool({
  name: "weather_current",
  description: "获取指定城市的当前天气信息（温度、天气状况、湿度、风力等）。",
  inputSchema: {
    type: "object",
    properties: {
      city: {
        type: "string",
        description: "城市名称（中文，如「北京」「上海」）",
      },
    },
    required: ["city"],
  },
  handler: async (args) => {
    const weather = getWeather();
    return weather.getCurrent(args.city);
  },
});

/**
 * 工具 5: calendar_today — 获取今日日程
 */
registry.registerTool({
  name: "calendar_today",
  description: "获取用户今日的飞书日历日程列表。",
  inputSchema: {
    type: "object",
    properties: {},
  },
  handler: async () => {
    const feishu = getFeishu();
    try {
      return feishu.getTodayEvents();
    } catch {
      return [];
    }
  },
});

/**
 * 工具 6: taste_profile — 获取用户音乐品味
 */
registry.registerTool({
  name: "taste_profile",
  description: "获取当前用户的音乐品味分析结果（偏好艺人、流派分布等）。",
  inputSchema: {
    type: "object",
    properties: {},
  },
  handler: async () => {
    const analyzeTaste = getAnalyzeTaste();
    const userDir = require("path").join(__dirname, "..", "..", "user");
    try {
      return analyzeTaste.analyze(userDir);
    } catch {
      return { error: "未能加载用户品味数据" };
    }
  },
});

/**
 * 工具 7: player_state — 获取播放器状态
 */
registry.registerTool({
  name: "player_state",
  description: "获取当前播放器状态（当前播放歌曲、进度、DJ 播报文本）。",
  inputSchema: {
    type: "object",
    properties: {},
  },
  handler: async () => {
    const state = getState();
    const recentPlays = state.getRecentPlays(1);
    return {
      currentSong: recentPlays.length > 0 ? recentPlays[0] : null,
      lastInteraction: state.getLastInteractionAt
        ? state.getLastInteractionAt()
        : null,
    };
  },
});

/**
 * 工具 8: state_history — 获取播放历史
 */
registry.registerTool({
  name: "state_history",
  description: "获取最近的播放记录和对话历史。",
  inputSchema: {
    type: "object",
    properties: {
      count: {
        type: "number",
        description: "返回条数（默认 20）",
      },
    },
  },
  handler: async (args) => {
    const state = getState();
    const count = args.count || 20;
    return {
      recentPlays: state.getRecentPlays(count),
      recentMessages: state.getRecentMessages
        ? state.getRecentMessages(count)
        : [],
    };
  },
});

/**
 * 工具 9: upnp_discover — 发现 UPnP 设备
 */
registry.registerTool({
  name: "upnp_discover",
  description: "发现局域网中的 UPnP/DLNA 播放设备。",
  inputSchema: {
    type: "object",
    properties: {},
  },
  handler: async () => {
    const upnp = getUPnP();
    if (!upnp) {
      return { error: "UPnP 模块未加载（upnp.js 不可用）" };
    }
    try {
      if (upnp.discover) {
        return upnp.discover();
      }
      return { error: "UPnP 模块不支持 discover 功能" };
    } catch (err) {
      return { error: `UPnP 发现失败: ${err.message}` };
    }
  },
});

// 启动时输出已注册工具
console.log(`[mcp] 已注册 ${registry.count} 个 MCP 工具`);

module.exports = { registry };
