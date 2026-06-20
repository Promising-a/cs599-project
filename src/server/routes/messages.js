/**
 * GET /api/messages — 获取对话历史
 *
 * 支持两种模式：
 *   ?mode=today         默认，返回当天消息
 *   ?mode=before&cursor=<ts>  返回指定时间戳之前的消息（加载更多历史）
 *
 * 服务端自动清理 7 天前的旧消息
 */
const express = require("express");
const router = express.Router();
const state = require("../state");

router.get("/", async (req, res) => {
  try {
    const mode = req.query.mode || "today";
    const limit = Math.min(parseInt(req.query.limit) || 50, 200);

    let messages;
    let hasMore = false;
    let cursor = null;

    if (mode === "before" && req.query.cursor) {
      // 加载更早的历史消息
      messages = state.getMessagesBefore(req.query.cursor, limit);

      // 如果返回了 limit 条，可能还有更多
      if (messages.length >= limit) {
        hasMore = true;
        cursor = messages[0]?.timestamp || null;
      }
    } else {
      // 默认模式：只返回当天消息
      messages = state.getTodayMessages();

      // 限制返回数量（取最新的 N 条）
      if (messages.length > limit) {
        messages = messages.slice(-limit);
      }

      // has_more 表示是否存在今天之前的消息
      hasMore = state.hasMessagesBeforeToday();
    }

    // 格式化输出
    const formatted = messages.map((m) => ({
      id: String(m.id),
      role: m.role,
      content: m.content,
      timestamp: m.timestamp,
      metadata: m.metadata || {},
    }));

    res.json({
      messages: formatted,
      has_more: hasMore,
      ...(cursor ? { cursor } : {}),
    });
  } catch (e) {
    console.error("[messages] 读取失败:", e);
    res.status(500).json({ error: "failed to load messages" });
  }
});

// POST /api/messages — 保存消息（供客户端持久化转场词等）
router.post("/", (req, res) => {
  const { role, content, metadata } = req.body || {};
  if (!role || !content) {
    return res.status(400).json({ error: "role 和 content 为必填项" });
  }
  try {
    const msg = state.saveMessage(role, content, metadata || {});
    res.json({ success: true, message: msg });
  } catch (e) {
    console.error("[messages] 保存失败:", e.message);
    res.status(500).json({ error: "保存消息失败" });
  }
});

module.exports = router;
