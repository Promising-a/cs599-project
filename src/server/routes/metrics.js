/**
 * routes/metrics.js — GET /api/metrics
 *
 * 返回系统运行指标 JSON 快照，供监控和评估使用。
 */

const { metrics } = require("../metrics");

function handleMetrics(req, res) {
  const snapshot = metrics.getSnapshot();
  res.json(snapshot);
}

module.exports = handleMetrics;
