/**
 * 主应用逻辑
 * 三层界面初始化、粒子系统、波浪动画、时钟更新
 */

// --- 星星系统 ---
function initStars() {
  const container = document.getElementById('stars');
  if (!container) return;

  const starCount = 40;
  for (let i = 0; i < starCount; i++) {
    const star = document.createElement('div');
    star.className = 'star';
    star.style.left = `${Math.random() * 100}%`;
    star.style.top = `${Math.random() * 100}%`;
    star.style.width = `${2 + Math.random() * 3}px`;
    star.style.height = star.style.width;
    star.style.animationDelay = `${Math.random() * 3}s`;
    star.style.animationDuration = `${2 + Math.random() * 2}s`;
    container.appendChild(star);
  }
}

// --- 时间段检测 ---
function getTimePeriod() {
  const hour = new Date().getHours();
  
  // 清晨: 6:00-8:00
  if (hour >= 6 && hour < 8) {
    return 'dawn';
  }
  // 白天: 8:00-17:00
  if (hour >= 8 && hour < 17) {
    return 'day';
  }
  // 黄昏: 17:00-20:00
  if (hour >= 17 && hour < 20) {
    return 'dusk';
  }
  // 夜晚: 20:00-6:00
  return 'night';
}

// --- 更新时间主题 ---
function updateTimeTheme(period) {
  if (!period) period = getTimePeriod();
  const body = document.body;

  // 移除所有时间段类
  body.classList.remove('time-dawn', 'time-day', 'time-dusk', 'time-night');

  // 添加当前时间段类
  body.classList.add(`time-${period}`);

  // 同步更新浏览器主题色（状态栏/标题栏颜色）
  const themeColors = {
    dawn: '#2d1f3d',
    day: '#a8d4ee',
    dusk: '#1f1022',
    night: '#0a0a0f'
  };
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', themeColors[period] || themeColors.night);
  }

  // 同步更新时间段切换器的激活状态
  const periodBtns = document.querySelectorAll('.period-btn');
  periodBtns.forEach(btn => {
    btn.classList.toggle('active', btn.dataset.period === period);
  });
}

// --- 时间段切换器初始化 ---
function initPeriodSwitch() {
  const periodBtns = document.querySelectorAll('.period-btn');
  periodBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const period = btn.dataset.period;
      updateTimeTheme(period);
    });
  });
}

// --- 粒子系统 ---
function initParticles() {
  const container = document.getElementById('particles');
  if (!container) return;

  const particleCount = 30;
  for (let i = 0; i < particleCount; i++) {
    const particle = document.createElement('div');
    particle.className = 'particle';
    particle.style.left = `${Math.random() * 100}%`;
    particle.style.top = `${Math.random() * 100}%`;
    particle.style.animationDelay = `${Math.random() * 8}s`;
    particle.style.animationDuration = `${6 + Math.random() * 4}s`;
    container.appendChild(particle);
  }
}

// --- 波浪动画 ---
function initWaves() {
  const container = document.getElementById('waves');
  if (!container) return;

  const waveCount = 4;
  for (let i = 0; i < waveCount; i++) {
    const wave = document.createElement('div');
    wave.className = 'wave-line';
    wave.style.top = `${20 + i * 20}px`;
    wave.style.animationDelay = `${i * 0.5}s`;
    container.appendChild(wave);
  }
}

// --- 时钟更新 ---
function updateClock() {
  const now = new Date();
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  
  // 更新时钟显示
  const clockEl = document.getElementById('clock');
  if (clockEl) {
    clockEl.textContent = `${hours}:${minutes}`;
  }

  // 更新日期信息
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  
  const dayNameEl = document.getElementById('dayName');
  const dateEl = document.getElementById('date');
  
  if (dayNameEl) {
    dayNameEl.textContent = days[now.getDay()].toUpperCase();
  }
  
  if (dateEl) {
    const dateStr = `${String(now.getDate()).padStart(2, '0')} - ${months[now.getMonth()]} - ${now.getFullYear()}`;
    dateEl.textContent = dateStr;
  }
}

// --- 视图切换（仅保留关闭按钮，导航按钮已移除）---
function initViewNav() {
  const layerChat = document.querySelector('.layer-chat');
  const layerPlayer = document.querySelector('.layer-player');
  const layerProfile = document.getElementById('layerProfile');
  const layerSettings = document.getElementById('layerSettings');

  function switchView(view) {
    const isChat = view === 'chat';
    if (layerChat) layerChat.style.display = isChat ? '' : 'none';
    if (layerPlayer) layerPlayer.style.display = isChat ? '' : 'none';
    if (layerProfile) layerProfile.style.display = view === 'profile' ? '' : 'none';
    if (layerSettings) layerSettings.style.display = view === 'settings' ? '' : 'none';
    document.dispatchEvent(new CustomEvent('viewChange', { detail: view }));
  }

  // 关闭按钮（profile/settings 面板保留在 DOM 中，关闭时切回对话视图）
  document.getElementById('btnCloseProfile')?.addEventListener('click', () => switchView('chat'));
  document.getElementById('btnCloseSettings')?.addEventListener('click', () => switchView('chat'));
}

// --- 主题切换 ---
function initThemeToggle() {
  const themeBtns = document.querySelectorAll('.theme-btn');
  themeBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      themeBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      // 主题切换逻辑（预留）
      const theme = btn.dataset.theme;
      document.documentElement.setAttribute('data-theme', theme);
      localStorage.setItem('aiaudio-theme', theme);
    });
  });
}

// --- 初始化 ---
document.addEventListener('DOMContentLoaded', () => {
  console.log('🎵 AIaudio PWA 已就绪');

  // 初始化星星系统
  initStars();
  
  // 初始化粒子系统
  initParticles();
  
  // 初始化波浪动画
  initWaves();

  // 初始化时间段切换器
  initPeriodSwitch();
  
  // 更新时间主题（根据当前时间）
  updateTimeTheme();
  
  // 更新时钟
  updateClock();
  setInterval(updateClock, 1000);
  
  // 初始化主题切换
  initThemeToggle();

  // 注册 Service Worker

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .register('/service-worker.js')
      .then(() => console.log('[sw] 已注册'))
      .catch((e) => console.error('[sw] 注册失败:', e));
  }

  // 默认聚焦输入框
  document.getElementById('chatInput')?.focus();

  // ★ DJ 开场白由 chat.js 的 initChat() 自动调用 /api/greeting 实现

  // WebSocket 监听
  window.AIaudioWS?.on('now_playing', (data) => {
    if (data.song) {
      window.AIaudioPlayer?.playSong(data.song);
    }
  });

  // 定时调度推送 — 后台生成的播放计划
  window.AIaudioWS?.on('scheduled_plan', (data) => {
    console.log('[app] 收到定时调度计划:', data.theme, data.songs?.length, '首');
    if (data.songs && data.songs.length > 0) {
      window.AIaudioPlayer?.addToQueue(data.songs);
    }
    if (data.say) {
      window.AIaudioPlayer?.updateDJSay(data.say, data.theme || '');
    }
  });
});

// 键盘快捷键
document.addEventListener('keydown', (e) => {
  // 空格键：播放/暂停（不在输入框中时）
  if (
    e.code === 'Space' &&
    document.activeElement !== document.getElementById('chatInput')
  ) {
    e.preventDefault();
    window.AIaudioPlayer?.togglePlay();
  }
});