/**
 * services/location.js — IP 地理位置服务
 *
 * 使用 ip-api.com 免费 API（无需 Key）根据客户端 IP 检测城市。
 * 用于自动设置天气查询的城市，无需用户手动输入。
 */

const axios = require("axios");

// 本地/回环 IP，ip-api.com 无法定位
const LOCAL_IPS = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

// 私有地址前缀（RFC 1918 + 链路本地）
const PRIVATE_PREFIXES = [
  "192.168.", "10.", "172.16.", "172.17.", "172.18.", "172.19.",
  "172.20.", "172.21.", "172.22.", "172.23.", "172.24.", "172.25.",
  "172.26.", "172.27.", "172.28.", "172.29.", "172.30.", "172.31.",
  "169.254.", "fd", "fc",
];

/**
 * 判断 IP 是否为本地或私有地址
 */
function isLocalOrPrivate(ip) {
  if (!ip) return true;
  // 去掉 IPv6 映射前缀
  const clean = ip.replace(/^::ffff:/, "");
  if (LOCAL_IPS.has(clean) || LOCAL_IPS.has(ip)) return true;
  return PRIVATE_PREFIXES.some((prefix) => clean.startsWith(prefix));
}

/**
 * 根据 IP 检测城市
 * @param {string} ip - 客户端 IP 地址
 * @returns {Promise<Object|null>} { city, country, lat, lon } 或 null
 */
async function detectCity(ip) {
  if (isLocalOrPrivate(ip)) {
    console.log("[location] 本地/私有 IP，跳过检测:", ip);
    return null;
  }

  try {
    const response = await axios.get(`http://ip-api.com/json/${ip}`, {
      params: { fields: "city,country,lat,lon" },
      timeout: 3000,
    });

    const data = response.data;
    if (data && data.status !== "fail" && data.city) {
      console.log(`[location] 检测到城市: ${data.city}, ${data.country}`);
      return {
        city: data.city,
        country: data.country,
        lat: data.lat,
        lon: data.lon,
      };
    }

    console.warn("[location] IP 定位返回无效数据:", data);
    return null;
  } catch (e) {
    console.warn("[location] IP 定位失败:", e.message);
    return null;
  }
}

module.exports = { detectCity };
