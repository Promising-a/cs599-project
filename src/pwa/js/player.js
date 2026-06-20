/**
 * 播放器组件
 * 管理 audio 元素、播放控制、进度更新、歌词同步、专辑封面
 */

const audio = document.getElementById('audioPlayer');
let queue = [];
let currentIndex = -1;
let isPlaying = false;

// 播放列表持久化
const PLAYER_STATE_KEY = 'aiaudio_player_state';
const MAX_SAVED_QUEUE = 20;  // localStorage 中最多保存的歌曲数

// 自动续播配置
const LOW_QUEUE_THRESHOLD = 2;   // 队列剩余 ≤ 2 首时触发续播
const MAX_QUEUE_SIZE = 50;        // 队列上限，防止无界增长
let continuationPending = false;  // 防止重复触发续播请求

// --- 歌词状态 ---
// parsedLyrics: [{ time: 秒, text: 字符串 }, ...] 按时间升序
let parsedLyrics = [];
let currentLyricIndex = -1;

const LYRIC_PLACEHOLDER = '　';

// --- 播放器控制 ---

function playSong(song) {
  if (!song || !song.url) {
    console.warn('[player] 无可播放的音频 URL:', song?.name);
    // 尝试跳到队列第 i 首有 URL 的歌曲
    const nextIdx = queue.findIndex((s, i) => i > currentIndex && s && s.url);
    if (nextIdx !== -1) {
      console.log('[player] 跳到队列第', nextIdx + 1, '首:', queue[nextIdx].name);
      currentIndex = nextIdx;
      playSong(queue[currentIndex]);
      return;
    } else if (song) {
      updateDJSay(`「${song.name || '未知'}」暂时无法获取音频，请尝试其他歌曲`, '');
    }
    return;
  }

  interludeActive = false;  // ★ 重置转场状态，防止手动切歌后转场永久跳过

  updateSongInfo(song);
  loadLyrics(song);
  updateDJSay('', song.reason || '');
  updateActionButtons(song);
  renderUpNextPreview();
  if (isUpNextExpanded) renderUpNextList();  // 展开态同步刷新

  // ★ 修复：先设置音频源，再尝试播放，play() 是异步的必须正确处理 promise
  audio.src = song.url;
  // 加载音频（preload）
  audio.load();

  const doPlay = () => {
    audio.play().then(() => {
      // ★ 播放成功后设置状态
      console.log('[player] 播放成功:', song.name);
      isPlaying = true;
      updatePlayButton();
      savePlayerState();
    }).catch((e) => {
      // ★ 播放被阻止（通常是浏览器 Autoplay Policy）
      console.warn('[player] 播放被阻止:', e.name, e.message);
      isPlaying = false;
      updatePlayButton();
      // 在 DJ 播报区提示用户手动点击播放按钮
      updateDJSay('🎵 点击 ▶ 按钮开始播放', song.reason || '');
      // ★ 不自动保存未开始播放的状态
    });
  };

  // ★ 浏览器 Autoplay Policy 兼容：先尝试直接播放，失败则提示用户点击
  //    （用户点击「发送」按钮产生的 user gesture 在此处通常仍有 2-5 秒有效期）
  doPlay();
}

function togglePlay() {
  if (!audio.src) return;
  if (audio.paused) {
    audio.play().then(() => {
      isPlaying = true;
      updatePlayButton();
    }).catch((e) => {
      console.warn('[player] 手动播放被阻止:', e.name);
      // 浏览器 Autoplay Policy 阻止 — 通常不会发生（用户点击是 user gesture）
      updateDJSay('🎵 请再次点击 ▶ 按钮开始播放', '');
    });
  } else {
    audio.pause();
    isPlaying = false;
    updatePlayButton();
  }
}

function nextSong() {
  if (queue.length === 0) return;
  if (currentIndex >= queue.length - 1) {
    // 已经是最后一首，无法继续前进（等待续播追加）
    console.log('[player] 已是队列末尾，等待续播...');
    return;
  }
  currentIndex++;
  playSong(queue[currentIndex]);
}

function prevSong() {
  if (currentIndex <= 0) return;
  currentIndex--;
  playSong(queue[currentIndex]);
}

function setVolume(val) {
  audio.volume = Math.max(0, Math.min(1, val));
}

// --- 队列管理 ---

function setQueue(songs) {
  queue = songs || [];
  currentIndex = -1;
  continuationPending = false;  // 重置续播状态
  if (queue.length > 0) {
    currentIndex = 0;
    playSong(queue[0]);
  }
  // 初始化水位检测
  checkQueueLevel();
  renderUpNextPreview();
  if (isUpNextExpanded) renderUpNextList();
  savePlayerState();
}

function addToQueue(songs) {
  if (!songs || songs.length === 0) return;

  // 前端去重：过滤掉已在队列中的歌曲
  const existingIds = new Set(queue.map((s) => s.id).filter(Boolean));
  const newSongs = songs.filter((s) => !s.id || !existingIds.has(s.id));

  if (newSongs.length === 0) {
    console.log('[player] 续播歌曲全部与现有队列重复，跳过');
    continuationPending = false;
    return;
  }

  queue.push(...newSongs);
  continuationPending = false;

  // 队列上限裁剪：超过 MAX_QUEUE_SIZE 时从前面移除已播歌曲
  while (queue.length > MAX_QUEUE_SIZE) {
    if (currentIndex > 0) {
      queue.shift();
      currentIndex--;
    } else {
      queue.pop();
    }
  }

  console.log(`[player] 续播: 已追加 ${newSongs.length} 首歌曲，队列共 ${queue.length} 首`);

  // 如果当前没有播放，开始播放
  if (currentIndex === -1 && queue.length > 0) {
    currentIndex = 0;
    playSong(queue[0]);
  } else if (audio.paused && audio.ended && currentIndex < queue.length - 1) {
    // 上首歌已播完且音频已停止，队列中已有新歌 → 自动推进
    console.log('[player] 续播完成，自动播放下一首');
    currentIndex++;
    playSong(queue[currentIndex]);
  }

  renderUpNextPreview();
  if (isUpNextExpanded) renderUpNextList();
  savePlayerState();
}

// --- 播放列表持久化 ---

/**
 * 精简歌曲对象，只保留必要字段用于持久化
 */
function stripSong(song) {
  if (!song) return null;
  return {
    id: song.id,
    name: song.name,
    artist: song.artist,
    picUrl: song.picUrl || '',
    reason: song.reason || '',
    url: song.url || '',
    lyric: song.lyric || '',
    intro: song.intro || '',
    intro_audio_url: song.intro_audio_url || '',
    outro: song.outro || '',
    outro_audio_url: song.outro_audio_url || '',
  };
}

/**
 * 将当前播放状态保存到 localStorage
 */
function savePlayerState() {
  try {
    // 裁剪队列到上限
    let songsToSave = queue.slice(0, MAX_SAVED_QUEUE).map(stripSong);

    const state = {
      queue: songsToSave,
      currentIndex: currentIndex,
      currentTime: audio.currentTime || 0,
      savedAt: new Date().toISOString(),
    };

    localStorage.setItem(PLAYER_STATE_KEY, JSON.stringify(state));
  } catch (e) {
    console.warn('[player] 保存播放状态失败:', e.message);
    // localStorage 满时，尝试裁剪到 10 首再保存
    try {
      const state = {
        queue: queue.slice(0, 10).map(stripSong),
        currentIndex: Math.min(currentIndex, 9),
        currentTime: audio.currentTime || 0,
        savedAt: new Date().toISOString(),
      };
      localStorage.setItem(PLAYER_STATE_KEY, JSON.stringify(state));
    } catch {
      // 彻底失败，清除旧数据
      localStorage.removeItem(PLAYER_STATE_KEY);
    }
  }
}

/**
 * 检查是否有已保存的播放队列
 * @returns {boolean}
 */
function hasQueue() {
  try {
    const raw = localStorage.getItem(PLAYER_STATE_KEY);
    if (!raw) return false;
    const state = JSON.parse(raw);
    return state.queue && state.queue.length > 0;
  } catch {
    return false;
  }
}

/**
 * 从 localStorage 恢复播放状态
 * 由 initChat 在页面加载时调用
 */
function restorePlayerState() {
  try {
    const raw = localStorage.getItem(PLAYER_STATE_KEY);
    if (!raw) {
      console.log('[player] 没有已保存的播放状态');
      return false;
    }

    const state = JSON.parse(raw);
    if (!state.queue || state.queue.length === 0) {
      return false;
    }

    // ★ 检测缓存是否过期（网易云 URL 有效期约 20-30 分钟）
    //   如果保存时间超过 30 分钟，清除所有 URL，只保留歌曲元信息
    const URL_TTL_MS = 30 * 60 * 1000; // 30 分钟
    let urlsStale = false;
    if (state.savedAt) {
      const savedTime = new Date(state.savedAt).getTime();
      const now = Date.now();
      if (now - savedTime > URL_TTL_MS) {
        console.log('[player] 缓存 URL 已过期（保存于 ' + state.savedAt + '），清除 URL 只保留歌名');
        state.queue = state.queue.map((s) => ({ ...s, url: '' }));
        urlsStale = true;
      }
    }

    console.log(`[player] 恢复播放列表: ${state.queue.length} 首歌曲, 位置 #${state.currentIndex}, 进度 ${state.currentTime.toFixed(1)}s`);

    // 恢复队列
    queue = state.queue;
    currentIndex = Math.max(0, Math.min(state.currentIndex, queue.length - 1));
    isPlaying = false;  // 不自动播放（浏览器 autoplay 策略）

    // 更新 UI
    const currentSong = queue[currentIndex];
    updateSongInfo(currentSong);
    updateDJSay(urlsStale ? '上次的播放链接已过期，跟我说「来点音乐」获取新歌～' : '', currentSong?.reason || '');
    updatePlayButton();
    renderUpNextPreview();
    if (isUpNextExpanded) renderUpNextList();

    // 设置音频源（不自动播放）
    if (currentSong?.url) {
      audio.src = currentSong.url;
      // 尝试恢复到上次的播放位置
      if (state.currentTime > 0) {
        audio.currentTime = state.currentTime;
      }
    }

    // 加载歌词
    if (currentSong) {
      loadLyrics(currentSong);
    }

    // 更新喜欢/收藏按钮状态
    updateActionButtons(currentSong);

    // 初始化水位检测（可能触发续播）
    checkQueueLevel();

    return true;
  } catch (e) {
    console.error('[player] 恢复播放状态失败:', e);
    localStorage.removeItem(PLAYER_STATE_KEY);
    return false;
  }
}

/**
 * 页面初始化时调用：优先恢复缓存，无需等待开场白
 */
function initPlayer() {
  restorePlayerState();
  initActionButtons();
}

// --- UI 更新 ---

function updateSongInfo(song) {
  const nameEl = document.getElementById('songName');
  const artistEl = document.getElementById('songArtist');
  if (nameEl) nameEl.textContent = song?.name || '等待播放';
  if (artistEl) artistEl.textContent = song?.artist || '';

  const imgEl = document.getElementById('albumArtImg');
  const artEl = document.getElementById('albumArt');

  if (imgEl && artEl) {
    if (song?.picUrl) {
      const picUrl = song.picUrl;
      console.log('[player] 专辑封面 URL:', picUrl);
      const url = /[?&]param=/.test(picUrl)
        ? picUrl
        : `${picUrl}${picUrl.includes('?') ? '&' : '?'}param=300y300`;
      imgEl.referrerPolicy = 'no-referrer';
      imgEl.src = url;
      artEl.classList.add('has-image');
      imgEl.onload = () => {
        console.log('[player] 专辑封面加载成功');
      };
      imgEl.onerror = (e) => {
        console.error('[player] 专辑封面加载失败:', e, 'URL:', url);
        imgEl.removeAttribute('src');
        artEl.classList.remove('has-image');
      };
    } else {
      console.log('[player] 当前歌曲没有封面图:', song?.name, 'picUrl:', song?.picUrl);
      imgEl.removeAttribute('src');
      artEl.classList.remove('has-image');
    }
  }
}

function updateDJSay(say, reason) {
  const sayEl = document.getElementById('djSay');
  const reasonEl = document.getElementById('djReason');
  if (sayEl && say) sayEl.textContent = say;
  if (reasonEl) reasonEl.textContent = reason;
}

function updatePlayButton() {
  const btn = document.getElementById('btnPlay');
  if (btn) btn.textContent = isPlaying ? '⏸' : '▶';
}

// --- 歌词解析与同步 ---

/**
 * 解析 LRC 格式歌词文本
 * 支持：
 *   [00:12.34]歌词内容
 *   [00:12.34][00:48.10]同一行有多个时间标签
 *   [ti:歌名] / [ar:艺人] / [al:专辑] / [by:编辑者] 等元信息（自动忽略）
 * @param {string} lrcText
 * @returns {{time: number, text: string}[]}
 */
function parseLRC(lrcText) {
  if (!lrcText || typeof lrcText !== 'string') return [];
  const lines = lrcText.split(/\r?\n/);
  const result = [];
  const tagRegex = /\[(\d{1,2}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
  const metaRegex = /^\[(ti|ar|al|by|offset|length):/i;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (metaRegex.test(line)) continue; // 跳过元信息行

    // 取出本行所有时间标签
    const times = [];
    let m;
    tagRegex.lastIndex = 0;
    while ((m = tagRegex.exec(line)) !== null) {
      const min = parseInt(m[1], 10);
      const sec = parseInt(m[2], 10);
      const cs = m[3] ? parseInt(m[3].padEnd(3, '0').slice(0, 3), 10) : 0;
      times.push(min * 60 + sec + cs / 1000);
    }
    if (times.length === 0) continue;

    // 去掉所有时间标签，剩余部分即歌词文本
    const text = line.replace(tagRegex, '').trim();
    for (const t of times) {
      result.push({ time: t, text });
    }
  }

  result.sort((a, b) => a.time - b.time);
  return result;
}

/**
 * 加载歌曲歌词：解析 LRC 并重置歌词索引
 * 若歌词为空但歌曲有 id，尝试从服务端 API 拉取歌词
 */
function loadLyrics(song) {
  parsedLyrics = parseLRC(song?.lyric);
  currentLyricIndex = -1;

  const prevEl = document.getElementById('lyricPrev');
  const currEl = document.getElementById('lyricCurrent');
  const nextEl = document.getElementById('lyricNext');

  function renderNoLyrics() {
    if (prevEl) prevEl.textContent = LYRIC_PLACEHOLDER;
    if (currEl) currEl.textContent = song ? '♪ 这首歌暂无歌词' : '♪ 准备播放 …';
    if (nextEl) nextEl.textContent = LYRIC_PLACEHOLDER;
  }

  if (parsedLyrics.length === 0 && song?.id) {
    if (currEl) currEl.textContent = '♪ 正在获取歌词 …';

    fetch(`/api/lyric/${song.id}`)
      .then((r) => r.json())
      .then((data) => {
        if (data.lyric) {
          parsedLyrics = parseLRC(data.lyric);
          currentLyricIndex = -1;
          if (parsedLyrics.length > 0) {
            if (currEl) currEl.textContent = '♪ ' + parsedLyrics[0].text;
            if (prevEl) prevEl.textContent = LYRIC_PLACEHOLDER;
            if (nextEl) nextEl.textContent = parsedLyrics[1] ? parsedLyrics[1].text : LYRIC_PLACEHOLDER;
          } else {
            renderNoLyrics();
          }
        } else {
          renderNoLyrics();
        }
      })
      .catch(() => {
        renderNoLyrics();
      });
    return;
  }

  if (parsedLyrics.length === 0) {
    renderNoLyrics();
    return;
  }

  if (currEl) currEl.textContent = '♪ ' + parsedLyrics[0].text;
  if (prevEl) prevEl.textContent = LYRIC_PLACEHOLDER;
  if (nextEl) nextEl.textContent = parsedLyrics[1] ? parsedLyrics[1].text : LYRIC_PLACEHOLDER;
}

/**
 * 根据当前播放时间刷新三行歌词
 *  - 使用二分查找定位当前行
 *  - 找不到（time < 第一个时间）时显示"准备播放"提示
 */
function updateLyrics(currentTime) {
  if (!parsedLyrics || parsedLyrics.length === 0) return;
  if (typeof currentTime !== 'number' || isNaN(currentTime)) return;

  // 二分：找最后一个 time <= currentTime 的索引
  let lo = 0, hi = parsedLyrics.length - 1, idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (parsedLyrics[mid].time <= currentTime) {
      idx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  if (idx === currentLyricIndex) return; // 无变化，跳过 DOM 更新
  currentLyricIndex = idx;

  const prevEl = document.getElementById('lyricPrev');
  const currEl = document.getElementById('lyricCurrent');
  const nextEl = document.getElementById('lyricNext');

  if (idx === -1) {
    if (prevEl) prevEl.textContent = LYRIC_PLACEHOLDER;
    if (currEl) currEl.textContent = '♪ 准备播放 …';
    if (nextEl) nextEl.textContent = parsedLyrics[0].text || LYRIC_PLACEHOLDER;
    return;
  }

  if (currEl) currEl.textContent = '♪ ' + parsedLyrics[idx].text;
  if (prevEl) prevEl.textContent = idx > 0 ? parsedLyrics[idx - 1].text : LYRIC_PLACEHOLDER;
  if (nextEl) nextEl.textContent = idx + 1 < parsedLyrics.length ? parsedLyrics[idx + 1].text : LYRIC_PLACEHOLDER;
}

// --- 进度更新 ---

audio.addEventListener('timeupdate', () => {
  if (!audio.duration) return;

  const progress = (audio.currentTime / audio.duration) * 100;

  const progressFill = document.getElementById('progressFill');
  if (progressFill) progressFill.style.width = progress + '%';

  const progressGlow = document.querySelector('.progress-glow');
  if (progressGlow) progressGlow.style.width = progress + '%';

  const format = (s) => {
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${m}:${sec.toString().padStart(2, '0')}`;
  };

  const timeCurrent = document.getElementById('timeCurrent');
  if (timeCurrent) timeCurrent.textContent = format(audio.currentTime);

  const timeTotal = document.getElementById('timeTotal');
  if (timeTotal) timeTotal.textContent = format(audio.duration);

  // 同步歌词
  updateLyrics(audio.currentTime);
});

// --- 歌曲间 DJ 播报 (intro/outro TTS) ---

let interludeActive = false;   // 是否正在播放歌曲间 TTS
let interludeSong = null;     // TTS 播完后要放的歌曲

/** 播放 TTS 音频，播完后自动回调 */
function playTTS(url, onEnd) {
  if (!url) {
    if (onEnd) onEnd();
    return;
  }
  interludeActive = true;

  // ★ 超时保护：TTS 超过 8 秒未完成则强制跳过，防止阻塞歌曲切换链
  let ttsTimedOut = false;
  const ttsTimeout = setTimeout(() => {
    if (ttsTimedOut) return;
    ttsTimedOut = true;
    console.warn('[player] TTS 播放超时，强制跳过');
    audio.removeEventListener('ended', onTtsEnded);
    interludeActive = false;
    if (onEnd) onEnd();
  }, 8000);

  // ★ 注册一次性 ended 回调
  const onTtsEnded = () => {
    if (ttsTimedOut) return;
    ttsTimedOut = true;
    clearTimeout(ttsTimeout);
    audio.removeEventListener('ended', onTtsEnded);
    if (onEnd) onEnd();
  };
  audio.addEventListener('ended', onTtsEnded);

  audio.src = url;
  audio.play().catch((e) => {
    console.error('[player] TTS 播放失败:', e.message);
    if (ttsTimedOut) return;
    ttsTimedOut = true;
    clearTimeout(ttsTimeout);
    audio.removeEventListener('ended', onTtsEnded);
    interludeActive = false;
    if (onEnd) onEnd();
  });
}

/** 播完当前歌曲后，播放到下一首歌的过渡 TTS，再播放歌曲 */
function playTransitionToNext() {
  if (currentIndex < 0 || currentIndex >= queue.length - 1) return;

  const curSong = queue[currentIndex];
  const next = queue[currentIndex + 1];
  if (!next) return;

  // ★ 将 DJ 转场词作为聊天气泡插入对话区
  const introText = next.intro || '';
  const outroText = curSong?.outro || '';
  const displayText = introText || outroText || '';

  if (displayText && window.AIaudioChat?.addMessageBubble) {
    window.AIaudioChat.addMessageBubble({
      role: 'assistant',
      content: displayText,
      timestamp: new Date().toISOString(),
      metadata: {
        intent: 'transition',
        audio_url: next.intro_audio_url || curSong?.outro_audio_url || null,
        songs: next.id ? [{ id: next.id, name: next.name, artist: next.artist }] : [],
      },
    });

    // ★ 持久化转场词到服务端（刷新后仍保留）
    fetch('/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        role: 'assistant',
        content: displayText,
        metadata: {
          intent: 'transition',
          audio_url: next.intro_audio_url || curSong?.outro_audio_url || null,
          songs: next.id ? [{ id: next.id, name: next.name, artist: next.artist }] : [],
        },
      }),
    }).catch(e => console.error('[player] 保存转场消息失败:', e));
  }

  // 构建 TTS 序列：当前歌 outro → 续播开场 say → 下一首 intro
  const ttsQueue = [];
  if (curSong && curSong.outro_audio_url) {
    ttsQueue.push(curSong.outro_audio_url);
  }
  // ★ 续播批次开场白（say_audio_url），在 intro 之前播放
  if (next && next._continuation_say_audio_url) {
    ttsQueue.push(next._continuation_say_audio_url);
  }
  if (next && next.intro_audio_url) {
    ttsQueue.push(next.intro_audio_url);
  }

  if (ttsQueue.length === 0) {
    // 无过渡 TTS，直接切歌
    if (introText || outroText) {
      console.warn('[player] 转场词有文本但无 TTS 音频，将无声切换:', introText || outroText);
    }
    nextSong();
    return;
  }

  // 显示 DJ 播报文字
  updateDJSay(introText || outroText, next.reason || '');

  // 依次播放 TTS，播完后切歌
  let idx = 0;
  function playNextTTS() {
    if (idx < ttsQueue.length) {
      playTTS(ttsQueue[idx], () => {
        idx++;
        playNextTTS();
      });
    } else {
      // 全部 TTS 播完，播放实际歌曲
      interludeActive = false;
      nextSong();
    }
  }
  playNextTTS();
}

audio.addEventListener('ended', () => {
  // 忽略歌曲间 TTS 播放结束的 ended 事件
  if (interludeActive) return;

  if (currentIndex < queue.length - 1) {
    // ★ 先播放过渡 TTS，再切歌
    playTransitionToNext();
  } else {
    // 队列完全耗尽（极少发生），等待续播
    console.warn('[player] 队列耗尽，等待续播...');
    updateDJSay('正在为你准备更多歌曲...', '');
    continuationPending = false;
  }
  // 每首歌播完后检查水位
  checkQueueLevel();
});

// 音频加载错误处理（URL 过期、网络中断等）
audio.addEventListener('error', () => {
  const err = audio.error;
  console.error('[player] 音频播放错误:', err?.code, err?.message, 'src:', audio.src?.substring(0, 80));
  // 尝试跳到下一首
  if (currentIndex < queue.length - 1) {
    console.log('[player] 音频错误，跳到队列第', currentIndex + 2, '首');
    nextSong();
  } else {
    updateDJSay('抱歉，这首歌暂时无法播放，试试换一首吧', '');
    continuationPending = false;
  }
  checkQueueLevel();
});

// 进度条点击跳转
document.getElementById('progressBar')?.addEventListener('click', (e) => {
  if (!audio.duration) return;
  const rect = e.currentTarget.getBoundingClientRect();
  const ratio = (e.clientX - rect.left) / rect.width;
  audio.currentTime = ratio * audio.duration;
});

// --- 喜欢 / 收藏 状态 ---

let likedSongs = new Set();       // song_id 或 "name|artist" 集合
let favoritedSongs = new Set();   // 同上

/** 生成歌曲唯一键 */
function songKey(song) {
  if (!song) return null;
  return song.id ? String(song.id) : `${song.name || ''}|${song.artist || ''}`;
}

/** 更新喜欢/收藏按钮的视觉状态 */
function updateActionButtons(song) {
  const btnLike = document.getElementById('btnLike');
  const btnFavorite = document.getElementById('btnFavorite');
  const key = songKey(song);

  if (btnLike) {
    if (key && likedSongs.has(key)) {
      btnLike.innerHTML = '❤️';
      btnLike.classList.add('liked');
    } else {
      btnLike.innerHTML = '🤍';
      btnLike.classList.remove('liked');
    }
  }

  if (btnFavorite) {
    if (key && favoritedSongs.has(key)) {
      btnFavorite.innerHTML = '★';
      btnFavorite.classList.add('favorited');
    } else {
      btnFavorite.innerHTML = '☆';
      btnFavorite.classList.remove('favorited');
    }
  }
}

/** 切换喜欢状态 */
async function toggleLike() {
  const song = queue[currentIndex];
  if (!song || !song.name) return;

  const key = songKey(song);
  const isLiked = likedSongs.has(key);

  try {
    const res = await fetch('/api/like', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        song_id: song.id || null,
        song_name: song.name,
        song_artist: song.artist || '',
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    if (data.liked) {
      likedSongs.add(key);
    } else {
      likedSongs.delete(key);
    }
    updateActionButtons(song);
  } catch (e) {
    console.error('[player] 喜欢操作失败:', e.message);
  }
}

/** 收藏歌曲到歌单 */
async function addToFavorites() {
  const song = queue[currentIndex];
  if (!song || !song.name) return;

  const key = songKey(song);
  if (favoritedSongs.has(key)) {
    // 已收藏，无需重复操作
    console.log('[player] 歌曲已收藏，跳过');
    return;
  }

  try {
    const res = await fetch('/api/favorite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        song_id: song.id || null,
        song_name: song.name,
        song_artist: song.artist || '',
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    if (data.saved || data.already_exists) {
      favoritedSongs.add(key);
      updateActionButtons(song);
    }
  } catch (e) {
    console.error('[player] 收藏操作失败:', e.message);
  }
}

/** 页面加载时预加载喜欢列表 */
async function initActionButtons() {
  try {
    const res = await fetch('/api/like');
    if (res.ok) {
      const data = await res.json();
      (data.likes || []).forEach((s) => {
        const key = s.id ? String(s.id) : `${s.name || ''}|${s.artist || ''}`;
        likedSongs.add(key);
      });
      console.log(`[player] 已加载 ${likedSongs.size} 首喜欢歌曲`);
    }
  } catch (e) {
    console.error('[player] 加载喜欢列表失败:', e.message);
  }

  // 更新当前歌曲按钮状态
  if (currentIndex >= 0 && queue[currentIndex]) {
    updateActionButtons(queue[currentIndex]);
  }
}

// --- 按钮事件 ---

document.getElementById('btnPlay')?.addEventListener('click', togglePlay);
document.getElementById('btnNext')?.addEventListener('click', nextSong);
document.getElementById('btnPrev')?.addEventListener('click', prevSong);
document.getElementById('btnLike')?.addEventListener('click', toggleLike);
document.getElementById('btnFavorite')?.addEventListener('click', addToFavorites);

// 音量滑块
document.getElementById('volumeSlider')?.addEventListener('input', (e) => {
  setVolume(Number(e.target.value) / 100);
});

// --- 自动续播 ---

/**
 * 检查队列水位，不足时触发续播
 */
function checkQueueLevel() {
  if (continuationPending) return;  // 已有续播请求进行中

  const remaining = queue.length - (currentIndex + 1);
  if (remaining <= LOW_QUEUE_THRESHOLD && queue.length > 0) {
    console.log(`[player] 队列剩余 ${remaining} 首，触发续播...`);
    continuationPending = true;
    requestContinuation();
  }
}

/**
 * 请求服务端续播
 */
async function requestContinuation() {
  const themeInfo = window._aiaudioContinuation || {};

  try {
    const response = await fetch('/api/continue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        previousTheme: themeInfo.theme_tag || '',
        lastSegue: themeInfo.segue || '',
      }),
    });

    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const data = await response.json();

    // 存储主题信息供下一次续播使用
    window._aiaudioContinuation = {
      theme_tag: data.theme_tag || '',
      segue: data.segue || '',
      segue_audio_url: data.segue_audio_url || '',
    };

    // ★ 将上一批 segue 收尾语注入当前队尾歌曲的 outro
    const prevSegueAudioUrl = themeInfo.segue_audio_url || '';
    if (prevSegueAudioUrl && queue.length > 0) {
      const lastQueuedSong = queue[queue.length - 1];
      if (lastQueuedSong && !lastQueuedSong.outro_audio_url) {
        lastQueuedSong.outro_audio_url = prevSegueAudioUrl;
      }
    }

    if (data.play && data.play.length > 0) {
      // ★ 将续播批次 say_audio_url 注入第一首新歌
      if (data.say_audio_url) {
        data.play[0]._continuation_say_audio_url = data.say_audio_url;
      }
      addToQueue(data.play);
    } else {
      console.log('[player] 续播返回空列表，稍后重试');
      continuationPending = false;
      // 30 秒后重试
      setTimeout(() => {
        continuationPending = false;
        checkQueueLevel();
      }, 30000);
    }
  } catch (e) {
    console.error('[player] 续播请求失败:', e);
    continuationPending = false;
    // 10 秒后重试
    setTimeout(() => {
      continuationPending = false;
      checkQueueLevel();
    }, 10000);
  }
}

// --- UP NEXT 待播放栏 ---

let isUpNextExpanded = false;

/**
 * 切换 UP NEXT 展开/收起状态
 */
function toggleUpNext() {
  const collapsed = document.getElementById('upNextCollapsed');
  const expanded = document.getElementById('upNextExpanded');
  const expandHint = document.querySelector('.up-next-expand-hint');

  isUpNextExpanded = !isUpNextExpanded;

  if (isUpNextExpanded) {
    collapsed.style.display = 'none';
    expanded.classList.add('show');
    renderUpNextList();
  } else {
    collapsed.style.display = 'flex';
    expanded.classList.remove('show');
  }
}

/**
 * 渲染折叠状态的预览（显示下一首）
 */
function renderUpNextPreview() {
  const previewEl = document.getElementById('upNextPreview');
  if (!previewEl) return;

  const songNameEl = previewEl.querySelector('.up-next-song-name');

  // 获取下一首歌曲（currentIndex + 1）
  const nextSong = queue[currentIndex + 1];

  if (nextSong) {
    songNameEl.textContent = nextSong.name || '未知歌曲';
  } else if (queue.length > 0) {
    songNameEl.textContent = '队列即将结束';
  } else {
    songNameEl.textContent = '等待播放';
  }
}

/**
 * 渲染展开状态的播放列表
 * 显示：当前播放 + 接下来2首 + 之前播放的历史
 */
function renderUpNextList() {
  const listEl = document.getElementById('upNextList');
  if (!listEl) return;

  listEl.innerHTML = '';

  // 1. 之前播放过的歌曲（倒序显示，最新的在前面）
  for (let i = currentIndex - 1; i >= 0; i--) {
    const song = queue[i];
    const item = createUpNextItem(song, i, 'past');
    listEl.appendChild(item);
  }

  // 2. 当前正在播放的歌曲
  if (currentIndex >= 0 && currentIndex < queue.length) {
    const song = queue[currentIndex];
    const item = createUpNextItem(song, currentIndex, 'playing');
    listEl.appendChild(item);
  }

  // 3. 接下来要播放的歌曲（显示接下来的2首）
  for (let i = currentIndex + 1; i <= Math.min(currentIndex + 2, queue.length - 1); i++) {
    const song = queue[i];
    const item = createUpNextItem(song, i, 'upcoming');
    listEl.appendChild(item);
  }

  // 如果队列为空，显示空状态
  if (listEl.children.length === 0) {
    const emptyItem = document.createElement('div');
    emptyItem.className = 'up-next-item';
    emptyItem.style.justifyContent = 'center';
    emptyItem.style.color = 'var(--text-secondary)';
    emptyItem.style.fontSize = '0.85rem';
    emptyItem.textContent = '暂无播放列表';
    listEl.appendChild(emptyItem);
  }

  // 滚动到即将播放歌曲的位置（列表底部）
  setTimeout(() => {
    listEl.scrollTop = listEl.scrollHeight;
  }, 0);
}

/**
 * 创建 UP NEXT 列表项
 * @param {Object} song - 歌曲对象
 * @param {number} index - 在队列中的索引
 * @param {string} type - 'past' | 'playing' | 'upcoming'
 */
function createUpNextItem(song, index, type) {
  const item = document.createElement('div');
  item.className = 'up-next-item';

  if (type === 'playing') {
    item.classList.add('playing');
  }

  // 状态图标
  const statusEl = document.createElement('div');
  statusEl.className = 'up-next-item-status';
  if (type === 'playing') {
    statusEl.classList.add('playing-icon');
    statusEl.textContent = '▶';
  } else {
    statusEl.classList.add('queue-number');
    if (type === 'past') {
      statusEl.textContent = '✓';
    } else {
      statusEl.textContent = (index - currentIndex);
    }
  }
  item.appendChild(statusEl);

  // 封面缩略图
  const thumbEl = document.createElement('div');
  thumbEl.className = 'up-next-item-thumb';
  if (song?.picUrl) {
    const img = document.createElement('img');
    img.src = song.picUrl;
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    thumbEl.appendChild(img);
  } else {
    thumbEl.textContent = '🎵';
  }
  item.appendChild(thumbEl);

  // 歌曲信息
  const infoEl = document.createElement('div');
  infoEl.className = 'up-next-item-info';

  const nameEl = document.createElement('div');
  nameEl.className = 'up-next-item-name';
  if (type === 'past') {
    nameEl.classList.add('up-next-item-past');
  }
  nameEl.textContent = song?.name || '未知歌曲';
  infoEl.appendChild(nameEl);

  const artistEl = document.createElement('div');
  artistEl.className = 'up-next-item-artist';
  artistEl.textContent = song?.artist || '';
  infoEl.appendChild(artistEl);

  item.appendChild(infoEl);

  // 点击跳转到该歌曲（仅对当前播放之后且有 URL 的歌曲有效）
  if (type === 'upcoming' && song?.url) {
    item.addEventListener('click', () => {
      currentIndex = index;
      playSong(queue[currentIndex]);
      renderUpNextPreview();
      renderUpNextList();
    });
  }

  return item;
}

// UP NEXT 展开/收起事件
document.getElementById('upNextCollapsed')?.addEventListener('click', toggleUpNext);
document.getElementById('upNextCollapseBtn')?.addEventListener('click', toggleUpNext);

// 在以下时机更新 UP NEXT 预览：
// - 播放新歌曲时
// - 队列变化时

// 导出
window.AIaudioPlayer = {
  playSong,
  togglePlay,
  nextSong,
  prevSong,
  setQueue,
  addToQueue,
  updateDJSay,
  loadLyrics,
  checkQueueLevel,
  requestContinuation,
  toggleUpNext,
  renderUpNextPreview,
  renderUpNextList,
  savePlayerState,
  restorePlayerState,
  initPlayer,
  hasQueue,
};
