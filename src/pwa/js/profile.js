/**
 * 品味视图
 * 加载用户音乐偏好（从 /api/taste）并渲染
 */

async function loadProfile() {
  try {
    const [tasteRes, planRes] = await Promise.all([
      fetch("/api/taste"),
      fetch("/api/plan/today"),
    ]);

    const taste = await tasteRes.json();
    const plan = await planRes.json();

    renderTasteCard(taste);
    renderHistory(plan);
  } catch (e) {
    console.error("[profile] 加载失败:", e);
    const card = document.getElementById("tasteCard");
    if (card) {
      card.innerHTML =
        '<div class="loading">加载失败，请刷新重试</div>';
    }
  }
}

function renderTasteCard(taste) {
  const card = document.getElementById("tasteCard");
  if (!card) return;

  // ── 流派标签 ──
  const genreTags = (taste.top_genres || [])
    .map((g) => `<span class="tag">🎵 ${g}</span>`)
    .join("");

  // ── 流派分布条 ──
  let genreBars = "";
  if (taste.genre_distribution && taste.genre_distribution.length > 0) {
    genreBars = `
      <h3>📊 流派分布</h3>
      <div class="genre-bars">
        ${taste.genre_distribution
          .map(
            (g) => `
          <div class="genre-bar-row">
            <span class="genre-bar-label">${g.genre}</span>
            <div class="genre-bar-track">
              <div class="genre-bar-fill" style="width:${g.percentage}%"></div>
            </div>
            <span class="genre-bar-pct">${g.percentage}%</span>
          </div>`
          )
          .join("")}
      </div>`;
  }

  // ── 艺人标签（带频次）──
  const artistTags = (taste.top_artists || [])
    .slice(0, 12)
    .map((a) => `<span class="tag">🎤 ${a}</span>`)
    .join("");

  // ── 情绪匹配规则 ──
  const moodRules = Object.entries(taste.mood_rules || {})
    .map(
      ([mood, genre]) =>
        `<div class="queue-item"><span>${mood}</span><span>→ ${genre}</span></div>`
    )
    .join("");

  // ── 数据来源 ──
  const dataSource = taste.data_source
    ? `<div class="data-source">📋 ${taste.data_source}</div>`
    : "";

  card.innerHTML = `
    ${dataSource}
    <h3>🎵 喜爱流派</h3>
    <div class="tag-list">${genreTags || '<span class="tag">加载中...</span>'}</div>
    ${genreBars}
    <h3>🎤 最爱艺人</h3>
    <div class="tag-list">${artistTags || '<span class="tag">加载中...</span>'}</div>
    ${
      moodRules
        ? `<h3>😊 情绪匹配</h3><div class="mood-rules">${moodRules}</div>`
        : ""
    }
  `;
}

function renderHistory(plan) {
  const list = document.getElementById("historyList");
  if (!list) return;

  if (!plan.plans || plan.plans.length === 0) {
    list.innerHTML = '<div class="loading">今日暂无播放规划</div>';
    return;
  }

  list.innerHTML = plan.plans
    .map(
      (p) => `
    <div class="history-item">
      <div>
        <strong>${p.time || ""}</strong> ${p.theme || p.type || ""}
      </div>
      <div style="color:var(--text-secondary);font-size:0.8rem">
        ${(p.songs || []).length} 首
      </div>
    </div>`
    )
    .join("");
}

// 切换到此视图时加载
document.addEventListener("viewChange", (e) => {
  if (e.detail === "profile") {
    loadProfile();
  }
});

window.AIaudioProfile = { loadProfile };
