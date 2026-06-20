/**
 * 对话交互模块
 * 管理聊天气泡渲染、用户输入、API 调用、历史加载
 */

const chatInput = document.getElementById("chatInput");
const btnSend = document.getElementById("btnSend");
const chatMessages = document.getElementById("chatMessages");
const chatEmpty = document.getElementById("chatEmpty");

let isProcessing = false;
let messagesLoaded = false;
let hasMoreHistory = false;
let oldestTimestamp = null;

// --- 品味名片 (Taste Business Card) ---
let tasteDataCache = null;
let tasteDataLoading = false;

// --- 每日首次访问问候跟踪 ---
const GREETING_DATE_KEY = 'aiaudio_last_greeting_date';

function alreadyGreetedToday() {
  try {
    const stored = localStorage.getItem(GREETING_DATE_KEY);
    if (!stored) return false;
    return stored === new Date().toISOString().slice(0, 10);
  } catch { return false; }
}

function markGreetedToday() {
  try {
    localStorage.setItem(GREETING_DATE_KEY, new Date().toISOString().slice(0, 10));
  } catch {}
}

// ============================================================
//  品味名片 (Taste Business Card)
// ============================================================

function openTastePopover() {
  const popover = document.getElementById('tastePopover');
  if (!popover) return;
  popover.style.display = 'block';
  if (!tasteDataCache && !tasteDataLoading) {
    loadTasteData();
  }
}

function closeTastePopover() {
  const popover = document.getElementById('tastePopover');
  if (popover) popover.style.display = 'none';
}

function toggleTastePopover() {
  const popover = document.getElementById('tastePopover');
  if (!popover) return;
  if (popover.style.display === 'block') {
    closeTastePopover();
  } else {
    openTastePopover();
  }
}

async function loadTasteData() {
  const body = document.getElementById('tastePopoverBody');
  if (!body) return;

  tasteDataLoading = true;
  body.innerHTML = '<div class="loading">加载中...</div>';

  try {
    const res = await fetch('/api/taste');
    if (!res.ok) throw new Error('taste API failed');
    const taste = await res.json();
    tasteDataCache = taste;
    renderTastePopover(taste);
  } catch (e) {
    console.error('[chat] 品味数据加载失败:', e);
    body.innerHTML = '<div class="loading">加载失败，请稍后重试</div>';
  } finally {
    tasteDataLoading = false;
  }
}

function renderTastePopover(taste) {
  const body = document.getElementById('tastePopoverBody');
  if (!body) return;

  // 最爱流派（绿标签，最多 6 个）
  const genres = (taste.top_genres || [])
    .slice(0, 6)
    .map((g) => `<span class="taste-card-tag">${escapeHtml(g)}</span>`)
    .join('');

  // 最爱艺人（金标签，最多 5 个）
  const artists = (taste.top_artists || [])
    .slice(0, 5)
    .map((a) => `<span class="taste-card-tag artist">${escapeHtml(a)}</span>`)
    .join('');

  // 情绪匹配（最多 4 条）
  const moods = Object.entries(taste.mood_rules || {})
    .slice(0, 4)
    .map(
      ([mood, genre]) =>
        `<div class="taste-card-mood-item">
          <span>${escapeHtml(mood)}</span>
          <span class="mood-arrow">→</span>
          <span>${escapeHtml(genre)}</span>
        </div>`
    )
    .join('');

  // 数据来源
  const source = taste.data_source
    ? `<div class="taste-card-source">${escapeHtml(taste.data_source)}</div>`
    : '';

  body.innerHTML = `
    ${genres ? `<div class="taste-card-section">
      <div class="taste-card-label">🎵 喜爱流派</div>
      <div class="taste-card-tags">${genres}</div>
    </div>` : ''}
    ${artists ? `<div class="taste-card-section">
      <div class="taste-card-label">🎤 最爱艺人</div>
      <div class="taste-card-tags">${artists}</div>
    </div>` : ''}
    ${moods ? `<div class="taste-card-section">
      <div class="taste-card-label">😊 情绪匹配</div>
      <div class="taste-card-moods">${moods}</div>
    </div>` : ''}
    ${source}
    ${!genres && !artists && !moods ? '<div class="loading">暂无品味数据</div>' : ''}
  `;
}

// ============================================================
//  消息渲染
// ============================================================

/**
 * 创建一条消息气泡并追加到对话区
 * @param {Object} msg - { role, content, timestamp, metadata? }
 * @param {boolean} prepend - 是否插入到顶部（加载更早历史时使用）
 */
function addMessageBubble(msg, prepend = false) {
  // 隐藏空状态
  if (chatEmpty) chatEmpty.style.display = "none";

  const bubble = document.createElement("div");
  bubble.className = `chat-bubble ${msg.role}`;

  // 头像
  const avatar = document.createElement("div");
  avatar.className = "bubble-avatar";
  avatar.textContent = msg.role === "assistant" ? "🎙️" : "👤";

  // 气泡主体（包裹内容、歌曲、回放按钮）
  const body = document.createElement("div");
  body.className = "bubble-body";

  // 元信息（名称 + 时间）
  const meta = document.createElement("div");
  meta.className = "bubble-meta";
  const name = document.createElement("span");
  name.className = "bubble-name";
  name.textContent = msg.role === "assistant" ? "AIaudio" : "你";
  const time = document.createElement("span");
  time.className = "bubble-time";
  time.textContent = formatTime(msg.timestamp);
  meta.appendChild(name);
  meta.appendChild(time);

  // 气泡内容容器（带圆角的"真·气泡"）
  const balloon = document.createElement("div");
  balloon.className = "bubble-content";

  // 消息正文
  const textEl = document.createElement("p");
  textEl.className = "bubble-text";
  textEl.textContent = msg.content;
  balloon.appendChild(textEl);

  const metadata = msg.metadata || {};

  // 语音回放按钮（DJ 消息且有 audio_url 时）
  if (msg.role === "assistant" && metadata.audio_url) {
    const replayBtn = document.createElement("button");
    replayBtn.className = "bubble-replay";
    replayBtn.textContent = "🔊 回放语音";
    replayBtn.addEventListener("click", () => {
      const audio = new Audio(metadata.audio_url);
      audio.play().catch(() => {});
    });
    balloon.appendChild(replayBtn);
  }

  body.appendChild(meta);
  body.appendChild(balloon);
  bubble.appendChild(avatar);
  bubble.appendChild(body);

  if (prepend) {
    // 插入到加载更多按钮之后、第一条现有消息之前
    const loadMore = document.getElementById("chatLoadMore");
    if (loadMore && loadMore.nextSibling) {
      chatMessages.insertBefore(bubble, loadMore.nextSibling);
    } else if (loadMore) {
      chatMessages.appendChild(bubble);
    } else {
      chatMessages.insertBefore(bubble, chatMessages.firstChild);
    }
  } else {
    chatMessages.appendChild(bubble);
    // 自动滚动到底部
    chatMessages.scrollTop = chatMessages.scrollHeight;
  }
}

/**
 * 显示打字指示器
 */
function showTyping() {
  if (chatEmpty) chatEmpty.style.display = "none";

  const existing = document.querySelector(".typing-indicator");
  if (existing) existing.remove();

  const typing = document.createElement("div");
  typing.className = "typing-indicator";
  typing.innerHTML = `
    <div class="bubble-avatar">🎙️</div>
    <div class="typing-dots">
      <span></span><span></span><span></span>
    </div>
  `;
  chatMessages.appendChild(typing);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

/**
 * 隐藏打字指示器
 */
function hideTyping() {
  const typing = document.querySelector(".typing-indicator");
  if (typing) typing.remove();
}

/**
 * 格式化时间
 */
function formatTime(isoString) {
  if (!isoString) return "";
  const d = new Date(isoString);
  const h = d.getHours().toString().padStart(2, "0");
  const m = d.getMinutes().toString().padStart(2, "0");
  return `${h}:${m}`;
}

/**
 * HTML 转义
 */
function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

// ============================================================
//  加载对话历史
// ============================================================

/**
 * 加载当天的对话历史
 */
async function loadHistory() {
  try {
    const res = await fetch("/api/messages?mode=today&limit=50");
    if (!res.ok) return;
    const data = await res.json();

    // 保存分页状态
    hasMoreHistory = data.has_more || false;

    if (data.messages && data.messages.length > 0) {
      // 记录最早消息的时间戳，用于后续加载更多
      oldestTimestamp = data.messages[0].timestamp;
      data.messages.forEach((m) => addMessageBubble(m));
      messagesLoaded = true;
    }

    // 如果有更早的历史，显示加载更多按钮
    if (hasMoreHistory) {
      showLoadMoreButton();
    }
  } catch (e) {
    console.error("[chat] 历史加载失败:", e);
  }
}

/**
 * 加载更早的历史消息（分页）
 */
async function loadMoreHistory() {
  if (!oldestTimestamp) return;

  const btn = document.getElementById("btnLoadMore");
  if (btn) {
    btn.disabled = true;
    btn.textContent = "加载中...";
  }

  try {
    const res = await fetch(
      `/api/messages?mode=before&cursor=${encodeURIComponent(oldestTimestamp)}&limit=50`
    );
    if (!res.ok) throw new Error("load more failed");
    const data = await res.json();

    hasMoreHistory = data.has_more || false;

    if (data.messages && data.messages.length > 0) {
      // 更新最早时间戳
      oldestTimestamp = data.messages[0].timestamp;

      // 记住当前滚动高度（用于保持滚动位置）
      const prevScrollHeight = chatMessages.scrollHeight;

      // 将旧消息插入到顶部
      data.messages.forEach((m) => addMessageBubble(m, true));

      // 恢复滚动位置（补偿新增内容的高度）
      const newScrollHeight = chatMessages.scrollHeight;
      chatMessages.scrollTop = newScrollHeight - prevScrollHeight;
    }

    // 如果没有更多了，隐藏按钮
    if (!hasMoreHistory) {
      hideLoadMoreButton();
    }
  } catch (e) {
    console.error("[chat] 加载更多历史失败:", e);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "📜 加载更多历史记录";
    }
  }
}

/**
 * 显示加载更多按钮
 */
function showLoadMoreButton() {
  const loadMore = document.getElementById("chatLoadMore");
  if (loadMore) loadMore.style.display = "block";
}

/**
 * 隐藏加载更多按钮
 */
function hideLoadMoreButton() {
  const loadMore = document.getElementById("chatLoadMore");
  if (loadMore) loadMore.style.display = "none";
  hasMoreHistory = false;
}

// ============================================================
//  DJ 开场白
// ============================================================

async function loadGreeting() {
  // 如果已经有历史消息，跳过开场白
  if (messagesLoaded) return;

  try {
    showTyping();

    // 读取城市设置
    let cityParam = "";
    try {
      const saved = JSON.parse(localStorage.getItem("aiaudio_settings"));
      if (saved && saved.city) cityParam = `?city=${encodeURIComponent(saved.city)}`;
    } catch {}

    const res = await fetch(`/api/greeting${cityParam}`);
    if (!res.ok) throw new Error("greeting failed");

    const data = await res.json();
    hideTyping();

    // 渲染 DJ 开场白气泡
    addMessageBubble({
      role: "assistant",
      content: data.say,
      timestamp: new Date().toISOString(),
      metadata: {
        intent: "play",
        audio_url: data.say_audio_url,
        songs: data.play || [],
      },
    });

    // 更新播放器
    window.AIaudioPlayer?.updateDJSay(data.say, data.reason || "");

    // ★ 先播放 DJ 入场语音，播完后再开始放歌（避免 TTS/音乐竞争）
    const startGreetingMusic = () => {
      if (data.play && data.play.length > 0) {
        const playable = data.play.filter((s) => s.url);
        if (playable.length > 0) {
          window.AIaudioPlayer?.setQueue(playable);
          // 存储连续性信息
          window._aiaudioContinuation = {
            theme_tag: data.theme_tag || data.reason || '',
            segue: data.segue || '',
          };
          // 初始化水位检测
          window.AIaudioPlayer?.checkQueueLevel();
        } else {
          console.warn('[chat] 开场白推荐歌曲均无可播放 URL');
          window.AIaudioPlayer?.updateDJSay(
            '抱歉，推荐的开场曲暂时无法获取音频。试试直接跟我说「来首音乐」吧！', ''
          );
        }
      }
    };

    if (data.say_audio_url) {
      const ttsAudio = new Audio(data.say_audio_url);
      let ttsDone = false;

      const onTtsDone = () => {
        if (ttsDone) return;
        ttsDone = true;
        clearTimeout(ttsTimeout);
        startGreetingMusic();
      };

      ttsAudio.onended = onTtsDone;
      ttsAudio.onerror = () => {
        console.warn('[chat] 开场白 TTS 播放失败，直接开始播放音乐');
        onTtsDone();
      };

      const ttsTimeout = setTimeout(() => {
        console.warn('[chat] 开场白 TTS 加载超时，直接开始播放音乐');
        onTtsDone();
      }, 5000);

      ttsAudio.play().catch(() => {
        console.warn('[chat] 开场白 TTS play() 失败，直接开始播放音乐');
        onTtsDone();
      });
    } else {
      startGreetingMusic();
    }
  } catch (e) {
    hideTyping();
    console.error("[chat] 开场白加载失败:", e);
    // 显示默认问候
    addMessageBubble({
      role: "assistant",
      content: "你好！我是 AIaudio，你的个人 AI 电台 DJ。告诉我你的心情，或者直接说「来点音乐」吧！",
      timestamp: new Date().toISOString(),
      metadata: { intent: "chat" },
    });
  }
}

// ============================================================
//  发送消息
// ============================================================

async function sendMessage() {
  const message = chatInput.value.trim();
  if (!message || isProcessing) return;

  isProcessing = true;
  btnSend.disabled = true;
  chatInput.disabled = true;

  // 显示用户消息气泡
  addMessageBubble({
    role: "user",
    content: message,
    timestamp: new Date().toISOString(),
  });

  chatInput.value = "";

  // 显示打字效果
  showTyping();

  try {
    // 读取城市设置
    let context = {};
    try {
      const saved = JSON.parse(localStorage.getItem("aiaudio_settings"));
      if (saved && saved.city) context.location = saved.city;
    } catch {}

    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, context }),
    });

    if (!response.ok) {
      const err = await response.json();
      throw new Error(err.error || "请求失败");
    }

    const data = await response.json();
    hideTyping();

    // 渲染 DJ 回复气泡
    addMessageBubble({
      role: "assistant",
      content: data.say,
      timestamp: new Date().toISOString(),
      metadata: {
        intent: data.intent || "chat",
        audio_url: data.say_audio_url,
        songs: data.play || [],
      },
    });

    // 更新播放器 DJ 播报
    window.AIaudioPlayer?.updateDJSay(data.say, data.reason || "");

    // ★ 先播 TTS 语音（DJ 播报），播完后再开始放音乐
    //    避免"先放歌→暂停→播 TTS→恢复"的竞争条件导致歌曲中断
    const startMusic = () => {
      if (data.intent === "play" && data.play && data.play.length > 0) {
        const playable = data.play.filter((s) => s.url);
        if (playable.length > 0) {
          window.AIaudioPlayer?.setQueue(playable);
          // 存储连续性信息，供自动续播使用
          window._aiaudioContinuation = {
            theme_tag: data.theme_tag || data.reason || '',
            segue: data.segue || '',
          };
          // 初始化水位检测
          window.AIaudioPlayer?.checkQueueLevel();
        } else {
          // ★ 有推荐歌曲但都没有可播放的 URL
          console.warn('[chat] 所有推荐歌曲均无可播放 URL, play.length=' + data.play.length);
          window.AIaudioPlayer?.updateDJSay(
            '抱歉，推荐的歌曲暂时无法获取音频。试试对我说「换几首」或点播其他歌手的歌曲。', ''
          );
        }
      }
    };

    if (data.say_audio_url) {
      const ttsAudio = new Audio(data.say_audio_url);
      let ttsDone = false;

      const onTtsDone = () => {
        if (ttsDone) return;
        ttsDone = true;
        clearTimeout(ttsTimeout);
        startMusic();
      };

      ttsAudio.onended = onTtsDone;
      ttsAudio.onerror = () => {
        console.warn('[chat] TTS 播放失败，直接开始播放音乐');
        onTtsDone();
      };

      // 超时保护：TTS 5 秒内未开始播放则放弃
      const ttsTimeout = setTimeout(() => {
        console.warn('[chat] TTS 加载超时，直接开始播放音乐');
        onTtsDone();
      }, 5000);

      ttsAudio.play().catch(() => {
        console.warn('[chat] TTS play() 失败，直接开始播放音乐');
        onTtsDone();
      });
    } else {
      // 没有 TTS，直接开始播放音乐
      startMusic();
    }
  } catch (e) {
    hideTyping();
    console.error("[chat] 发送失败:", e);
    addMessageBubble({
      role: "assistant",
      content: "抱歉，我现在有点技术问题。请稍后再试。",
      timestamp: new Date().toISOString(),
      metadata: { intent: "chat" },
    });
  } finally {
    isProcessing = false;
    btnSend.disabled = false;
    chatInput.disabled = false;
    chatInput.focus();
  }
}

// ============================================================
//  WebSocket 消息处理
// ============================================================

window.AIaudioWS?.on("new_message", (data) => {
  const msg = data.message;
  if (!msg) return;
  addMessageBubble({
    role: msg.role || "assistant",
    content: msg.content,
    timestamp: msg.timestamp || new Date().toISOString(),
    metadata: {
      intent: msg.intent || "chat",
      audio_url: msg.audio_url,
      songs: msg.songs || [],
    },
  });

  // 自动播放推送的语音
  if (msg.audio_url) {
    const ttsAudio = new Audio(msg.audio_url);
    ttsAudio.play().catch(() => {});
  }
});

window.AIaudioWS?.on("greeting", (data) => {
  if (messagesLoaded) return;
  const msg = data.message;
  if (!msg) return;
  addMessageBubble({
    role: "assistant",
    content: msg.content,
    timestamp: msg.timestamp || new Date().toISOString(),
    metadata: {
      intent: "play",
      audio_url: msg.audio_url,
      songs: msg.songs || [],
    },
  });
});

// ============================================================
//  事件绑定
// ============================================================

// 发送按钮
btnSend.addEventListener("click", sendMessage);

// 回车发送
chatInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

// 加载更多历史记录按钮
document.getElementById("btnLoadMore")?.addEventListener("click", loadMoreHistory);

// 滚动到顶部时自动显示加载更多按钮（如果有更多历史）
chatMessages.addEventListener("scroll", () => {
  if (chatMessages.scrollTop === 0 && hasMoreHistory) {
    showLoadMoreButton();
  }
});

// --- 品味名片事件 ---
document.getElementById('djStatus')?.addEventListener('click', (e) => {
  e.stopPropagation();
  toggleTastePopover();
});

document.getElementById('btnCloseTaste')?.addEventListener('click', (e) => {
  e.stopPropagation();
  closeTastePopover();
});

// 点击名片外部关闭
document.addEventListener('click', (e) => {
  const popover = document.getElementById('tastePopover');
  const djStatus = document.getElementById('djStatus');
  if (!popover || popover.style.display !== 'block') return;
  if (!popover.contains(e.target) && !djStatus.contains(e.target)) {
    closeTastePopover();
  }
});

// Escape 键关闭
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const popover = document.getElementById('tastePopover');
    if (popover && popover.style.display === 'block') {
      closeTastePopover();
    }
  }
});

// ============================================================
//  初始化
// ============================================================

async function initChat() {
  // 1. 先恢复上次的播放列表（无需等待）
  window.AIaudioPlayer?.initPlayer();

  // 2. 加载当天历史消息
  await loadHistory();

  // 3. 每日首次访问：当天未问候过 + 无历史消息时自动问候
  // ★ 即使有缓存队列也问候——每日全新开始，首次访问问候优先级最高
  if (!alreadyGreetedToday() && !messagesLoaded) {
    markGreetedToday();  // ★ 先标记日期，防止问候失败后无限重试
    await loadGreeting();
  }
}

// 页面就绪后初始化
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initChat);
} else {
  initChat();
}

// 导出供 player.js 等其他模块使用
window.AIaudioChat = {
  addMessageBubble,
  loadGreeting,
};
