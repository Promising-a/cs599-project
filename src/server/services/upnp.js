/**
 * services/upnp.js — UPnP 音响控制
 *
 * 通过 SSDP 发现局域网 UPnP 设备，支持：
 *   discover()         — 发现设备
 *   play(device, url)  — 推送音频 URL 播放
 *   pause(device)      — 暂停
 *   setVolume(device, n) — 音量控制
 */

const { EventEmitter } = require("events");

const TARGET_DEVICE = process.env.UPNP_DEVICE_NAME || "Naim";
let discoveredDevices = [];

// 尝试加载 SSDP 模块
let ssdp = null;
try {
  ssdp = require("node-ssdp");
} catch (e) {
  console.warn("[upnp] node-ssdp 未安装，UPnP 功能不可用");
}

/**
 * 发现局域网 UPnP 设备
 * @param {number} timeout - 搜索超时 ms，默认 5000
 * @returns {Promise<Array>} 发现的设备列表
 */
async function discover(timeout = 5000) {
  if (!ssdp) {
    console.warn("[upnp] UPnP 不可用，返回模拟设备");
    return mockDevices();
  }

  return new Promise((resolve) => {
    const devices = [];
    const client = new ssdp.Client();

    client.on("response", (headers, statusCode, rinfo) => {
      const device = {
        ip: rinfo.address,
        port: rinfo.port,
        name: headers.SERVER || "Unknown",
        location: headers.LOCATION || "",
        usn: headers.USN || "",
      };
      if (!devices.find((d) => d.usn === device.usn)) {
        devices.push(device);
      }
    });

    client.search("urn:schemas-upnp-org:device:MediaRenderer:1");

    setTimeout(() => {
      client.stop();
      discoveredDevices = devices;
      resolve(devices);
    }, timeout);
  });
}

/**
 * 查找目标设备
 */
function findTargetDevice() {
  return (
    discoveredDevices.find((d) => d.name.includes(TARGET_DEVICE)) ||
    discoveredDevices[0] ||
    null
  );
}

/**
 * 推送音频 URL 到设备播放
 * @param {Object} device - 设备对象
 * @param {string} audioUrl - 音频 URL
 */
async function play(device, audioUrl) {
  if (!ssdp || !device) {
    console.log(`[upnp mock] 播放: ${audioUrl}`);
    return { success: true, mock: true };
  }

  try {
    // 通过 SOAP 发送 AVTransport SetAVTransportURI
    const soapBody = buildSOAP("SetAVTransportURI", {
      InstanceID: 0,
      CurrentURI: audioUrl,
      CurrentURIMetaData: "",
    }, "AVTransport");

    const response = await sendSOAP(device, soapBody, "AVTransport", "SetAVTransportURI");
    console.log(`[upnp] 推流成功: ${audioUrl}`);
    return { success: true, response };
  } catch (e) {
    console.error("[upnp] 推流失败:", e.message);
    return { success: false, error: e.message };
  }
}

/**
 * 暂停播放
 */
async function pause(device) {
  if (!ssdp || !device) {
    console.log("[upnp mock] 暂停");
    return { success: true, mock: true };
  }

  try {
    const soapBody = buildSOAP("Pause", { InstanceID: 0 }, "AVTransport");
    await sendSOAP(device, soapBody, "AVTransport", "Pause");
    return { success: true };
  } catch (e) {
    console.error("[upnp] 暂停失败:", e.message);
    return { success: false, error: e.message };
  }
}

/**
 * 设置音量
 * @param {number} volume - 0-100
 */
async function setVolume(device, volume) {
  if (!ssdp || !device) {
    console.log(`[upnp mock] 音量: ${volume}`);
    return { success: true, mock: true };
  }

  try {
    const soapBody = buildSOAP("SetVolume", {
      InstanceID: 0,
      Channel: "Master",
      DesiredVolume: volume,
    }, "RenderingControl");
    await sendSOAP(device, soapBody, "RenderingControl", "SetVolume");
    return { success: true };
  } catch (e) {
    console.error("[upnp] 音量设置失败:", e.message);
    return { success: false, error: e.message };
  }
}

// ---- SOAP 辅助 ----

function buildSOAP(action, params, serviceType = "AVTransport") {
  const paramXML = Object.entries(params)
    .map(([k, v]) => `<${k}>${v}</${k}>`)
    .join("");
  const serviceURN = `urn:schemas-upnp-org:service:${serviceType}:1`;
  return `<?xml version="1.0"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">
  <s:Body>
    <u:${action} xmlns:u="${serviceURN}">
      ${paramXML}
    </u:${action}>
  </s:Body>
</s:Envelope>`;
}

async function sendSOAP(device, body, serviceType, action) {
  const axios = require("axios");
  const controlURL = device.location.replace(/\/$/, "") + "/" + serviceType + "/control";
  const serviceURN = `urn:schemas-upnp-org:service:${serviceType}:1`;
  return axios.post(controlURL, body, {
    headers: {
      "Content-Type": "text/xml; charset=utf-8",
      SOAPACTION: `"${serviceURN}#${action}"`,
    },
    timeout: 5000,
  });
}

// 模拟设备
function mockDevices() {
  return [
    {
      ip: "192.168.1.100",
      port: 49152,
      name: TARGET_DEVICE,
      location: "http://192.168.1.100:49152/description.xml",
      usn: "uuid:mock-naim-001",
    },
  ];
}

module.exports = { discover, findTargetDevice, play, pause, setVolume };
