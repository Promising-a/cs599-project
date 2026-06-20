/**
 * WebSocket 连接管理
 * 管理与服务端 /stream 的连接，接收实时推送
 */

const WS_URL = `ws://${location.host}/stream`;

let ws = null;
let reconnectTimer = null;
let listeners = {};
let reconnectAttempts = 0;
const MAX_RECONNECT = 10;

function connect() {
  if (ws && ws.readyState === WebSocket.OPEN) return;

  try {
    ws = new WebSocket(WS_URL);
  } catch (e) {
    console.error('[ws] 连接失败:', e);
    scheduleReconnect();
    return;
  }

  ws.onopen = () => {
    console.log('[ws] 已连接');
    reconnectAttempts = 0;
    updateStatus(true);
  };

  ws.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data);
      handleMessage(msg);
    } catch {
      // 非 JSON 消息忽略
    }
  };

  ws.onclose = () => {
    console.log('[ws] 断开');
    updateStatus(false);
    scheduleReconnect();
  };

  ws.onerror = () => {
    updateStatus(false);
  };
}

function scheduleReconnect() {
  if (reconnectAttempts >= MAX_RECONNECT) return;
  if (reconnectTimer) clearTimeout(reconnectTimer);

  const delay = Math.min(1000 * Math.pow(2, reconnectAttempts), 30000);
  reconnectAttempts++;
  console.log(`[ws] ${delay / 1000}s 后重连 (第 ${reconnectAttempts} 次)`);

  reconnectTimer = setTimeout(connect, delay);
}

function handleMessage(msg) {
  const { type, ...data } = msg;

  // 心跳
  if (type === 'ping') {
    ws.send(JSON.stringify({ type: 'pong' }));
    return;
  }

  // 通知订阅者
  (listeners[type] || []).forEach((fn) => fn(data));
  // 通用通知
  (listeners['*'] || []).forEach((fn) => fn(msg));
}

function on(type, fn) {
  if (!listeners[type]) listeners[type] = [];
  listeners[type].push(fn);
}

function off(type, fn) {
  if (!listeners[type]) return;
  listeners[type] = listeners[type].filter((f) => f !== fn);
}

function updateStatus(connected) {
  // 新界面的连接状态元素
  const statusEl = document.getElementById('connectionStatus');
  if (statusEl) {
    statusEl.textContent = connected ? 'Connected to AIaudio server' : 'Connection lost';
    statusEl.style.color = connected ? '' : '#ff4444';
  }
  
  // 旧界面兼容（保留）
  const navStatusEl = document.getElementById('navStatus');
  if (navStatusEl) {
    navStatusEl.className = 'nav-status ' + (connected ? 'connected' : 'disconnected');
    navStatusEl.title = connected ? '已连接' : '未连接';
  }
}

// 自动连接
connect();

window.AIaudioWS = { connect, on, off };