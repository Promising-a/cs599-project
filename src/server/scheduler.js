/**
 * SCHEDULER.JS — 节律定时调度
 *
 * 定时任务:
 *   每天 07:00 → 晨间音乐规划
 *   每天 09:00 → 日间音乐检查
 *   每小时一次 → 情绪微调校验
 *   飞书日历 webhook → 日程事件触发
 *
 * 实现: node-cron + EventEmitter
 */

const cron = require("node-cron");
const path = require("path");
const state = require("./state");
const context = require("./context");
const llm = require("./llm");

let jobs = [];

/**
 * 启动所有定时任务
 */
function start() {
  console.log("[scheduler] 启动定时调度...");

  // 每天 07:00 — 晨间音乐规划 (使用 07:03 避开整点高峰)
  const morningJob = cron.schedule("3 7 * * *", () => {
    console.log("[scheduler] 触发: 晨间音乐规划 (07:00)");
    triggerPlan("morning", {
      theme: "晨间唤醒",
      description: "缓慢唤醒的轻音乐，BPM 80-100",
      trace: { source: "scheduler", detail: "晨间音乐规划" },
    });
  });
  jobs.push(morningJob);

  // 每天 09:00 — 日间音乐检查
  const daytimeJob = cron.schedule("7 9 * * *", () => {
    console.log("[scheduler] 触发: 日间音乐检查 (09:00)");
    triggerPlan("daytime", {
      theme: "工作专注",
      description: "低干扰纯音乐，BPM 60-80",
      trace: { source: "scheduler", detail: "日间工作音乐" },
    });
  });
  jobs.push(daytimeJob);

  // 每小时 — 情绪微调校验（在第 17 分钟触发，避免整点）
  const hourlyJob = cron.schedule("17 * * * *", () => {
    const hour = new Date().getHours();
    // 只在活跃时间段触发 (07:00-23:00)
    if (hour >= 7 && hour <= 23) {
      console.log(`[scheduler] 触发: 整点情绪校验 (${hour}:00)`);
      triggerPlan("hourly_check", {
        theme: getThemeForHour(hour),
        description: `当前时段 ${hour}:00 常规校验`,
        trace: { source: "scheduler", detail: `整点 ${hour}:00 情绪校验` },
      });
    }
  });
  jobs.push(hourlyJob);

  console.log(`[scheduler] 已注册 ${jobs.length} 个定时任务`);
}

/**
 * 停止所有定时任务
 */
function stop() {
  console.log("[scheduler] 停止所有定时任务...");
  for (const job of jobs) {
    job.stop();
  }
  jobs = [];
}

/**
 * 触发一次播放规划（调用 LLM 生成智能推荐，失败时兜底）
 */
async function triggerPlan(type, options = {}) {
  const today = new Date().toISOString().split("T")[0];
  const now = new Date().toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
  });

  let planSongs = [];
  let planDescription = options.description || "";
  let planSay = "";
  let planSegue = "";

  try {
    // 尝试调用 LLM 生成智能推荐
    const prompt = context.buildPrompt({
      userMessage: `[定时调度] ${options.theme || type} — ${options.description || ""}`,
      env: { weather: null, calendar: [], now: new Date() },
      trace: { source: "scheduler", detail: options.trace?.detail || "定时音乐规划" },
    });

    const llmResponse = await llm.askLLM(prompt);

    if (llmResponse.play && llmResponse.play.length > 0) {
      planSongs = llmResponse.play.map((s) => ({
        name: s.name || "未知歌曲",
        artist: s.artist || "未知艺人",
        reason: s.reason || "",
      }));
      planDescription = llmResponse.reason || planDescription;
      planSay = llmResponse.say || "";
      planSegue = llmResponse.segue || "";
      console.log(`[scheduler] ✓ ${type} LLM 推荐了 ${planSongs.length} 首歌`);
    } else {
      // LLM 没返回歌曲，使用兜底
      const fallback = generateDefaultPlan(options.theme, type);
      planSongs = fallback.songs || [];
      console.log(`[scheduler] ${type} LLM 未返回歌曲，使用兜底歌单`);
    }
  } catch (e) {
    console.error(`[scheduler] ${type} LLM 调用失败，使用兜底:`, e.message);
    const fallback = generateDefaultPlan(options.theme, type);
    planSongs = fallback.songs || [];
  }

  // 保存到 state.db
  const existingPlan = state.getDailyPlan(today) || { plans: [] };
  existingPlan.plans.push({
    time: now,
    theme: options.theme || type,
    type,
    songs: planSongs,
    description: planDescription,
    say: planSay,
    segue: planSegue,
  });
  state.saveDailyPlan(today, existingPlan);

  // 只在用户空闲时通过 WebSocket 推送歌曲到前端
  try {
    const idleMinutes = state.getLastInteractionMinutes();
    if (idleMinutes > 30 && planSongs.length > 0) {
      const { broadcast } = require("./index");
      broadcast({
        type: "scheduled_plan",
        theme: options.theme || type,
        songs: planSongs,
        say: planSay,
        timestamp: new Date().toISOString(),
      });
      console.log(`[scheduler] 📡 已广播 scheduled_plan (用户空闲 ${Math.round(idleMinutes)} 分钟)`);
    } else {
      console.log(`[scheduler] 跳过广播（用户 ${Math.round(idleMinutes)} 分钟前活跃）`);
    }
  } catch (e) {
    console.error(`[scheduler] 广播失败:`, e.message);
  }

  console.log(`[scheduler] ✓ ${type} 计划已保存`);
}

/**
 * 根据当前时间推断主题
 */
function getThemeForHour(hour) {
  if (hour >= 6 && hour < 9) return "晨间唤醒";
  if (hour >= 9 && hour < 12) return "工作专注";
  if (hour >= 12 && hour < 14) return "午间放松";
  if (hour >= 14 && hour < 17) return "下午工作";
  if (hour >= 17 && hour < 19) return "运动能量";
  if (hour >= 19 && hour < 22) return "晚间休闲";
  if (hour >= 22 || hour < 2) return "晚安助眠";
  return "日常播放";
}

/**
 * 根据主题生成默认播放计划（不调用 Claude 时的兜底）
 */
function generateDefaultPlan(theme, type) {
  const plans = {
    晨间唤醒: {
      songs: [
        { name: "Sunday Morning", artist: "The Velvet Underground" },
        { name: "Banana Pancakes", artist: "Jack Johnson" },
        { name: "First Day of My Life", artist: "Bright Eyes" },
      ],
    },
    工作专注: {
      songs: [
        { name: "A Walk", artist: "Tycho" },
        { name: "Gymnopédie No.1", artist: "Erik Satie" },
        { name: "Weightless", artist: "Marconi Union" },
      ],
    },
    运动能量: {
      songs: [
        { name: "Harder Better Faster Stronger", artist: "Daft Punk" },
        { name: "Power", artist: "Kanye West" },
      ],
    },
    晚间休闲: {
      songs: [
        { name: "Don't Know Why", artist: "Norah Jones" },
        { name: "Waltz for Debby", artist: "Bill Evans" },
      ],
    },
    晚安助眠: {
      songs: [
        { name: "Clair de Lune", artist: "Claude Debussy" },
        { name: "Spiegel im Spiegel", artist: "Arvo Pärt" },
      ],
    },
  };

  return plans[theme] || { songs: [] };
}

module.exports = { start, stop, triggerPlan };
