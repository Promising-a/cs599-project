/**
 * logger.js — 轻量结构化日志器
 *
 * 不依赖外部 npm 包，基于 Node.js 内置模块实现。
 * 支持：控制台彩色输出 + 文件持久化 + 日志级别控制
 */

const fs = require("fs");
const path = require("path");
const util = require("util");

const LOG_DIR = path.join(__dirname, "..", "logs");
const LOG_LEVELS = { debug: 0, info: 1, warn: 2, error: 3 };
const LEVEL_LABELS = { debug: "DEBUG", info: "INFO", warn: "WARN", error: "ERROR" };

// 控制台颜色 (ANSI)
const COLORS = {
  reset: "\x1b[0m",
  dim: "\x1b[2m",
  red: "\x1b[31m",
  yellow: "\x1b[33m",
  green: "\x1b[32m",
  cyan: "\x1b[36m",
  magenta: "\x1b[35m",
  gray: "\x1b[90m",
};
const LEVEL_COLORS = { debug: COLORS.gray, info: COLORS.green, warn: COLORS.yellow, error: COLORS.red };

let currentLevel = LOG_LEVELS[process.env.LOG_LEVEL] ?? LOG_LEVELS.info;

function ensureLogDir() {
  if (!fs.existsSync(LOG_DIR)) {
    fs.mkdirSync(LOG_DIR, { recursive: true });
  }
}

function formatTimestamp() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}.${String(now.getMilliseconds()).padStart(3, "0")}`;
}

function formatConsole(level, message, meta = {}) {
  const ts = formatTimestamp();
  const lvlColor = LEVEL_COLORS[level] || COLORS.reset;
  const mod = meta.module ? `${COLORS.cyan}[${meta.module}]${COLORS.reset}` : "";
  const tid = meta.traceId ? `${COLORS.dim}(${meta.traceId.slice(0, 8)})${COLORS.reset}` : "";
  const extra = { ...meta };
  delete extra.module;
  delete extra.traceId;

  let line = `${COLORS.dim}${ts}${COLORS.reset} ${lvlColor}${LEVEL_LABELS[level]}${COLORS.reset} ${mod}${tid} ${message}`;
  if (Object.keys(extra).length > 0) {
    line += ` ${COLORS.gray}${util.inspect(extra, { depth: 2, colors: true, breakLength: 80 })}${COLORS.reset}`;
  }
  return line;
}

function formatFile(level, message, meta = {}) {
  const ts = formatTimestamp();
  const entry = {
    timestamp: ts,
    level,
    module: meta.module || "app",
    traceId: meta.traceId || null,
    message,
    ...meta,
  };
  delete entry.module_display;
  return JSON.stringify(entry);
}

function writeToFile(level, formatted) {
  try {
    ensureLogDir();
    const date = new Date().toISOString().slice(0, 10);
    fs.appendFileSync(path.join(LOG_DIR, `combined-${date}.log`), formatted + "\n", "utf-8");
    if (level === "error") {
      fs.appendFileSync(path.join(LOG_DIR, `error-${date}.log`), formatted + "\n", "utf-8");
    }
  } catch (_) {
    // 日志写入失败不应影响主流程
  }
}

function log(level, message, meta = {}) {
  if (LOG_LEVELS[level] < currentLevel) return;

  const consoleLine = formatConsole(level, message, meta);
  const fileLine = formatFile(level, message, meta);

  // 控制台输出
  if (level === "error") {
    process.stderr.write(consoleLine + "\n");
  } else {
    process.stdout.write(consoleLine + "\n");
  }

  // 文件写入（异步，不阻塞）
  setImmediate(() => writeToFile(level, fileLine));
}

const logger = {
  debug: (msg, meta) => log("debug", msg, meta),
  info: (msg, meta) => log("info", msg, meta),
  warn: (msg, meta) => log("warn", msg, meta),
  error: (msg, meta) => log("error", msg, meta),
  setLevel: (lvl) => { currentLevel = LOG_LEVELS[lvl] ?? LOG_LEVELS.info; },
};

module.exports = { logger };
