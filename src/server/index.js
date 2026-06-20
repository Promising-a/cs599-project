/**
 * AIaudio — 个人 AI 音乐电台
 * 主入口：Express 服务器 + WebSocket + Scheduler
 */

require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });

const express = require("express");
const http = require("http");
const { WebSocketServer } = require("ws");
const path = require("path");

const { logger } = require("./logger");
const { tracingMiddleware } = require("./middleware/tracing");
const handleMetrics = require("./routes/metrics");

const chatRoute = require("./routes/chat");
const nowRoute = require("./routes/now");
const nextRoute = require("./routes/next");
const tasteRoute = require("./routes/taste");
const planRoute = require("./routes/plan");
const greetingRoute = require("./routes/greeting");
const messagesRoute = require("./routes/messages");
const feedbackRoute = require("./routes/feedback");
const locationRoute = require("./routes/location");
const lyricRoute = require("./routes/lyric");
const continueRoute = require("./routes/continue");
const likeRoute = require("./routes/like");
const favoriteRoute = require("./routes/favorite");
const scheduler = require("./scheduler");
const state = require("./state");

// 检查 TTS 配置
function checkTTSConfig() {
  const provider = process.env.TTS_PROVIDER || "qwen";
  if (provider === "qwen") {
    return !!process.env.DASHSCOPE_API_KEY;
  } else if (provider === "fish") {
    return !!process.env.FISH_AUDIO_API_KEY;
  }
  return false;
}

const PORT = process.env.PORT || 8080;
const app = express();
const server = http.createServer(app);

// ---- 中间件 ----

app.use(express.json());

// 请求追踪（需在路由之前注册）
app.use(tracingMiddleware);

// 静态文件：PWA 前端
app.use(express.static(path.join(__dirname, "..", "pwa")));

// TTS 音频文件
app.use(
  "/tts",
  express.static(path.join(__dirname, "..", "pwa", "assets", "tts"))
);

// ---- HTTP 路由 ----

app.use("/api/chat", chatRoute);
app.use("/api/now", nowRoute);
app.use("/api/next", nextRoute);
app.use("/api/taste", tasteRoute);
app.use("/api/plan", planRoute);
app.use("/api/greeting", greetingRoute);
app.use("/api/messages", messagesRoute);
app.use("/api/feedback", feedbackRoute);
app.use("/api/location", locationRoute);
app.use("/api/lyric", lyricRoute);
app.use("/api/continue", continueRoute);
app.use("/api/like", likeRoute);
app.use("/api/favorite", favoriteRoute);

// 系统指标
app.get("/api/metrics", handleMetrics);

// 健康检查
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", time: new Date().toISOString() });
});

// SPA fallback: 所有非 API 请求返回 index.html
// 404: 未匹配的 API 路由返回 JSON
app.use((req, res, next) => {
  if (req.path.startsWith("/api")) {
    return res.status(404).json({ error: "not found" });
  }
  // 非 API 的 GET 请求返回 SPA
  if (req.method === "GET") {
    return res.sendFile(path.join(__dirname, "..", "pwa", "index.html"));
  }
  res.status(404).json({ error: "not found" });
});

// ---- WebSocket ----

const wss = new WebSocketServer({ server, path: "/stream" });

// 存储当前播放状态，用于广播
let currentPlaying = {
  song: null,
  progress: 0,
  say: "",
  startedAt: null,
};

wss.on("connection", (ws) => {
  logger.info("客户端连接", { module: "ws" });

  // 连接时立即发送当前状态
  if (currentPlaying.song) {
    ws.send(
      JSON.stringify({
        type: "now_playing",
        song: currentPlaying.song,
        progress: currentPlaying.progress,
        say: currentPlaying.say,
        startedAt: currentPlaying.startedAt,
      })
    );
  }

  // 心跳
  ws.on("pong", () => {
    ws.isAlive = true;
  });

  ws.on("message", (data) => {
    try {
      const msg = JSON.parse(data.toString());
      if (msg.type === "pong") {
        ws.isAlive = true;
      }
    } catch {
      // 非 JSON 消息，忽略
    }
  });

  ws.on("close", () => {
    logger.info("客户端断开", { module: "ws" });
  });
});

// 心跳检测（每 30 秒）
const heartbeat = setInterval(() => {
  wss.clients.forEach((ws) => {
    if (ws.isAlive === false) {
      return ws.terminate();
    }
    ws.isAlive = false;
    ws.send(JSON.stringify({ type: "ping" }));
  });
}, 30000);

wss.on("close", () => {
  clearInterval(heartbeat);
});

// ---- 广播函数（供其他模块使用） ----

function broadcast(data) {
  const msg = JSON.stringify(data);
  wss.clients.forEach((ws) => {
    if (ws.readyState === 1) {
      // OPEN
      ws.send(msg);
    }
  });
}

function updateNowPlaying(data) {
  currentPlaying = { ...currentPlaying, ...data };
  // 同步到 now 路由
  try {
    require("./routes/now").updateNow({
      current: data.song,
      progress: data.progress || 0,
      say: data.say || "",
    });
  } catch {}
}

// ---- 启动 ----

server.listen(PORT, () => {
  const banner = `
╔══════════════════════════════════════════╗
║         AIaudio AI 音乐电台              ║
║         http://localhost:${PORT}             ║
║                                          ║
║  API:                                    ║
║    POST /api/chat      — 对话交互        ║
║    GET  /api/greeting  — DJ 开场白       ║
║    GET  /api/messages  — 对话历史        ║
║    POST /api/feedback  — 音乐反馈        ║
║    GET  /api/now       — 当前播放        ║
║    GET  /api/next      — 下一首          ║
║    GET  /api/taste     — 音乐偏好        ║
║    GET  /api/plan/today — 今日规划       ║
║    GET  /api/lyric/:id  — 获取歌词        ║
║    POST /api/continue   — 自动续播        ║
║    GET  /api/metrics    — 系统指标        ║
║    WS   /stream        — 实时推送        ║
║                                          ║
║    ${process.env.OPENWEATHER_API_KEY ? "✓ 天气 API 已配置" : "✗ 天气 API 未配置（使用模拟）"}     ║
║    ${checkTTSConfig() ? "✓ TTS 已配置" : "✗ TTS 未配置（仅文字播报）"}    ║
╚══════════════════════════════════════════╝
  `;
  console.log(banner);
  logger.info("服务器启动完成", { module: "server", port: PORT });

  // 启动定时调度
  scheduler.start();
});

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    logger.error(`端口 ${PORT} 已被占用`, { module: "server" });
    process.stderr.write(`
╔══════════════════════════════════════════╗
║           端口 ${PORT} 已被占用！          ║
╚══════════════════════════════════════════╝
请尝试以下方法：

1. 使用其他端口启动：
   PORT=8081 npm start

2. 查找并关闭占用端口的进程：
   Windows: netstat -ano | findstr :${PORT}
            taskkill /F /PID <进程ID>

3. 或在 .env 文件中设置 PORT 环境变量

进程即将退出...
`);
    process.exit(1);
  } else {
    logger.error("启动失败", { module: "server", error: err.message });
    process.exit(1);
  }
});

// 优雅退出
process.on("SIGINT", () => {
  logger.info("正在关闭...", { module: "server" });
  scheduler.stop();
  state.close();
  wss.close();
  server.close();
  process.exit(0);
});

process.on("SIGTERM", () => {
  scheduler.stop();
  state.close();
  wss.close();
  server.close();
  process.exit(0);
});

module.exports = { broadcast, updateNowPlaying, app, server };
