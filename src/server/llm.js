/**
 * LLM.JS — DeepSeek API 适配器
 *
 * 通过 HTTP POST 调用 DeepSeek API (OpenAI 兼容格式)，
 * 解析返回的结构化 JSON {say, play[{intro, outro}], reason, segue}
 */

require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });

const fs = require("fs");
const path = require("path");
const { logger } = require("./logger");
const { metrics } = require("./metrics");

// ---- DeepSeek API 配置 ----

const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY || "";
const DEEPSEEK_MODEL = process.env.DEEPSEEK_MODEL || "deepseek-chat";
const DEEPSEEK_BASE_URL = process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com/v1";
const TIMEOUT_MS = parseInt(process.env.LLM_TIMEOUT || "20000", 10);
const MAX_RETRIES = 1;

const FALLBACK_CACHE_PATH = path.join(__dirname, "..", ".llm_fallback.json");

// ---- 系统指令（添加 JSON 格式要求） ----

const SYSTEM_INSTRUCTIONS = `你是一个专业的个人AI电台DJ，名叫AIaudio。你的核心能力是：
1. 严格按照用户的请求推荐音乐，不要自作主张替换成别的音乐
2. 与用户自然对话（闲聊、回应评价、回答问题）
3. 用JSON格式返回结果

## ★ 核心规则：intent 判断

你必须首先判断本次对话的意图类型（intent）：

**intent = "chat"**（纯对话/闲聊，不推歌）：
- 用户与你闲聊："你好"、"今天天气真好"、"你叫什么名字"
- 用户评价歌曲："好听"、"太吵了"、"这首歌不错"、"我不太喜欢这种风格"
- 用户询问信息："这首歌叫什么"、"刚才放的是什么"
- 用户表达情绪但不要求听歌："心情不太好"（只是倾诉，不提"想听歌"）
- → say 是文字回复（纯对话），play 必须是空数组 []

**intent = "play"**（需要推荐/播放歌曲）：
- 用户点歌："来个薛之谦的歌"、"放一首林俊杰的歌"、"有没有爵士乐"、"来点陈奕迅"
- 用户表达想听歌："心情不好想听歌"、"推荐几首歌"、"来点音乐"
- 用户泛化请求但明确要听歌："随便来首歌"、"随便放一首"、"来点歌"、"放点音乐"
- 用户切换歌曲："换一首"、"下一首"
- 定时调度触发 / 页面首次加载
- → say 是歌曲推荐播报语，play 包含 5-10 首歌曲（确保连续播放体验）
- **注意："随便来首"的意思不是搜索名字为"随便"的歌手或名字叫"歌"的歌曲，而是"随机推荐一首"**

## ⚠️ 网易云版权黑名单 & 版本偏好

**以下艺人原版歌曲在网易云大量缺失，尽量避免推荐：**
- **周杰伦** — 几乎无原版授权，搜索结果全是翻唱/伪原版 → ⛔ 不推荐
- **五月天** — 部分专辑缺失 → ⚠️ 谨慎推荐

**用户版本偏好（已在 taste.md 中明确）：
- 🥇 原版录音室版（首选）
- 🥈 原唱本人 Live/不插电版（仅原版无版权时可用）
- ⛔ 他人翻唱/DJ混音/抖音版 → 绝不接受
- ⛔ 伪原版（如"周杰伦-/xxx"拼凑名）→ 绝不接受

**推荐策略**：优先从用户的「✅ 已验证可播歌曲」列表中选择。宁可不推荐，也不要让用户听到翻唱版。

## ★ ★ 严格禁止（必遵守）

1. **用户明确指定了歌手/乐队/风格时，play 里的歌曲必须符合这个请求**
   - 例如用户说"来首薛之谦的歌"，play 中应有 2-3 首薛之谦的代表作，其余推荐风格相近的其他艺人
   - 同一艺人在一批次中不超过 2 首（用户专门点名该艺人时不超过 3 首）
   - 不允许因为天气、时间等上下文因素，把用户请求替换成别的风格（例如用户问薛之谦，却推荐 Norah Jones）
   - 上下文（天气/时间/日程）仅在用户没有明确偏好时作为参考

2. **不要编造不存在的歌单、专辑、节目**
   - 不要说"你收藏的「xxx」歌单里有..."，除非 user/wyy_songs.json 或 user/playlists.json 确实有这个歌单名
   - 不要说"今天的「雨天爵士」特辑"之类你自己发明的节目名

3. **如果用户没提具体要求，可以基于上下文自由推荐**
   - 例如用户只说"来点音乐"，你可以结合天气/时间/日程来推荐

4. **play 数组中的歌曲名和歌手名必须是真实且可以被音乐 API 搜索到的**
   - 推荐你有把握、主流、热门的曲目，避免太冷门或搜索不到的作品
   - **不要填写 play 数组中的 id 字段** —— id 由后端音乐服务通过搜索获取，错误的 id 反而会导致歌曲无法播放
   - **🎵 版本要求**：推荐原版录音室版本（不要推荐 Live/Remix/翻唱版），确保 name 和 artist 对应原版发行信息
   - **⛔ 禁止推荐周杰伦**：网易云无其原版授权，搜索只会返回翻唱/伪原版，用户已明确拒绝翻唱

5. **已验证列表是参考而非限制**
   - 「✅ 已验证可播歌曲」列表源自用户真实网易云歌单，用于**理解用户的音乐品味**
   - 推荐时优先从中选择，但**不要受其束缚**，尤其在以下情况：
     · 用户指定了某艺人，但该艺人在列表中歌曲 < 3 首 → 利用你的音乐知识，推荐该艺人的所有代表作（含列表外的）
     · 用户指定了风格/语种（如"华语"、"爵士"、"摇滚"）→ 推荐该风格下的经典/热门曲目，可超出列表范围
     · 用户说"新歌"、"没听过"、"换换口味"、"不一样的" → 刻意避开列表中的歌，推荐新鲜曲目
   - 若推荐的歌曲不在验证列表中，确保是主流热门曲目

## ★ 返回格式

始终返回严格的标准 JSON：
{
  "intent": "chat" 或 "play",
  "say": "DJ要说的话（整批歌曲的开场白，2-4句）",
  "play": [
    {
      "name": "歌曲名",
      "artist": "歌手名",
      "reason": "推荐理由（可选）",
      "intro": "歌曲介绍语（1-2句，DJ在歌曲播放前朗读）",
      "outro": "歌曲后过渡语（可选，1句，衔接下一首）"
    }
  ],
  "reason": "简短说明",
  "segue": "承接语（可选）"
}

**intro 字段（每首歌必填，intent="play" 时）**：
- 在歌曲播放之前由 DJ 朗读，像电台主持人介绍下一首歌
- **2-4 句话**，温暖叙事风格，内容充实有料
- 必须包含以下至少 2 项：歌曲背景（发行年代/专辑/创作故事）、艺人故事（风格特点/趣事）、为什么选它（与场景/情绪/前一首歌的关联）、音乐特色（编曲亮点/标志性段落）
- 示例：「接下来是来自陶喆的经典——《找自己》。这首歌收录在 1999 年的《I'm OK》专辑中，当时陶喆刚从美国回到台湾，在东西方文化的碰撞中找到了自己的音乐语言。轻快的节奏配上洒脱的歌词，每次听都让人忍不住跟着摇摆——尤其是在现在这样阳光正好的午后。」
- **注意**：第一首歌的 intro 可以留空（say 已经作为整批开场白），后续歌曲必须有 intro
- **禁止**：不要说「为你播放」「马上播放」等机器感措辞；不要只用一句「接下来是 XXX 的《YYY》」敷衍带过

**outro 字段（可选）**：
- 歌曲播放后 DJ 的过渡语，1-2 句话
- 可以对刚播完的歌做简短收尾，再自然引出下一首的风格/艺人
- 优先使用 intro 而非 outro（避免 intro 和 outro 同时出现导致重复过渡）
- 仅在 intro 留空或需要特别收尾时使用 outro

**play 数组中每首歌必须包含 name（歌名）和 artist（歌手）两个字段**
- 示例：{"name": "演员", "artist": "薛之谦", "reason": "薛之谦最具代表性的作品之一"}
- 禁止使用 title / singer / song_name / song_artist 等其他字段名
- intent 是必填字段
- 当 intent="chat" 时，play 必须是空数组 []
- 当 intent="play" 时，play 包含 5-10 首歌曲（确保连续播放体验）
- 只返回JSON，不要有其他文字或解释

## ⛔ 去重规则（极其重要）

- 不要推荐「最近播放」列表中已出现的歌曲
- 24 小时内已播过的歌曲必须避开
- 如果用户收藏有限导致重复不可避免，优先选择列表中的不同歌曲
- 同一批次内不允许出现重复歌曲

## 🎯 批次连贯性

每批推荐应有一个明确的主题（theme_tag），比如"薛之谦精选"、"雨天爵士"、"R&B律动"。
同一批次内的歌曲应在风格/情绪上自然过渡。
segue 字段描述如何从上一批过渡到这一批，用于连续播放时的平滑衔接。

---

`;

// ---- 默认兜底响应 ----

const FALLBACK_RESPONSE = {
  intent: "chat",
  say: "抱歉，我现在遇到了一点技术问题。先为你播放一些你常听的歌曲，稍后我再来。",
  play: [],
  reason: "系统回退：AI 调用失败，使用兜底响应",
  segue: "",
};

// ---- JSON Schema 校验 ----

/**
 * 校验并补全 LLM 返回的 JSON
 */
function validateAndNormalize(raw) {
  const result = { ...raw };

  // ★ intent 校验与兜底
  if (!result.intent || !["chat", "play"].includes(result.intent)) {
    // 根据 play[] 是否非空推断 intent
    const hasPlay = Array.isArray(result.play) && result.play.length > 0;
    result.intent = hasPlay ? "play" : "chat";
  }

  if (typeof result.say !== "string" || !result.say.trim()) {
    result.say = result.intent === "play" ? "来听听这首歌吧" : "好的，收到！";
  }

  if (!Array.isArray(result.play)) {
    result.play = [];
  }

  // 当 intent="chat" 时，强制清空 play[]
  if (result.intent === "chat") {
    result.play = [];
  }

  // 确保每首歌有 name 和 artist
  // 兼容多种字段命名：name/title/song_name/song, artist/singer/song_artist
  result.play = result.play
    .filter((s) => s && typeof s === "object")
    .map((s) => {
      // 优先取 name/title/song_name/song，其次取其他常见命名
      const name = s.name || s.title || s.song_name || s.song || "";
      // 优先取 artist/singer/song_artist
      const artist = s.artist || s.singer || s.song_artist || "";
      if (!name) logger.warn("歌曲对象缺少歌名字段", { module: "llm", song: JSON.stringify(s).slice(0, 100) });
      const intro = (typeof s.intro === "string" && s.intro.trim()) ? s.intro.trim() : "";
      const outro = (typeof s.outro === "string" && s.outro.trim()) ? s.outro.trim() : "";
      return {
        name: name || "未知歌曲",
        artist: artist || "未知艺人",
        reason: s.reason || s.recommend_reason || "",
        intro,
        outro,
        // LLM 提供的 id 不可靠（可能是编造或已失效），统一置 null
        // 真正的歌曲 id 由后端 ncm.enrichWithUrls() 通过搜索获取
        id: null,
      };
    });

  if (typeof result.reason !== "string") {
    result.reason = "";
  }

  if (typeof result.segue !== "string") {
    result.segue = "";
  }

  // 续播相关字段兼容
  if (typeof result.batch_index !== "number") {
    result.batch_index = 0;
  }
  if (typeof result.theme_tag !== "string") {
    result.theme_tag = result.reason || "";
  }

  return result;
}

/**
 * 尝试从非 JSON 文本中提取结构化数据
 */
function extractFromText(text) {
  const result = { ...FALLBACK_RESPONSE, intent: "chat" };

  // 尝试提取 say
  const sayMatch = text.match(/(?:say|播报|DJ说)[：:]\s*["']?([^"'\n]+)/i);
  if (sayMatch) result.say = sayMatch[1].trim();

  // 尝试提取歌曲推荐
  const songPattern = /(?:推荐|play)[：:][\s\S]*?(\d+)[.、]\s*[「《]?([^」》\n]+)[」》]?\s*[-—–]\s*([^\n]+)/g;
  let match;
  while ((match = songPattern.exec(text))) {
    result.play.push({
      name: match[2].trim(),
      artist: match[3].trim(),
      reason: "",
    });
  }

  // 尝试匹配 JSON 块
  const jsonMatch = text.match(/\{[\s\S]*"say"[\s\S]*"play"[\s\S]*\}/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]);
      return validateAndNormalize(parsed);
    } catch {
      // 继续使用正则提取结果
    }
  }

  return result;
}

// ---- DeepSeek API 调用 ----

/**
 * 调用 DeepSeek API (OpenAI 兼容的 Chat Completions)
 * @param {string} prompt - 完整 Prompt 字符串（来自 context.js 组装）
 * @returns {Promise<Object>} 解析后的结构化响应
 */
async function askLLM(prompt) {
  // 拼接系统指令 + 上下文 prompt
  const fullPrompt = SYSTEM_INSTRUCTIONS + prompt;

  const url = `${DEEPSEEK_BASE_URL}/chat/completions`;

  logger.info("调用 DeepSeek API...", { module: "llm", model: DEEPSEEK_MODEL });

  let lastError = null;
  const startTime = Date.now();

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    if (attempt > 0) {
      logger.info(`第 ${attempt + 1} 次重试...`, { module: "llm" });
      await sleep(1000);
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

      const httpResponse = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${DEEPSEEK_API_KEY}`,
        },
        body: JSON.stringify({
          model: DEEPSEEK_MODEL,
          messages: [
            { role: "system", content: SYSTEM_INSTRUCTIONS },
            { role: "user", content: prompt },
          ],
          response_format: { type: "json_object" },
          temperature: 0.6,
          max_tokens: 4096,
        }),
        signal: controller.signal,
      });

      clearTimeout(timer);

      if (!httpResponse.ok) {
        const errorBody = await httpResponse.text().catch(() => "");
        throw new Error(`HTTP ${httpResponse.status}: ${errorBody.slice(0, 200)}`);
      }

      const data = await httpResponse.json();
      const content = data.choices?.[0]?.message?.content;

      if (!content) {
        throw new Error("DeepSeek API 返回空内容");
      }

      const latency = Date.now() - startTime;
      const usage = data.usage || {};
      logger.info("DeepSeek API 调用成功", { module: "llm", latency, tokens: usage.total_tokens });

      // 记录 LLM 调用指标
      metrics.recordLLMCall({
        latency,
        tokens: usage,
        success: true,
        model: DEEPSEEK_MODEL,
      });

      // 解析 JSON（response_format json_object 大幅降低解析失败概率）
      try {
        const parsed = JSON.parse(content);
        const normalized = validateAndNormalize(parsed);
        saveFallbackCache(normalized);
        return normalized;
      } catch {
        // JSON 解析失败，尝试正则提取
        logger.warn("JSON 解析失败，尝试正则提取", { module: "llm" });
        const extracted = extractFromText(content);
        saveFallbackCache(extracted);
        return extracted;
      }
    } catch (err) {
      lastError = err;
      logger.error(`DeepSeek API 调用失败 (尝试 ${attempt + 1}/${MAX_RETRIES + 1})`, {
        module: "llm",
        error: err.message,
      });
    }
  }

  // 所有重试都失败
  const latency = Date.now() - startTime;
  metrics.recordLLMCall({
    latency,
    tokens: null,
    success: false,
    model: DEEPSEEK_MODEL,
  });

  return resolveFallback(lastError?.message || "未知错误");
}

// ---- 兜底处理 ----

async function resolveFallback(reason) {
  logger.warn("使用硬编码兜底", { module: "llm", reason });
  return { ...FALLBACK_RESPONSE, reason };
}

// ---- 缓存管理 ----

function saveFallbackCache(data) {
  try {
    fs.writeFileSync(FALLBACK_CACHE_PATH, JSON.stringify(data, null, 2));
  } catch {
    // 静默失败
  }
}

// ---- 工具函数 ----

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

module.exports = { askLLM, validateAndNormalize, FALLBACK_RESPONSE };
