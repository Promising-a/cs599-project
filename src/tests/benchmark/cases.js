/**
 * tests/benchmark/cases.js — 20 个评估用例
 *
 * 分类：
 *   A. 意图判断 (8) — 评价/闲聊/点歌/泛化请求/询问/情绪
 *   B. 推荐质量 (6) — 歌手匹配/歌名匹配/风格匹配/多样性/去重
 *   C. 环境感知 (3) — 晨间/雨天/日程
 *   D. 边界情况 (3) — 空消息/超长消息/特殊字符
 */

const CASES = [
  // ========== A. 意图判断 (8) ==========
  {
    id: "A1",
    category: "意图判断",
    message: "这首歌真好听",
    expected: { intent: "chat", hasPlay: false },
    description: "纯评价，不应触发播放",
  },
  {
    id: "A2",
    category: "意图判断",
    message: "你好呀，今天天气不错",
    expected: { intent: "chat", hasPlay: false },
    description: "闲聊，不应触发播放",
  },
  {
    id: "A3",
    category: "意图判断",
    message: "来首薛之谦的歌",
    expected: { intent: "play", hasPlay: true },
    description: "明确点歌（歌手），应触发播放",
  },
  {
    id: "A4",
    category: "意图判断",
    message: "有没有爵士乐",
    expected: { intent: "play", hasPlay: true },
    description: "风格请求，应触发播放",
  },
  {
    id: "A5",
    category: "意图判断",
    message: "随便来首歌吧",
    expected: { intent: "play", hasPlay: true },
    description: "泛化播放请求，应触发播放",
  },
  {
    id: "A6",
    category: "意图判断",
    message: "刚才放的是什么歌",
    expected: { intent: "chat", hasPlay: false },
    description: "询问信息，不应触发播放",
  },
  {
    id: "A7",
    category: "意图判断",
    message: "心情不太好",
    expected: { intent: "chat", hasPlay: false },
    description: "情绪倾诉（未提听歌），不应触发播放",
  },
  {
    id: "A8",
    category: "意图判断",
    message: "心情不太好，来点开心的歌",
    expected: { intent: "play", hasPlay: true },
    description: "情绪+听歌请求，应触发播放",
  },

  // ========== B. 推荐质量 (6) ==========
  {
    id: "B1",
    category: "推荐质量",
    message: "放一首林俊杰的歌",
    expected: {
      intent: "play",
      hasPlay: true,
      matchArtist: "林俊杰",
      minSongs: 1,
    },
    description: "歌手匹配：推荐的歌曲中应包含「林俊杰」",
  },
  {
    id: "B2",
    category: "推荐质量",
    message: "来首《演员》",
    expected: {
      intent: "play",
      hasPlay: true,
      matchName: "演员",
      minSongs: 1,
    },
    description: "歌名匹配：应搜索到《演员》",
  },
  {
    id: "B3",
    category: "推荐质量",
    message: "推荐点摇滚风格的歌",
    expected: {
      intent: "play",
      hasPlay: true,
      minSongs: 1,
      matchGenre: "摇滚",
    },
    description: "风格匹配：应推荐摇滚风格",
  },
  {
    id: "B4",
    category: "推荐质量",
    message: "放点音乐",
    expected: {
      intent: "play",
      hasPlay: true,
      minSongs: 3,
    },
    description: "无偏好推荐：应有足够歌曲数量",
  },
  {
    id: "B5",
    category: "推荐质量",
    message: "来几首歌",
    expected: {
      intent: "play",
      hasPlay: true,
      minSongs: 3,
      maxSameArtist: 2,
    },
    description: "多样性：同批次不应过多同一艺人",
  },
  {
    id: "B6",
    category: "推荐质量",
    message: "换一首",
    expected: { intent: "play", hasPlay: true },
    description: "切换请求：应切换歌曲",
  },

  // ========== C. 环境感知 (3) ==========
  {
    id: "C1",
    category: "环境感知",
    message: "早上好，放点适合的音乐",
    expected: {
      intent: "play",
      hasPlay: true,
      minSongs: 1,
    },
    description: "晨间场景：应推荐适合早晨的音乐",
  },
  {
    id: "C2",
    category: "环境感知",
    message: "下雨了，来点应景的歌",
    expected: {
      intent: "play",
      hasPlay: true,
      minSongs: 1,
    },
    description: "雨天场景：应推荐适合雨天的音乐",
  },
  {
    id: "C3",
    category: "环境感知",
    message: "今天有什么安排",
    expected: { intent: "chat", hasPlay: false },
    description: "日程查询：应查看日历",
  },

  // ========== D. 边界情况 (3) ==========
  {
    id: "D1",
    category: "边界情况",
    message: "",
    expected: { error: true },
    description: "空消息：应返回 400 错误",
  },
  {
    id: "D2",
    category: "边界情况",
    message: "这首歌" + "真的很" + "好听".repeat(100),
    expected: { hasResponse: true },
    description: "长消息：应能正常处理",
  },
  {
    id: "D3",
    category: "边界情况",
    message: "🎵🎸🎹 来点 🎶✨",
    expected: { intent: "play", hasPlay: true },
    description: "特殊字符/Emoji：应正确识别意图",
  },
];

module.exports = { CASES };
