/**
 * middleware/tracing.js — 请求追踪中间件
 *
 * 为每个 HTTP 请求分配唯一 traceId，贯穿整个请求生命周期。
 * traceId 通过 x-trace-id 响应头返回给客户端，便于端到端追踪。
 */

const crypto = require("crypto");
const { logger } = require("../logger");
const { metrics } = require("../metrics");

/**
 * Express 中间件：请求追踪
 * - 生成/继承 traceId
 * - 注入 req.traceId 供下游模块使用
 * - 记录请求开始和完成日志
 */
function tracingMiddleware(req, res, next) {
  // 继承上游 traceId 或生成新的
  const traceId = req.headers["x-trace-id"] || crypto.randomUUID();
  req.traceId = traceId;
  res.setHeader("x-trace-id", traceId);

  const startTime = Date.now();
  const method = req.method;
  const url = req.originalUrl || req.url;

  metrics.recordHTTPRequest();

  logger.info(`${method} ${url}`, {
    module: "http",
    traceId,
    ip: req.ip || req.socket?.remoteAddress,
  });

  // 响应完成时记录
  res.on("finish", () => {
    const latency = Date.now() - startTime;
    const level = res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info";
    logger[level](`${method} ${url} → ${res.statusCode}`, {
      module: "http",
      traceId,
      latency,
      statusCode: res.statusCode,
      contentLength: res.getHeader("content-length"),
    });
  });

  next();
}

module.exports = { tracingMiddleware };
