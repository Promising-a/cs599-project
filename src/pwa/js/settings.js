/**
 * 设置视图
 * 保存用户偏好设置
 */

document.getElementById("btnSaveSettings").addEventListener("click", () => {
  const city = document.getElementById("settingCity").value.trim();
  const upnp = document.getElementById("settingUpnp").value.trim();
  const djStyle = document.getElementById("settingDjStyle").value;

  // 保存到 localStorage
  const settings = { city, upnp, djStyle };
  localStorage.setItem("aiaudio_settings", JSON.stringify(settings));

  // 视觉反馈
  const btn = document.getElementById("btnSaveSettings");
  const original = btn.textContent;
  btn.textContent = "✅ 已保存！";
  btn.style.background = "var(--green)";
  setTimeout(() => {
    btn.textContent = original;
    btn.style.background = "";
  }, 2000);
});

// 加载已保存的设置（含自动城市检测）
async function loadSettings() {
  const cityInput = document.getElementById("settingCity");

  // 先恢复已保存的设置
  let hasSavedCity = false;
  try {
    const saved = JSON.parse(localStorage.getItem("aiaudio_settings"));
    if (saved) {
      if (saved.city) {
        cityInput.value = saved.city;
        hasSavedCity = true;
      }
      if (saved.upnp) document.getElementById("settingUpnp").value = saved.upnp;
      if (saved.djStyle) document.getElementById("settingDjStyle").value = saved.djStyle;
    }
  } catch {}

  // 如果没有保存过城市，尝试 IP 自动检测
  if (!hasSavedCity && (!cityInput.value || cityInput.value === "北京")) {
    try {
      const resp = await fetch("/api/location");
      const data = await resp.json();
      if (data.detected && data.city) {
        cityInput.value = data.city;
        // 自动保存到 localStorage，无需用户手动点击保存
        const current = JSON.parse(
          localStorage.getItem("aiaudio_settings") || "{}"
        );
        current.city = data.city;
        localStorage.setItem("aiaudio_settings", JSON.stringify(current));
        // 视觉反馈：绿色边框闪烁
        cityInput.style.borderColor = "var(--green, #4caf50)";
        cityInput.placeholder = `已自动检测: ${data.city}`;
        setTimeout(() => {
          cityInput.style.borderColor = "";
        }, 3000);
        console.log("[settings] 自动检测城市:", data.city);
      }
    } catch (e) {
      console.warn("[settings] 自动检测城市失败:", e);
    }
  }
}

// 暴露到全局，供 app.js 启动时调用
window.loadSettings = loadSettings;

// 切换到此视图时加载
document.addEventListener("viewChange", (e) => {
  if (e.detail === "settings") {
    loadSettings();
  }
});
