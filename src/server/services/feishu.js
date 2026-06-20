/**
 * services/feishu.js — 飞书日历 API 封装
 *
 * 读取用户当日日程，注入 Prompt 片段③
 */

const axios = require("axios");

const APP_ID = process.env.FEISHU_APP_ID || "";
const APP_SECRET = process.env.FEISHU_APP_SECRET || "";
const CALENDAR_ID = process.env.FEISHU_CALENDAR_ID || "primary";

const AUTH_URL = "https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal";
const CALENDAR_URL = "https://open.feishu.cn/open-apis/calendar/v4/calendars";

let cachedToken = null;
let tokenExpiry = 0;

/**
 * 获取 tenant_access_token
 */
async function getToken() {
  if (cachedToken && Date.now() < tokenExpiry) {
    return cachedToken;
  }

  if (!APP_ID || !APP_SECRET) {
    console.warn("[feishu] 未配置飞书应用，使用模拟模式");
    return null;
  }

  try {
    const response = await axios.post(
      AUTH_URL,
      { app_id: APP_ID, app_secret: APP_SECRET },
      { timeout: 5000 }
    );
    cachedToken = response.data.tenant_access_token;
    tokenExpiry = Date.now() + (response.data.expire || 7200) * 1000 - 60000;
    return cachedToken;
  } catch (e) {
    console.error("[feishu] 获取 token 失败:", e.message);
    return null;
  }
}

/**
 * 获取今日日程
 * @returns {Promise<Array>} 日程列表
 */
async function getTodayEvents() {
  const token = await getToken();
  if (!token) return mockEvents();

  const today = new Date();
  const startTime = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0);
  const endTime = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59);

  try {
    const response = await axios.get(
      `${CALENDAR_URL}/${CALENDAR_ID}/events`,
      {
        headers: { Authorization: `Bearer ${token}` },
        params: {
          start_time: String(Math.floor(startTime.getTime() / 1000)),
          end_time: String(Math.floor(endTime.getTime() / 1000)),
          page_size: 20,
        },
        timeout: 5000,
      }
    );

    const events = (response.data?.data?.items || []).map((e) => ({
      id: e.event_id,
      title: e.summary || "无标题",
      start_time: e.start_time?.date || e.start_time?.timestamp
        ? new Date(Number(e.start_time.timestamp) * 1000).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })
        : "",
      end_time: e.end_time?.date || "",
      location: e.location || "",
    }));

    return events;
  } catch (e) {
    console.error("[feishu] 获取日程失败:", e.message);
    return [];
  }
}

/**
 * 用于 Prompt 片段③的格式
 */
function formatForPrompt(events) {
  if (!events || events.length === 0) return "今日暂无日程";
  return events.map((e) => `- ${e.start_time} ${e.title}`).join("\n");
}

// 模拟日程（开发调试用）
function mockEvents() {
  const now = new Date();
  const day = now.getDay();

  if (day === 2 || day === 4) {
    return [
      {
        id: "mock-1",
        title: "健身",
        start_time: "18:00",
        end_time: "19:00",
        location: "健身房",
      },
    ];
  }
  return [];
}

module.exports = { getTodayEvents, formatForPrompt };
