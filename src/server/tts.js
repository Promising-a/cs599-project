/**
 * TTS.JS — 多提供商语音合成管线
 *
 * 支持:
 *   - Qwen3 TTS (阿里云百炼 DashScope) — 默认，国内直连
 *   - Fish Audio — 需代理，备用
 *
 * 将 Claude 返回的 say 文本合成为 MP3/WAV 音频，缓存至本地
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const axios = require("axios");
const { HttpsProxyAgent } = require("https-proxy-agent");

// ---- 通用配置 ----

const TTS_CACHE_DIR = path.join(__dirname, "..", "pwa", "assets", "tts");
const MAX_RETRIES = 2;

// 代理（仅 Fish Audio 需要）
const httpsAgent = process.env.HTTPS_PROXY
  ? new HttpsProxyAgent(process.env.HTTPS_PROXY)
  : undefined;

// ---- 提供商选择 ----

const PROVIDER = process.env.TTS_PROVIDER || "qwen";

// ---- Qwen3 TTS 配置 ----

const QWEN_API_KEY = process.env.DASHSCOPE_API_KEY || "";
const QWEN_VOICE = process.env.DASHSCOPE_VOICE || "Cherry";
const QWEN_MODEL = process.env.TTS_MODEL || "qwen3-tts-flash";
const QWEN_API_URL =
  "https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation";

// ---- Fish Audio 配置（备用） ----

const FISH_API_KEY = process.env.FISH_AUDIO_API_KEY || "";
const FISH_VOICE_ID = process.env.FISH_AUDIO_VOICE_ID || "default";
const FISH_API_URL = "https://api.fish.audio/v1/tts";

// ---- 缓存 ----

function ensureCacheDir() {
  if (!fs.existsSync(TTS_CACHE_DIR)) {
    fs.mkdirSync(TTS_CACHE_DIR, { recursive: true });
  }
}

/**
 * 合成语音入口，自动选择提供商
 * @param {string} text - DJ 播报文本
 * @returns {Promise<string|null>} 音频文件路径，失败返回 null
 */
async function synthesize(text) {
  if (!text || !text.trim()) return null;

  ensureCacheDir();

  // 缓存 key = 提供商 + 文本 hash
  const hash =
    PROVIDER +
    "_" +
    crypto.createHash("md5").update(text).digest("hex").slice(0, 12);
  const cacheExt = PROVIDER === "qwen" ? "wav" : "mp3";
  const cacheFile = path.join(TTS_CACHE_DIR, `${hash}.${cacheExt}`);

  if (fs.existsSync(cacheFile)) {
    console.log(`[tts:${PROVIDER}] 缓存命中: ${hash}`);
    return cacheFile;
  }

  if (PROVIDER === "qwen") {
    return synthesizeQwen(text, cacheFile);
  }
  return synthesizeFish(text, cacheFile);
}

// ============================================================
//  Qwen3 TTS（阿里云百炼 DashScope）
// ============================================================

async function synthesizeQwen(text, cacheFile) {
  if (!QWEN_API_KEY || QWEN_API_KEY === "your_dashscope_api_key_here") {
    console.warn("[tts:qwen] 未配置 DASHSCOPE_API_KEY，跳过语音合成");
    return null;
  }

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      console.log(`[tts:qwen] 第 ${attempt}/${MAX_RETRIES} 次合成`);

      // Step 1: 提交合成请求
      const res = await axios.post(
        QWEN_API_URL,
        {
          model: QWEN_MODEL,
          input: {
            text,
            voice: QWEN_VOICE,
            language_type: "Chinese",
          },
        },
        {
          headers: {
            Authorization: `Bearer ${QWEN_API_KEY}`,
            "Content-Type": "application/json",
          },
          timeout: 30000,
        }
      );

      const audioUrl = res.data?.output?.audio?.url;
      if (!audioUrl) {
        console.error(
          "[tts:qwen] 未获取到音频 URL:",
          JSON.stringify(res.data).slice(0, 200)
        );
        break;
      }

      // Step 2: 下载音频文件
      const audioRes = await axios.get(audioUrl, {
        responseType: "arraybuffer",
        timeout: 30000,
      });

      fs.writeFileSync(cacheFile, audioRes.data);
      console.log(`[tts:qwen] 合成成功 (${audioRes.data.length} bytes)`);
      return cacheFile;
    } catch (e) {
      console.error(`[tts:qwen] 第 ${attempt} 次失败:`, e.message);
      if (attempt < MAX_RETRIES) {
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  }

  console.error("[tts:qwen] 所有重试均失败");
  return null;
}

// ============================================================
//  Fish Audio（备用，需代理）
// ============================================================

async function synthesizeFish(text, cacheFile) {
  if (!FISH_API_KEY) {
    console.warn("[tts:fish] 未配置 FISH_AUDIO_API_KEY，跳过语音合成");
    return null;
  }

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      console.log(`[tts:fish] 第 ${attempt}/${MAX_RETRIES} 次合成`);

      const response = await axios.post(
        FISH_API_URL,
        { text, voice: FISH_VOICE_ID, format: "mp3" },
        {
          headers: {
            Authorization: `Bearer ${FISH_API_KEY}`,
            "Content-Type": "application/json",
          },
          responseType: "arraybuffer",
          timeout: 30000,
          httpsAgent,
        }
      );

      fs.writeFileSync(cacheFile, response.data);
      console.log(`[tts:fish] 合成成功`);
      return cacheFile;
    } catch (e) {
      console.error(`[tts:fish] 第 ${attempt} 次失败:`, e.message);
      if (!e.message.includes("timeout") && e.response?.status !== 401) break;
      if (attempt < MAX_RETRIES) {
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  }

  console.error("[tts:fish] 所有重试均失败");
  return null;
}

// ---- 缓存清理 ----

function cleanCache(maxFiles = 100) {
  try {
    ensureCacheDir();
    const files = fs
      .readdirSync(TTS_CACHE_DIR)
      .filter((f) => f.endsWith(".mp3") || f.endsWith(".wav"))
      .map((f) => ({
        name: f,
        path: path.join(TTS_CACHE_DIR, f),
        mtime: fs.statSync(path.join(TTS_CACHE_DIR, f)).mtime,
      }))
      .sort((a, b) => b.mtime - a.mtime);

    for (const file of files.slice(maxFiles)) {
      fs.unlinkSync(file.path);
      console.log(`[tts] 清理缓存: ${file.name}`);
    }
  } catch (e) {
    // 静默失败
  }
}

module.exports = { synthesize, cleanCache };
