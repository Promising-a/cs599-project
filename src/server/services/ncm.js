/**
 * services/ncm.js — 网易云音乐 API 封装（增强版）
 *
 * 关键点：
 *   1. 文本归一化匹配器 —— 避免 "安静 (Live版)" 与 "安静" 被误判为两首歌
 *   2. 多候选搜索 (limit=5) + 综合打分
 *   3. 批量 song_url (ids=1,2,3) 避免单次请求一首一首排队
 *   4. 候选间 URL 兜底 —— 首选若 url=null，自动尝试第 2/3 条
 *   5. 回写 `_matchInfo` 供调用方判断是否换了版本/是否为精确匹配
 *   6. ★ Cookie 认证 —— 通过 NCM_COOKIE 环境变量传递登录态，解锁 VIP/付费歌曲
 *   7. ★ 多音质回退 —— standard → lower，最大化免费可播 URL
 *
 * 环境变量：
 *   NCM_COOKIE — 网易云音乐登录 Cookie（从浏览器获取 MUSIC_U 值）
 *                获取方式: 登录 music.163.com → F12 → Application → Cookies → MUSIC_U
 *
 * 音质策略：
 *   song_url 使用 level: "standard"（128kbps，免登录可播）
 *   若 standard 返回 null 且未登录，尝试 level: "lower" 兜底
 *
 * VIP 歌曲策略：
 *   打分阶段：fee > 0 的歌曲 score × 0.5（惩罚但不排除）
 *   选歌阶段：优先选 fee=0 的免费候选，VIP 候选仅作最后兜底
 */

require("dotenv").config({ path: require("path").join(__dirname, "..", "..", ".env") });

let NCM_COOKIE_RAW = process.env.NCM_COOKIE || "";
// ★ 自动修正：如果 Cookie 缺少 MUSIC_U= 前缀，自动补上
//   用户可能只粘贴了 token 值而忘记加前缀
let NCM_COOKIE = NCM_COOKIE_RAW;
if (NCM_COOKIE_RAW && !/^MUSIC_U=/i.test(NCM_COOKIE_RAW) && !/^\s*MUSIC_U=/i.test(NCM_COOKIE_RAW)) {
  NCM_COOKIE = "MUSIC_U=" + NCM_COOKIE_RAW;
  console.log("[ncm] ⚠️  检测到 NCM_COOKIE 缺少 MUSIC_U= 前缀，已自动补充");
}
const SONG_LEVEL = process.env.NCM_SONG_LEVEL || "standard"; // standard=128kbps(免费可播), higher=192kbps, exhigh=320kbps(VIP)

let ncm = null;

// Cookie 是否已通过登录态验证（延迟验证，首次 API 调用时判断）
let _cookieVerified = false;
let _cookieIsValid = false;

async function getNCM() {
  if (!ncm) {
    try {
      ncm = require("NeteaseCloudMusicApi");
      if (NCM_COOKIE) {
        console.log("[ncm] ✅ 已加载网易云 Cookie (长度=" + NCM_COOKIE.length + ")，待首次 API 调用验证...");
      } else {
        console.log("[ncm] ⚠️  未配置 NCM_COOKIE，VIP 歌曲将无法获取完整音频（只能试听 30 秒）");
        console.log("[ncm]    获取方式: 登录 music.163.com → F12 → Application → Cookies → 复制 MUSIC_U 的值");
        console.log("[ncm]    注意：需要复制的是 MUSIC_U 的值（一长串字母数字），不是整个 Cookie");
      }
    } catch (e) {
      console.error("[ncm] NeteaseCloudMusicApi 未安装，使用模拟模式");
      ncm = null;
    }
  }
  return ncm;
}

// ===========================================================================
// 1. 文本归一化 —— 去除 Live/Remix/Acoustic/伴奏/各种括号，统一小写去空格
// ===========================================================================

const VERSION_SUFFIX_REGEX = /[\s\-\(\[\{（【〔（_](live|remix|acoustic|inst(?:rumental)?|version|ver|伴奏|不插电|纯音乐|现场|演唱会|电台版|demo|cover|翻唱|钢琴版|吉他版|钢琴独奏|solo|bootleg|remaster|remastered|edit|mix|ost|theme|主题曲|插曲|片尾曲|片头曲)\b.*$/gi;

const PUNCTUATION_REGEX = /[《》「」""''""（）()【】\[\]、，。！？·.,!?~·\-\/\\_"'`]/g;

function normalizeText(s) {
  if (!s) return "";
  return String(s)
    .toLowerCase()
    .replace(VERSION_SUFFIX_REGEX, "")      // 先剥掉各种 "版本" 后缀
    .replace(PUNCTUATION_REGEX, "")         // 再去标点
    .replace(/\s+/g, "")                    // 去空格
    .trim();
}

function splitArtists(artistStr) {
  if (!artistStr) return [];
  // 常见分隔: / & , 、 空格 + × x feat featuring ...
  return String(artistStr)
    .split(/[\/,，、&+]|\s+(?:feat(?:uring)?|feat\.?|ft\.?|x|×|vs\.?|vs)\s+|\s+&\s+/gi)
    .map((s) => normalizeText(s))
    .filter(Boolean);
}

/**
 * 给候选歌曲打分 (0~1) —— 原版优先策略
 * @param {object} target   — {name, artist} 目标（LLM 说的歌名）
 * @param {object} candidate — {name, artist} 搜索结果
 * @returns {{score: number, isExact: boolean, versionDiff: boolean, isCover: boolean, artistDiff: boolean}}
 */
function scoreCandidate(target, candidate) {
  const tName = normalizeText(target.name);
  const cName = normalizeText(candidate.name);
  const tArtists = splitArtists(target.artist);
  const candArtistsRaw = splitArtists(candidate.artist);

  // ====== 1. 艺人过滤：检测 "周杰伦-" / "HF薛之谦" 这种"非原版艺人" ======
  //
  // 检测逻辑：
  //   (a) 艺人名字以 "目标艺人名 + '-' 结尾 → 典型伪原版（如 "周杰伦-"）
  //   (b) 艺人名字中含有 'HF' / 'kln' / 'montagem' / '街道办GDC' 这类明显不是原唱的
  //   (c) 艺人名字中不含有任何一个目标艺人的名字 → 完全不对
  const COVER_MARKERS = /(^|[-\/&,\s])hf[-_\s]|[a-z]{3,}[0-9]+|montagem|街道办|不插电|钢琴版|钢琴独奏|live\s*版|翻\s*唱|翻唱\s*版|cove?r|抖音|remix|acoustic|女生版|男生版|dj版|慢摇|舞曲|混音|加速版|降速版|变速|循环|高潮/i;
  let realArtistsFound = 0;
  let coverArtistsFound = 0;

  // 原始（未归一化）艺人名，用于检测 "周杰伦-" 这类结构性翻唱标记
  const candArtistsRawForCover = String(candidate.artist || "")
    .split(/[\/,，、&]/gi)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  for (let idx = 0; idx < candArtistsRaw.length; idx++) {
    const ca = candArtistsRaw[idx];                           // 归一化后，用于匹配
    const caRaw = candArtistsRawForCover[idx] || "";           // 原始字符串，用于结构性检测
    const isCover =
      COVER_MARKERS.test(caRaw) ||                            // 原始检查（捕获 "周杰伦-" 等未被归一化抹掉的模式）
      COVER_MARKERS.test(ca) ||                               // 归一化后检查
      tArtists.some((ta) => caRaw.startsWith(ta + "-") || caRaw.startsWith(ta + ".")) || // 结构性：原始字符串 "周杰伦-" / "周杰伦."
      caRaw.length > 20;                                      // 过长的艺术家名也疑似合成串

    if (isCover) {
      coverArtistsFound++;
      continue;
    }
    // 检查是否真正包含目标艺人（必须是主要艺人，不能是 "-" 拼接的）
    const matchedTarget = tArtists.some((ta) => ca === ta || ca.includes(ta) || ta.includes(ca));
    if (matchedTarget) realArtistsFound++;
  }

  let isCover = coverArtistsFound > 0 && realArtistsFound === 0; // 全是翻唱艺人 → 标为翻唱
  const hasOriginalArtist = realArtistsFound > 0;

  // --- 歌名 ---
  let nameScore = 0;
  if (tName === cName) {
    nameScore = 1.0;
  } else if (tName && cName && (cName.includes(tName) || tName.includes(cName))) {
    nameScore = 0.75;
  } else if (tName && cName) {
    const dist = levenshtein(tName, cName);
    const maxLen = Math.max(tName.length, cName.length);
    nameScore = maxLen > 0 ? 1 - dist / maxLen : 0;
  }

  // --- 艺人（原版优先）---
  let artistScore = 0;
  if (tArtists.length === 0) {
    artistScore = 0.3;
  } else if (hasOriginalArtist && !isCover) {
    artistScore = 1.0;  // 找到真正的艺人，且不是纯翻唱组合
  } else if (hasOriginalArtist && isCover) {
    artistScore = 0.6;  // 有目标艺人但同时带 "翻唱标签"
  } else {
    artistScore = 0.0;
  }

  // ★ 跨艺人翻唱检测：艺人完全不匹配 + 歌名高度匹配 = 他人翻唱
  //   例："稻香 - 沈幼楚" vs 目标 "稻香 - 周杰伦"
  //   艺人 0 分 + 歌名 >= 0.75 → 几乎可以肯定是别人翻唱
  if (!isCover && artistScore === 0 && nameScore >= 0.75 && tArtists.length > 0) {
    isCover = true;
  }

  // --- 版本差异检测 ---
  const rawLowerTarget = String(target.name || "").toLowerCase();
  const rawLowerCand = String(candidate.name || "").toLowerCase();
  const hasVersionWord = (s) => /\b(live|remix|acoustic|inst(?:rumental)?|demo|cover|伴奏|现场|演唱会|电台版|不插电|纯音乐|钢琴版|solo|remaster|柔情版|伤感版|治愈版|正式版|全新版)\b/i.test(s);
  const versionDiff = !hasVersionWord(rawLowerTarget) && hasVersionWord(rawLowerCand);

  // --- 汇总打分 ---
  // 原版优先策略：isCover 强惩罚；versionDiff 次惩罚
  let score = nameScore * 0.6 + artistScore * 0.4;

  // ★ 伪原版欺诈（艺人名含 "-" 或 "." 后缀拼接）：直接降至接近 0
  //   例："周杰伦-/A-LNK"、"周杰伦./INKK" —— 这些是 AI 拼凑版，决不可播放
  const isFakeOriginal = candArtistsRawForCover.some((raw) => {
    // 检测 "艺人名-" 或 "艺人名." 后跟随机字符的模式
    return /^.+[-\.\/][a-z0-9]{2,}$/i.test(raw) && raw.length < 30;
  }) && !hasOriginalArtist;
  if (isFakeOriginal) {
    score *= 0.01; // 几乎归零，不会在任何优先级中被选中
  }

  if (isCover) score *= 0.3;      // 翻唱版 —— 降到 30%（加强惩罚，原为 0.4）
  if (versionDiff && !isCover) score *= 0.85; // 仅是版本差异 —— 轻度惩罚
  // VIP/付费歌曲预惩罚：fee > 0 的歌曲 song_url 大概率返回 null
  // 降分但不排除 —— 若免费候选都无 URL，VIP 候选仍可在低优先级被选中
  if (typeof candidate.fee === "number" && candidate.fee > 0) {
    score *= 0.5;
  }

  // ★ 如果原版艺人不存在于候选艺人中，且歌名也不是 100% 精确 → 额外惩罚
  //   避免 "晴天 - 周杰伦" 匹配到 "晴天 - 周杰伦-/A-LNK"（艺人名包含但不精确）
  if (!hasOriginalArtist && tArtists.length > 0 && nameScore < 1.0) {
    score *= 0.5;
  }

  const isExact = nameScore === 1.0 && hasOriginalArtist && !isCover && !versionDiff;

  return { score, isExact, versionDiff, isCover, artistScore, nameScore, isFakeOriginal };
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = a[i - 1] === b[j - 1]
        ? dp[i - 1][j - 1]
        : 1 + Math.min(dp[i - 1][j - 1], dp[i - 1][j], dp[i][j - 1]);
    }
  }
  return dp[a.length][b.length];
}

// ===========================================================================
// 2. 搜索
// ===========================================================================

async function search(keyword, limit = 10) {
  try {
    const api = await getNCM();
    if (!api) return mockSearch(keyword, limit);

    const params = { keywords: keyword, limit, type: 1 };
    if (NCM_COOKIE) params.cookie = NCM_COOKIE;

    const result = await api.search(params);
    const songs = (result.body?.result?.songs || []).map((s) => ({
      id: s.id,
      name: s.name,
      artist: (s.artists || []).map((a) => a.name).join("/"),
      album: s.album?.name || "",
      picUrl: s.album?.picUrl || s.picUrl || null,   // 专辑封面
      duration: s.duration,
      fee: typeof s.fee === "number" ? s.fee : null,   // 0=免费 1=VIP 4=付费专辑
    }));
    return songs;
  } catch (e) {
    console.error("[ncm] search 失败:", e.message);
    return [];
  }
}

// ===========================================================================
// 3. 批量 song_url  —— ids=123,456,789 一次拿齐
// ===========================================================================

async function songUrlBatch(ids) {
  if (!ids || ids.length === 0) return {};
  const idStr = Array.from(new Set(ids.map((id) => String(id).trim()).filter(Boolean))).join(",");
  if (!idStr) return {};

  try {
    const api = await getNCM();
    if (!api) {
      const out = {};
      for (const id of ids) out[id] = null;
      return out;
    }

    // 使用标准音质（128kbps），免费用户可播，最大化 URL 可用率
    // 若环境变量 NCM_SONG_LEVEL 设为 "lower"，则进一步降级
    const params = { id: idStr, level: SONG_LEVEL };
    if (NCM_COOKIE) params.cookie = NCM_COOKIE;

    let result = await api.song_url(params);
    let data = result.body?.data || [];

    // ★ 多音质回退：若 standard 返回的 URL 大量为 null 且未登录，
    //    尝试用 "lower" 级别再次请求（低码率版本有时不需要 VIP）
    const nullCount = data.filter((item) => !item.url).length;
    if (nullCount > data.length * 0.5 && SONG_LEVEL !== "lower") {
      console.log(`[ncm] standard 级别 ${nullCount}/${data.length} 无 URL，尝试 lower 级别回退...`);
      try {
        const fallbackParams = { id: idStr, level: "lower" };
        const fallbackResult = await api.song_url(fallbackParams);
        const fallbackData = fallbackResult.body?.data || [];
        // 仅当 lower 的结果更好时才采用
        const fallbackNullCount = fallbackData.filter((item) => !item.url).length;
        if (fallbackNullCount < nullCount) {
          console.log(`[ncm] lower 级别回退成功: ${fallbackNullCount}/${fallbackData.length} 无 URL (原 ${nullCount})`);
          data = fallbackData;
        }
      } catch (e) {
        console.warn("[ncm] lower 级别回退失败:", e.message);
      }
    }

    const map = {};
    for (const item of data) {
      map[String(item.id)] = item.url || null;
    }
    // 确保每个 id 都有键，缺失的设为 null
    for (const id of ids) {
      if (!(String(id) in map)) map[String(id)] = null;
    }

    // 日志：统计 URL 可用率
    const urlCount = Object.values(map).filter(Boolean).length;
    if (urlCount < Object.keys(map).length) {
      console.log(`[ncm] song_url 可用率: ${urlCount}/${Object.keys(map).length}${NCM_COOKIE ? " (已配置Cookie)" : " (未配置Cookie)"}`);
    }

    return map;
  } catch (e) {
    console.error("[ncm] songUrlBatch 失败:", e.message);
    const out = {};
    for (const id of ids) out[String(id)] = null;
    return out;
  }
}

async function songUrl(id) {
  const map = await songUrlBatch([id]);
  return map[String(id)] || null;
}

// ===========================================================================
// 4. 歌词 / 歌单推荐
// ===========================================================================

async function lyric(id) {
  try {
    const api = await getNCM();
    if (!api) return "";
    const numId = Number(id);
    if (!numId || numId <= 0) {
      console.warn("[ncm] lyric 收到了无效 ID:", id);
      return "";
    }
    const params = { id: numId };
    if (NCM_COOKIE) params.cookie = NCM_COOKIE;
    const result = await api.lyric(params);
    return result.body?.lrc?.lyric || "";
  } catch (e) {
    console.error("[ncm] lyric 失败:", e.message);
    return "";
  }
}

async function recommend(playlistId) {
  try {
    const api = await getNCM();
    if (!api) return [];

    const params = { id: playlistId, limit: 20 };
    if (NCM_COOKIE) params.cookie = NCM_COOKIE;
    const result = await api.playlist_track_all(params);
    const tracks = result.body?.songs || [];
    return tracks.map((t) => ({
      id: t.id,
      name: t.name,
      artist: (t.ar || []).map((a) => a.name).join("/"),
      album: t.al?.name || "",
    }));
  } catch (e) {
    console.error("[ncm] recommend 失败:", e.message);
    return [];
  }
}

// ===========================================================================
// 5. enrichWithUrls —— 主入口（给 chat.js 调用）
//
//   - 有 id: 直接 songUrl
//   - 无 id: name+artist 多候选搜索 → 打分 → 批量拿 URL → 候选间兜底
// ===========================================================================

async function enrichWithUrls(songs) {
  if (!songs || songs.length === 0) return [];

  // --- 5a. 预处理：对每首歌拿到候选搜索结果（没有 id 才搜） ---
  // candidatesPerSong[i] = [{song, candidates: [...]}]
  const resolved = [];   // [{ targetSong, bestMatchSong, url }] 已经拿到明确 url 的先放这
  const needsSearch = []; // 需要做搜索 + 多候选兜底的那些歌

  for (const song of songs) {
    if (song && (song.id || song.name)) {
      needsSearch.push({ song, givenId: song.id || null });
    }
  }

  // --- 5b. 批量搜索所有"需要搜索"的歌曲 ---
  // (为每个目标歌独立发一次搜索，因为它们的关键词不同)
  for (const item of needsSearch) {
    if (item.song.name) {
      const kw = `${item.song.name} ${item.song.artist || ""}`.trim();
      item.candidates = await search(kw, 5);
    }
  }

  // --- 5c. 对每首歌：按分数选出 Top N 候选，然后批量拿 URL ---
  // 做法：把所有候选的 id 汇总，一次性调 song_url_batch，避免 N 次请求
  const allCandidateIds = [];
  const candidateMeta = []; // { songIndex, candidate, scoreInfo }

  for (let i = 0; i < needsSearch.length; i++) {
    const item = needsSearch[i];

    // 若 LLM 提供了 id，将其作为最高优先级候选前置插入
    // （即使 id 失效/无 URL，后续搜索候选仍可兜底）
    if (item.givenId) {
      allCandidateIds.push(item.givenId);
      candidateMeta.push({
        songIndex: i,
        candidate: {
          id: item.givenId,
          name: item.song.name,
          artist: item.song.artist,
          album: item.song.album || "",
          picUrl: item.song.picUrl || item.song.album?.picUrl || null,
        },
        scoreInfo: { score: 1.0, isExact: true, versionDiff: false, isCover: false, artistScore: 1.0, nameScore: 1.0 },
        _isGivenId: true,  // ★ 标记：这是 LLM 提供的 id，缺少 picUrl 时需要从搜索候选继承
      });
    }

    if (!item.candidates || item.candidates.length === 0) {
      continue;
    }

    // 打分 + 排序 + 筛选：score > 0 且排除伪原版 + 纯翻唱版以外的完全无关
    const scored = item.candidates
      .map((c) => ({ candidate: c, info: scoreCandidate(item.song, c) }))
      .filter((x) => x.info.score > 0 && !x.info.isFakeOriginal)  // ★ 排除伪原版欺诈
      // 分级排序：精确匹配 > 原版非 Live > 带 Live 的原版 > 翻唱版 > 其他
      // ★ 同级内优先免费歌曲 (fee=0)、再按分数排
      .sort((a, b) => {
        if (a.info.isExact !== b.info.isExact) return a.info.isExact ? -1 : 1;
        if (a.info.isCover !== b.info.isCover) return a.info.isCover ? 1 : -1;
        if (a.info.versionDiff !== b.info.versionDiff) return a.info.versionDiff ? 1 : -1;
        // ★ 免费优先：fee=0 排在 fee>0 前面
        const aFee = typeof a.candidate.fee === "number" ? a.candidate.fee : 0;
        const bFee = typeof b.candidate.fee === "number" ? b.candidate.fee : 0;
        if ((aFee === 0) !== (bFee === 0)) return aFee === 0 ? -1 : 1;
        return b.info.score - a.info.score;
      });

    // 保留 Top 5 候选，增强 URL 兜底机会
    const topN = scored.slice(0, 5);
    for (const s of topN) {
      // 去重：排除与 givenId 相同的候选
      if (item.givenId && String(s.candidate.id) === String(item.givenId)) continue;
      allCandidateIds.push(s.candidate.id);
      candidateMeta.push({ songIndex: i, candidate: s.candidate, scoreInfo: s.info });
    }

    needsSearch[i]._scored = scored;
  }

  // --- 5d. 一次性批量拿 URL ---
  const urlMap = await songUrlBatch(allCandidateIds);

  // --- 5e. 为每首原始歌曲挑选最终一条：分数够 + 有 URL ---
  const finalResults = [];
  for (let i = 0; i < needsSearch.length; i++) {
    const item = needsSearch[i];
    const originalSong = item.song;

    // 找出该歌曲对应的候选 + 它们的 URL
    const myMeta = candidateMeta
      .filter((m) => m.songIndex === i)
      .map((m) => ({ ...m, url: urlMap[String(m.candidate.id)] || null }));

    // 优先级：
    //   1. 精确匹配 (isExact) + 免费 (fee=0) + 有 URL —— 最理想
    //   2. 精确匹配 (isExact) + 有 URL（含 VIP）
    //   3. 非翻唱 + 非 Live + 免费 + 有 URL + 分数高
    //   4. 非翻唱 + 非 Live + 有 URL（含 VIP）
    //   5. 非翻唱 + 免费 + 有 URL
    //   6. 非翻唱 + 有 URL（含 VIP）
    //   7. 翻唱版 + 免费 + 有 URL
    //   8. 翻唱版 + 有 URL（含 VIP）
    //   9. 任何有 URL 的（最后的希望）
    //  10. 放弃 —— 没有一个候选能拿到 URL
    let chosen = null;
    const isFree = (m) => typeof m.candidate?.fee === "number" ? m.candidate.fee === 0 : true;

    chosen = myMeta.find((m) => m.scoreInfo.isExact && isFree(m) && m.url);
    if (!chosen) chosen = myMeta.find((m) => m.scoreInfo.isExact && m.url);
    if (!chosen) chosen = myMeta.find((m) => !m.scoreInfo.isCover && !m.scoreInfo.versionDiff && isFree(m) && m.url && m.scoreInfo.score >= 0.7);
    if (!chosen) chosen = myMeta.find((m) => !m.scoreInfo.isCover && !m.scoreInfo.versionDiff && m.url && m.scoreInfo.score >= 0.7);
    if (!chosen) chosen = myMeta.find((m) => !m.scoreInfo.isCover && isFree(m) && m.url);
    if (!chosen) chosen = myMeta.find((m) => !m.scoreInfo.isCover && m.url);

    // ★ 质量门禁：若前6级（非翻唱）都未命中，检查是否只剩极低分翻唱
    //   用户明确偏好「原版优先、拒绝翻唱」—— score < 0.2 的翻唱直接拒绝
    let rejectLowScoreCovers = false;
    if (!chosen) {
      const bestCover = myMeta.find((m) => m.scoreInfo.isCover && m.url);
      if (bestCover && bestCover.scoreInfo.score < 0.2) {
        console.log(`[ncm] 🚫 拒绝低分翻唱: ${bestCover.candidate.name} - ${bestCover.candidate.artist} (score=${bestCover.scoreInfo.score.toFixed(2)}) — 无原版可用，已跳过`);
        rejectLowScoreCovers = true;
      }
    }

    if (!chosen && !rejectLowScoreCovers) chosen = myMeta.find((m) => m.scoreInfo.isCover && isFree(m) && m.url);
    if (!chosen && !rejectLowScoreCovers) chosen = myMeta.find((m) => m.scoreInfo.isCover && m.url);
    if (!chosen && !rejectLowScoreCovers) chosen = myMeta.find((m) => m.url);

    if (chosen) {
      const fee = typeof chosen.candidate?.fee === "number" ? chosen.candidate.fee : null;
      if (fee && fee > 0) {
        console.log(`[ncm] ⚠️  选中 VIP 歌曲: ${chosen.candidate.name} (fee=${fee})${NCM_COOKIE ? " — 已配置Cookie，尝试播放" : " — 未配置Cookie，可能只能试听30秒"}`);
      }

      // ★ 如果选中的是 givenId 候选且没有 picUrl，尝试从搜索候选中继承
      if (chosen._isGivenId && !chosen.candidate.picUrl) {
        const searchWithPic = myMeta.find((m) => !m._isGivenId && m.candidate.picUrl);
        if (searchWithPic) {
          console.log(`[ncm] 🖼️  从搜索候选继承封面: ${searchWithPic.candidate.name}`);
          chosen.candidate.picUrl = searchWithPic.candidate.picUrl;
          if (searchWithPic.candidate.album && !chosen.candidate.album) {
            chosen.candidate.album = searchWithPic.candidate.album;
          }
        }
      }

      const matchInfo = {
        isExact: chosen.scoreInfo.isExact,
        versionDiff: chosen.scoreInfo.versionDiff,
        isCover: chosen.scoreInfo.isCover,
        score: chosen.scoreInfo.score,
        fee,
        isFree: fee === 0,
        llmName: originalSong.name || "",
        llmArtist: originalSong.artist || "",
      };
      // 拉取歌词（LRC 原文）
      let lyricText = "";
      try {
        const lrc = await lyric(chosen.candidate.id);
        lyricText = lrc || "";
        if (!lyricText) {
          console.log(`[ncm] 歌词为空 — ${chosen.candidate.name} (id=${chosen.candidate.id})`);
        }
      } catch (e) {
        console.error("[ncm] 歌词拉取失败:", e.message);
      }
      finalResults.push({
        id: chosen.candidate.id,
        name: chosen.candidate.name,
        artist: chosen.candidate.artist,
        album: chosen.candidate.album,
        picUrl: chosen.candidate.picUrl || null,
        reason: originalSong.reason || "",
        intro: originalSong.intro || "",          // ★ 保留 LLM 生成的 intro 文本
        outro: originalSong.outro || "",          // ★ 保留 LLM 生成的 outro 文本
        url: chosen.url,
        lyric: lyricText,
        _matchInfo: matchInfo,
      });
    } else {
      // 所有候选都没 URL 或 搜索无结果
      let lyricText = "";
      if (originalSong.id) {
        try {
          lyricText = (await lyric(originalSong.id)) || "";
        } catch (e) {
          console.error("[ncm] 歌词兜底拉取失败:", e.message);
        }
      }
      finalResults.push({
        id: originalSong.id || null,
        name: originalSong.name || "未知歌曲",
        artist: originalSong.artist || "未知艺人",
        album: originalSong.album || "",
        picUrl: originalSong.picUrl || null,
        reason: originalSong.reason || "",
        intro: originalSong.intro || "",          // ★ 保留 LLM 生成的 intro 文本
        outro: originalSong.outro || "",          // ★ 保留 LLM 生成的 outro 文本
        url: null,
        lyric: lyricText,
        _matchInfo: { isExact: false, versionDiff: false, isCover: false, score: 0, failed: true, llmName: originalSong.name || "", llmArtist: originalSong.artist || "" },
      });
    }
  }

  return finalResults;
}

// ---- 模拟模式（无 API 时可用） ----

function mockSearch(keyword, limit) {
  console.log(`[ncm mock] 搜索: "${keyword}", limit=${limit}`);
  return [
    { id: 0, name: `Mock: ${keyword} #1`, artist: "模拟艺人", album: "模拟专辑", picUrl: null, fee: 0 },
    { id: 1, name: `Mock: ${keyword} #2`, artist: "模拟艺人", album: "模拟专辑", picUrl: null, fee: 0 },
  ].slice(0, limit);
}

module.exports = {
  search,
  songUrl,
  songUrlBatch,
  lyric,
  recommend,
  enrichWithUrls,
  scoreCandidate,          // 导出用于测试/调试
  normalizeText,           // 导出用于测试/调试
};
