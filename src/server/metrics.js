/**
 * metrics.js — 系统指标收集器
 *
 * 收集 LLM 调用、API 调用、用户交互等核心指标，
 * 通过 GET /api/metrics 暴露 JSON 快照。
 */

const { logger } = require("./logger");

const BOOT_TIME = Date.now();

class MetricsCollector {
  constructor() {
    this.counters = new Map();    // 计数器: "llm.calls.total" → 42
    this.histograms = new Map();  // 直方图: "llm.latency" → [1234, 567, ...]
    this._initDefaults();
  }

  _initDefaults() {
    // 预注册计数器，确保即使为 0 也会出现在快照中
    const defaults = [
      "llm.calls.total", "llm.calls.success", "llm.calls.failure",
      "api.ncm.calls", "api.ncm.errors",
      "api.weather.calls", "api.weather.errors",
      "api.tts.calls", "api.tts.errors",
      "http.requests.total",
      "user.interactions", "user.feedbacks",
    ];
    for (const name of defaults) {
      this.counters.set(name, 0);
    }
  }

  // ---- 计数器 ----

  increment(name, delta = 1) {
    const current = this.counters.get(name) || 0;
    this.counters.set(name, current + delta);
  }

  // ---- 直方图 ----

  recordLatency(name, value) {
    if (!this.histograms.has(name)) this.histograms.set(name, []);
    const arr = this.histograms.get(name);
    arr.push(value);
    // 最多保留 1000 个样本
    if (arr.length > 1000) arr.shift();
  }

  // ---- 高层记录方法 ----

  recordLLMCall({ latency, tokens, success, model }) {
    this.increment("llm.calls.total");
    this.increment(success ? "llm.calls.success" : "llm.calls.failure");
    this.recordLatency("llm.latency", latency);
    if (tokens) {
      this.increment("llm.tokens.prompt", tokens.prompt_tokens || 0);
      this.increment("llm.tokens.completion", tokens.completion_tokens || 0);
    }
    if (model) {
      const key = `llm.model.${model.replace(/[^a-zA-Z0-9-]/g, "_")}`;
      this.increment(key);
    }
  }

  recordAPICall(service, latency, success) {
    this.increment(`api.${service}.calls`);
    if (!success) this.increment(`api.${service}.errors`);
    this.recordLatency(`api.${service}.latency`, latency);
  }

  recordHTTPRequest() {
    this.increment("http.requests.total");
  }

  recordUserInteraction() {
    this.increment("user.interactions");
  }

  recordFeedback(rating) {
    this.increment("user.feedbacks");
    this.increment(`user.feedbacks.${rating}`);
  }

  // ---- 统计计算 ----

  _percentile(arr, p) {
    if (!arr || arr.length === 0) return 0;
    const sorted = [...arr].sort((a, b) => a - b);
    const idx = Math.ceil((p / 100) * sorted.length) - 1;
    return sorted[Math.max(0, idx)];
  }

  _histogramStats(arr) {
    if (!arr || arr.length === 0) return { count: 0, avg: 0, p50: 0, p95: 0, p99: 0, min: 0, max: 0 };
    const sum = arr.reduce((a, b) => a + b, 0);
    return {
      count: arr.length,
      avg: Math.round(sum / arr.length),
      p50: this._percentile(arr, 50),
      p95: this._percentile(arr, 95),
      p99: this._percentile(arr, 99),
      min: Math.min(...arr),
      max: Math.max(...arr),
    };
  }

  // ---- 快照 ----

  getSnapshot() {
    const uptime = Math.floor((Date.now() - BOOT_TIME) / 1000);
    const histograms = {};
    for (const [name, values] of this.histograms) {
      histograms[name] = this._histogramStats(values);
    }

    return {
      uptime,
      uptimeDisplay: `${Math.floor(uptime / 3600)}h ${Math.floor((uptime % 3600) / 60)}m ${uptime % 60}s`,
      bootTime: new Date(BOOT_TIME).toISOString(),
      counters: Object.fromEntries(this.counters),
      histograms,
    };
  }

  // 控制台摘要（每小时自动输出）
  logSummary() {
    const snap = this.getSnapshot();
    logger.info("系统指标摘要", {
      module: "metrics",
      uptime: snap.uptimeDisplay,
      llmCalls: snap.counters["llm.calls.total"] || 0,
      llmSuccessRate: snap.counters["llm.calls.total"]
        ? ((snap.counters["llm.calls.success"] || 0) / snap.counters["llm.calls.total"] * 100).toFixed(1) + "%"
        : "N/A",
      llmAvgLatency: snap.histograms["llm.latency"]?.avg || 0,
      httpRequests: snap.counters["http.requests.total"] || 0,
      userInteractions: snap.counters["user.interactions"] || 0,
    });
  }
}

// 单例
const metrics = new MetricsCollector();

// 每小时输出一次摘要
setInterval(() => {
  try { metrics.logSummary(); } catch (_) { /* 静默 */ }
}, 3600000);

module.exports = { metrics };
