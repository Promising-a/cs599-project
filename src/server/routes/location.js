/**
 * GET /api/location — 自动检测用户城市
 *
 * 根据客户端 IP 返回地理位置信息。
 * 前端首次加载时调用此端点，自动填充城市设置。
 */

const express = require("express");
const router = express.Router();
const { detectCity } = require("../services/location");

router.get("/", async (req, res) => {
  // 提取客户端 IP：优先代理转发头，fallback 直连 IP
  const forwarded = req.headers["x-forwarded-for"];
  const ip = (typeof forwarded === "string" ? forwarded.split(",")[0].trim() : "")
    || req.ip || req.socket?.remoteAddress || "";

  const result = await detectCity(ip);

  if (result) {
    res.json({
      city: result.city,
      country: result.country,
      lat: result.lat,
      lon: result.lon,
      detected: true,
    });
  } else {
    res.json({ city: null, detected: false });
  }
});

module.exports = router;
