/**
 * agents/music-curator.js — 音乐策展 Agent
 *
 * 职责：接收搜索偏好 → 搜索网易云 → 候选打分 → 去重 → 返回精选列表
 * 封装 ncm.js 的搜索、URL 补充、歌词获取等能力。
 */

const { BaseAgent } = require("./base-agent");
const ncm = require("../services/ncm");
const state = require("../state");

class MusicCuratorAgent extends BaseAgent {
  constructor() {
    super("MusicCurator");
  }

  /**
   * 执行音乐策展
   * @param {Object} context
   * @param {Object} context.preferences - { artist?, genre?, mood?, keyword? }
   * @param {number} context.limit - 返回歌曲数量（默认 5）
   * @returns {Promise<Object>} { candidates: [], searchLog: [] }
   */
  async run(context) {
    const { preferences = {}, limit = 5 } = context;
    this.log("info", `策展开始 — 偏好: ${JSON.stringify(preferences)}`);

    const startTime = Date.now();

    try {
      let candidates = [];

      if (preferences.artist) {
        // 歌手搜索：搜索歌手名，获取其热门曲目
        candidates = await this._searchByArtist(preferences.artist, limit);
      } else if (preferences.genre) {
        // 风格搜索
        candidates = await this._searchByGenre(preferences.genre, limit);
      } else if (preferences.keyword) {
        // 关键词搜索
        candidates = await this._searchByKeyword(preferences.keyword, limit);
      } else {
        // ★ 探索模式：无明确偏好 → 基于近期播放/环境做泛化推荐
        candidates = await this._explore(limit);
      }

      // 去重：排除最近播放
      candidates = this._dedupRecent(candidates);

      // 打分排序
      candidates = this._scoreAndRank(candidates);

      // 补充音频 URL
      const enriched = await this._enrich(candidates);

      const latency = Date.now() - startTime;
      this.metrics.recordAPICall("ncm", latency, true);
      this.log("info", `策展完成 — ${enriched.length} 首候选曲目`, { latency });

      return {
        candidates: enriched,
        searchLog: preferences,
      };
    } catch (err) {
      this.log("error", `策展失败: ${err.message}`);
      this.metrics.recordAPICall("ncm", Date.now() - startTime, false);
      return { candidates: [], searchLog: { error: err.message } };
    }
  }

  /**
   * 通过歌手名搜索
   */
  async _searchByArtist(artist, limit) {
    this.log("info", `搜索歌手: ${artist}`);
    // 直接搜歌手名，获取代表作
    const results = await ncm.search(artist, Math.max(limit * 2, 10));
    // 过滤：优先保留歌手名匹配的结果
    const keyword = artist.toLowerCase();
    const matched = results.filter(
      (s) => s.artist && String(s.artist).toLowerCase().includes(keyword)
    );
    // 如果精确匹配太少，补充其他结果
    const candidates = matched.length >= limit
      ? matched
      : [...matched, ...results.filter((s) => !matched.includes(s))];
    return candidates.slice(0, limit);
  }

  /**
   * 通过风格/流派搜索
   */
  async _searchByGenre(genre, limit) {
    this.log("info", `搜索风格: ${genre}`);
    const results = await ncm.search(genre, Math.max(limit * 2, 10));
    return results.slice(0, limit);
  }

  /**
   * 通过关键词搜索
   */
  async _searchByKeyword(keyword, limit) {
    this.log("info", `搜索关键词: ${keyword}`);
    const results = await ncm.search(keyword, Math.max(limit, 5));
    return results.slice(0, limit);
  }

  /**
   * 探索模式：无明确偏好时，基于用户常听艺人做泛化推荐
   */
  async _explore(limit) {
    this.log("info", "探索模式 — 基于历史做泛化推荐");
    // 获取最近播放中频次最高的艺人
    const recentPlays = state.getRecentPlays(30);
    const artistCount = {};
    for (const p of recentPlays) {
      if (p.artist) {
        artistCount[p.artist] = (artistCount[p.artist] || 0) + 1;
      }
    }
    const topArtists = Object.entries(artistCount)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([name]) => name);

    if (topArtists.length > 0) {
      // 从常听艺人中随机选一个做推荐
      const artist = topArtists[Math.floor(Math.random() * topArtists.length)];
      const results = await ncm.search(artist, limit);
      return results.slice(0, limit);
    }
    return [];
  }

  /**
   * 去重：排除最近 24 小时播放
   */
  _dedupRecent(candidates) {
    const recentPlays = state.getRecentPlays(50);
    const recentIds = new Set(
      recentPlays.map((p) => p.id).filter(Boolean)
    );
    const recentNames = new Set(
      recentPlays.map((p) => ncm.normalizeText(p.name || ""))
    );

    const deduped = candidates.filter((s) => {
      if (s.id && recentIds.has(s.id)) return false;
      if (recentNames.has(ncm.normalizeText(s.name))) return false;
      return true;
    });

    if (deduped.length < candidates.length) {
      this.log("info", `去重: ${candidates.length} → ${deduped.length}（排除 ${candidates.length - deduped.length} 首已播）`);
    }
    return deduped;
  }

  /**
   * 打分排序：使用 ncm.scoreCandidate
   */
  _scoreAndRank(candidates) {
    if (candidates.length === 0) return candidates;
    const scored = candidates.map((s) => ({
      ...s,
      _score: ncm.scoreCandidate ? ncm.scoreCandidate(s) : 0,
    }));
    scored.sort((a, b) => (b._score || 0) - (a._score || 0));
    return scored;
  }

  /**
   * 补充音频 URL + 封面 + 歌词
   */
  async _enrich(candidates) {
    if (candidates.length === 0) return [];
    try {
      return await ncm.enrichWithUrls(candidates);
    } catch (err) {
      this.log("warn", `URL 补充失败: ${err.message}`);
      return candidates.map((s) => ({ ...s, url: null, lyric: null }));
    }
  }
}

module.exports = { MusicCuratorAgent };
