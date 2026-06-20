/**
 * services/weather.js — 多源天气 API 封装
 *
 * 三级回退链：QWeather（国内优先）→ OpenWeather（备用）→ 模拟数据（兜底）
 * 获取指定城市的实时天气，注入 Prompt 片段③
 *
 * QWeather 注册: https://dev.qweather.com/ （微信扫码 → 创建项目 → 订阅"实时天气"API）
 * OpenWeather: https://openweathermap.org/api
 */

const axios = require("axios");

const QWEATHER_KEY = process.env.QWEATHER_API_KEY || "";
const QWEATHER_HOST = process.env.QWEATHER_API_HOST || "";
const OPENWEATHER_KEY = process.env.OPENWEATHER_API_KEY || "";
const DEFAULT_CITY = process.env.DEFAULT_CITY || "北京";

// ---- QWeather 内置城市 ID 表（省去 GEO 查询） ----

const CITY_IDS = {
  北京: "101010100", 上海: "101020100", 广州: "101280101", 深圳: "101280601",
  杭州: "101210101", 成都: "101270101", 南京: "101190101", 武汉: "101200101",
  重庆: "101040100", 天津: "101030100", 苏州: "101190401", 西安: "101110101",
  长沙: "101250101", 青岛: "101120201", 大连: "101070201", 厦门: "101230201",
  郑州: "101180101", 济南: "101120101", 沈阳: "101070101", 哈尔滨: "101050101",
  合肥: "101220101", 福州: "101230101", 南昌: "101240101", 昆明: "101290101",
  贵阳: "101260101", 南宁: "101300101", 海口: "101310101", 三亚: "101310201",
  拉萨: "101140101", 乌鲁木齐: "101130101", 呼和浩特: "101080101", 石家庄: "101090101",
  太原: "101100101", 长春: "101060101", 兰州: "101160101", 银川: "101170101", 西宁: "101150101",
};

let qweather403Warned = false; // 只警告一次 403

// ---- 主接口 ----

/**
 * 获取当前天气（多源回退）
 * @param {string} city - 城市名（中文），默认北京
 * @returns {Promise<Object|null>}
 */
async function getCurrent(city = DEFAULT_CITY) {
  // ① 和风天气（国内优先，直连低延迟）
  if (QWEATHER_KEY) {
    const result = await tryQWeather(city);
    if (result) return result;
  }

  // ② OpenWeather（备用，国内较慢但稳定）
  if (OPENWEATHER_KEY) {
    const result = await tryOpenWeather(city);
    if (result) return result;
  }

  // ③ 模拟数据（最终兜底）
  console.warn("[weather] 所有 API 均不可用，使用模拟天气数据");
  return mockWeather();
}

/**
 * 用于 Prompt 片段③的格式
 */
function formatForPrompt(weather) {
  if (!weather) return "天气数据不可用";
  const mockLabel = weather._mock ? "（模拟）" : "";
  return `${weather.description}${mockLabel}，${weather.temp}°C，湿度 ${weather.humidity}%`;
}

// ---- QWeather（和风天气） ----

async function tryQWeather(city) {
  const locationId = CITY_IDS[city];
  if (!locationId) {
    console.warn(`[weather] QWeather 不支持城市 "${city}"，跳转到备用源`);
    return null;
  }

  // 检查是否配置了 API Host
  if (!QWEATHER_HOST) {
    console.warn("[weather] 未配置 QWEATHER_API_HOST，请前往控制台-设置查看");
    console.warn("[weather] 旧版公共API地址（devapi.qweather.com）已逐步停止服务");
    return null;
  }

  try {
    // 使用新版 API Host + 请求头认证
    const apiUrl = `https://${QWEATHER_HOST}/v7/weather/now`;
    const response = await axios.get(apiUrl, {
      params: { location: locationId },
      headers: {
        "X-QW-Api-Key": QWEATHER_KEY, // 新版认证方式
      },
      timeout: 8000,
      validateStatus: (s) => s < 500, // 不把 403 当异常，手动处理
    });

    const data = response.data;

    // 成功
    if (data.code === "200") {
      const now = data.now;
      console.log(`[weather] ✓ QWeather: ${city} ${now.text} ${now.temp}°C`);
      return {
        city,
        temp: Math.round(Number(now.temp)),
        feels_like: Math.round(Number(now.feelsLike)),
        humidity: Number(now.humidity),
        description: now.text,
        main: now.text,
        icon: now.icon,
        wind_speed: Number(now.windSpeed) || 0,
      };
    }

    // 业务错误（HTTP 200 / 403 但 body 中有 error）
    const errorStatus = data.error?.status || data.code;
    if (errorStatus === 403 && !qweather403Warned) {
      qweather403Warned = true;
      console.error(`
[weather] ⚠️  QWeather 403 — API Key 未授权或配置错误
[weather]     请检查以下配置：
[weather]     1. API Host: 在控制台-设置中查看（https://console.qweather.com/setting）
[weather]     2. API Key: 在项目管理-凭据中创建（https://console.qweather.com/project）
[weather]     3. 确保凭据已启用，且没有安全限制阻止当前IP
[weather]     免费版每天 1000 次，无需付费
      `.trim());
    } else {
      const errMsg = data.error?.title || data.error?.detail || JSON.stringify(data);
      console.error(`[weather] QWeather API 错误: ${errMsg}`);
    }
  } catch (e) {
    // 网络超时等
    if (e.response?.data?.error?.status === 403 && !qweather403Warned) {
      qweather403Warned = true;
      console.error(`
[weather] ⚠️  QWeather 403 — API Key 未授权或配置错误
[weather]     请检查以下配置：
[weather]     1. API Host: 在控制台-设置中查看（https://console.qweather.com/setting）
[weather]     2. API Key: 在项目管理-凭据中创建（https://console.qweather.com/project）
[weather]     3. 确保凭据已启用，且没有安全限制阻止当前IP
[weather]     免费版每天 1000 次，无需付费
      `.trim());
    } else {
      console.error("[weather] QWeather 请求失败:", e.message);
    }
  }
  return null;
}

// ---- OpenWeather（备用） ----

async function tryOpenWeather(city) {
  try {
    console.log("[weather] 尝试 OpenWeather 备用源...");
    const response = await axios.get("https://api.openweathermap.org/data/2.5/weather", {
      params: {
        q: city,
        appid: OPENWEATHER_KEY,
        units: "metric",
        lang: "zh_cn",
      },
      timeout: 15000, // 国内访问 OpenWeather 较慢，给 15 秒
    });

    const data = response.data;
    console.log(`[weather] ✓ OpenWeather: ${data.name} ${data.weather?.[0]?.description} ${Math.round(data.main?.temp)}°C`);

    return {
      city: data.name || city,
      temp: Math.round(data.main?.temp),
      feels_like: Math.round(data.main?.feels_like),
      humidity: data.main?.humidity,
      description: data.weather?.[0]?.description || "未知",
      main: data.weather?.[0]?.main || "Unknown",
      icon: data.weather?.[0]?.icon || "",
      wind_speed: data.wind?.speed,
    };
  } catch (e) {
    console.error("[weather] OpenWeather 请求失败:", e.message);
  }
  return null;
}

// ---- 模拟天气 ----

/** 按月份 + 城市生成较合理的模拟天气 */
function mockWeather() {
  const now = new Date();
  const month = now.getMonth(); // 0-11
  const hour = now.getHours();

  // 按季节决定温度范围（以华北为基准）
  const isSummer = month >= 5 && month <= 8;   // 6-9 月
  const isWinter = month === 11 || month <= 1;  // 12-2 月
  const isTransition = !isSummer && !isWinter;  // 春/秋

  const tempRange = isSummer ? [25, 36] : isWinter ? [-5, 8] : [10, 24];

  // 按小时微调
  const baseTemp = tempRange[0] + (tempRange[1] - tempRange[0]) * (0.3 + 0.4 * Math.sin((hour - 6) / 24 * Math.PI * 2));
  const temp = Math.round(baseTemp + (Math.random() - 0.5) * 4);

  // 按时间生成合理的天气描述
  const conditions = isSummer
    ? [{ text: "晴" }, { text: "多云" }, { text: "雷阵雨" }]
    : isWinter
    ? [{ text: "晴" }, { text: "多云" }, { text: "阴" }]
    : [{ text: "晴" }, { text: "多云" }, { text: "小雨" }];
  const cond = conditions[Math.floor(Math.random() * conditions.length)];

  return {
    city: DEFAULT_CITY,
    temp,
    feels_like: temp - 2,
    humidity: isSummer ? 60 + Math.floor(Math.random() * 30) : 30 + Math.floor(Math.random() * 40),
    description: cond.text,
    main: cond.text,
    icon: "",
    wind_speed: 1 + Math.random() * 5,
    _mock: true,
  };
}

module.exports = { getCurrent, formatForPrompt };
