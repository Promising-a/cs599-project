/**
 * tests/benchmark/runner.js — Benchmark 运行器
 *
 * 使用方法：
 *   1. 先启动服务器: npm start
 *   2. 运行评估:   node tests/benchmark/runner.js
 *
 * 会对每个用例调 POST /api/chat，然后根据 expected 字段做多维校验。
 * 输出控制台报告 + benchmark-results.json。
 */

const { CASES } = require("./cases");

const BASE_URL = process.env.BENCHMARK_URL || "http://localhost:8080";
const TIMEOUT_MS = parseInt(process.env.BENCHMARK_TIMEOUT || "30000", 10);
const DELAY_BETWEEN_MS = 500; // 请求间隔，避免打爆 API

// ---- 工具函数 ----

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 发送单个测试请求
 */
async function sendChatRequest(message) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const res = await fetch(`${BASE_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return { _error: true, _status: res.status, _body: text.slice(0, 200) };
    }
    return res.json();
  } catch (err) {
    clearTimeout(timer);
    return { _error: true, _status: 0, _body: err.message };
  }
}

/**
 * 评估单个用例
 */
function evaluateCase(testCase, response) {
  const result = {
    id: testCase.id,
    category: testCase.category,
    description: testCase.description,
    message: testCase.message.slice(0, 80),
    passed: true,
    checks: {},
  };

  const expected = testCase.expected;

  // 特殊：期望错误
  if (expected.error) {
    result.checks.error = response._error === true;
    if (!result.checks.error) result.passed = false;
    return result;
  }

  // 有错误但没期望
  if (response._error) {
    result.passed = false;
    result.checks.error = false;
    result._errorBody = response._body;
    return result;
  }

  // 有响应
  if (expected.hasResponse !== undefined) {
    result.checks.hasResponse = !response._error;
    if (!result.checks.hasResponse) result.passed = false;
  }

  // intent 校验
  if (expected.intent) {
    result.checks.intent = response.intent === expected.intent;
    if (!result.checks.intent) {
      result.passed = false;
      result._gotIntent = response.intent;
    }
  }

  // hasPlay 校验
  if (expected.hasPlay !== undefined) {
    const hasActual = Array.isArray(response.play) && response.play.length > 0;
    result.checks.hasPlay = hasActual === expected.hasPlay;
    if (!result.checks.hasPlay) result.passed = false;
  }

  // 歌手匹配
  if (expected.matchArtist && Array.isArray(response.play)) {
    const artist = expected.matchArtist.toLowerCase();
    result.checks.matchArtist = response.play.some(
      (s) => s.artist && String(s.artist).toLowerCase().includes(artist)
    );
    if (!result.checks.matchArtist) result.passed = false;
  }

  // 歌名匹配
  if (expected.matchName && Array.isArray(response.play)) {
    const name = expected.matchName.toLowerCase();
    result.checks.matchName = response.play.some(
      (s) => s.name && String(s.name).toLowerCase().includes(name)
    );
    if (!result.checks.matchName) result.passed = false;
  }

  // 风格匹配（宽松检测：say 或 reason 中包含风格词）
  if (expected.matchGenre) {
    const genre = expected.matchGenre;
    const text = `${response.say || ""} ${response.reason || ""}`;
    result.checks.matchGenre = text.includes(genre);
    if (!result.checks.matchGenre) result.passed = false;
  }

  // 最少歌曲数
  if (expected.minSongs && Array.isArray(response.play)) {
    result.checks.minSongs = response.play.length >= expected.minSongs;
    result._playCount = response.play.length;
    if (!result.checks.minSongs) result.passed = false;
  }

  // 同一艺人最多 N 首
  if (expected.maxSameArtist && Array.isArray(response.play)) {
    const artistCounts = {};
    for (const s of response.play) {
      if (s.artist) {
        const a = String(s.artist).toLowerCase();
        artistCounts[a] = (artistCounts[a] || 0) + 1;
      }
    }
    const maxCount = Math.max(...Object.values(artistCounts), 0);
    result.checks.maxSameArtist = maxCount <= expected.maxSameArtist;
    result._maxSameArtist = maxCount;
    if (!result.checks.maxSameArtist) result.passed = false;
  }

  return result;
}

// ---- 主流程 ----

async function main() {
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log("  AIaudio Benchmark 评估");
  console.log(`  目标: ${BASE_URL}`);
  console.log(`  用例数: ${CASES.length}`);
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n");

  // 检查服务器可达性
  console.log("[1/3] 检查服务器连接...");
  try {
    const health = await (await fetch(`${BASE_URL}/api/health`)).json();
    console.log(`  ✓ 服务器在线 (${health.time})\n`);
  } catch {
    console.error("  ✗ 无法连接服务器！请先运行 npm start");
    console.error(`    目标: ${BASE_URL}/api/health`);
    process.exit(1);
  }

  // 运行所有用例
  console.log("[2/3] 运行评估用例...\n");

  const results = [];
  const startTime = Date.now();

  for (let i = 0; i < CASES.length; i++) {
    const tc = CASES[i];
    process.stdout.write(`  [${String(i + 1).padStart(2)}/${CASES.length}] ${tc.id}: ${tc.description.slice(0, 50)}... `);

    try {
      const response = await sendChatRequest(tc.message);
      const evalResult = evaluateCase(tc, response);
      results.push(evalResult);

      const icon = evalResult.passed ? "✓" : "✗";
      console.log(icon);
    } catch (err) {
      results.push({
        id: tc.id,
        category: tc.category,
        description: tc.description,
        passed: false,
        checks: { exception: false },
        _errorBody: err.message,
      });
      console.log("✗ (异常)");
    }

    if (i < CASES.length - 1) {
      await sleep(DELAY_BETWEEN_MS);
    }
  }

  const totalTime = Date.now() - startTime;

  // 生成报告
  console.log("\n[3/3] 生成报告...\n");

  const passed = results.filter((r) => r.passed);
  const failed = results.filter((r) => !r.passed);
  const byCategory = {};
  for (const r of results) {
    if (!byCategory[r.category]) byCategory[r.category] = { total: 0, passed: 0 };
    byCategory[r.category].total++;
    if (r.passed) byCategory[r.category].passed++;
  }

  const report = {
    summary: {
      total: results.length,
      passed: passed.length,
      failed: failed.length,
      passRate: ((passed.length / results.length) * 100).toFixed(1) + "%",
      totalTimeMs: totalTime,
      avgTimeMs: Math.round(totalTime / results.length),
    },
    byCategory,
    details: results,
  };

  // 控制台输出
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log("  Benchmark 评估结果");
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log(`  总计: ${report.summary.total} | 通过: ${report.summary.passed} | 失败: ${report.summary.failed}`);
  console.log(`  通过率: ${report.summary.passRate}`);
  console.log(`  总耗时: ${(totalTime / 1000).toFixed(1)}s`);
  console.log("");

  // 分类统计
  for (const [cat, stats] of Object.entries(byCategory)) {
    const pct = ((stats.passed / stats.total) * 100).toFixed(0);
    const bar = "█".repeat(Math.round(stats.passed / stats.total * 10)) +
                "░".repeat(10 - Math.round(stats.passed / stats.total * 10));
    console.log(`  ${cat.padEnd(10)} ${bar} ${stats.passed}/${stats.total} (${pct}%)`);
  }
  console.log("");

  // 失败详情
  if (failed.length > 0) {
    console.log("━━━ 失败用例详情 ━━━");
    for (const f of failed) {
      console.log(`  ✗ [${f.id}] ${f.description}`);
      console.log(`     消息: ${f.message}`);
      if (f._gotIntent) console.log(`     期望 intent: (见预期) — 实际: ${f._gotIntent}`);
      if (f._playCount !== undefined) console.log(`     实际歌曲数: ${f._playCount}`);
      if (f._errorBody) console.log(`     错误: ${f._errorBody}`);
    }
    console.log("");
  }

  // 保存 JSON
  const fs = require("fs");
  const outPath = require("path").join(__dirname, "..", "..", "benchmark-results.json");
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
  console.log(`  报告已保存: benchmark-results.json\n`);

  // 生成 Markdown 报告
  const mdPath = require("path").join(__dirname, "..", "..", "benchmark-report.md");
  const md = generateMarkdownReport(report);
  fs.writeFileSync(mdPath, md);
  console.log(`  Markdown 报告: benchmark-report.md\n`);

  process.exit(failed.length > 0 ? 1 : 0);
}

function generateMarkdownReport(report) {
  const lines = [
    "# AIaudio Benchmark 评估报告",
    "",
    `> 生成时间: ${new Date().toISOString()}`,
    `> 测试用例: ${report.summary.total} | 通过: ${report.summary.passed} | 失败: ${report.summary.failed}`,
    "",
    "## 总体结果",
    "",
    `| 指标 | 值 |`,
    `|------|-----|`,
    `| 总用例 | ${report.summary.total} |`,
    `| 通过 | ${report.summary.passed} |`,
    `| 失败 | ${report.summary.failed} |`,
    `| 通过率 | ${report.summary.passRate} |`,
    `| 总耗时 | ${(report.summary.totalTimeMs / 1000).toFixed(1)}s |`,
    "",
    "## 分类统计",
    "",
    "| 分类 | 通过 | 总数 | 通过率 |",
    "|------|------|------|--------|",
  ];

  for (const [cat, stats] of Object.entries(report.byCategory)) {
    const pct = ((stats.passed / stats.total) * 100).toFixed(0) + "%";
    lines.push(`| ${cat} | ${stats.passed} | ${stats.total} | ${pct} |`);
  }

  lines.push("", "## 详细结果", "");
  lines.push("| 用例 | 分类 | 描述 | 结果 |");
  lines.push("|------|------|------|------|");
  for (const r of report.details) {
    const icon = r.passed ? "✅" : "❌";
    lines.push(`| ${r.id} | ${r.category} | ${r.description} | ${icon} |`);
  }

  return lines.join("\n");
}

main().catch((err) => {
  console.error("Benchmark 运行异常:", err);
  process.exit(2);
});
