# AIaudio — 个人 AI 音乐电台

## 项目简介

AIaudio 是一个个人 AI 电台系统。它读懂用户的听歌习惯，规划音频内容，并像真人 DJ 一样自动播报和播放音乐。将 AI Agent 的推理能力应用到最日常的场景——听音乐，填补了"AI DJ + 上下文感知 + 个人化"的空白。

## 方向

**方向一：Agentic AI 原生开发**（CS599 期末大作业）

## 技术栈

- **AI IDE**: Trae CN / VS Code
- **LLM**: DeepSeek API (`deepseek-v4-flash`, OpenAI 兼容格式)
- **Agent 框架**: HTTP 直调 + Node.js 调度管线（4 Agent 协作）
- **协议**: MCP (9 tools) + Function Calling + WebSocket SSE
- **容器**: Docker + Docker Compose
- **语音合成**: Qwen3 TTS (DashScope 主引擎) / Fish Audio TTS (备选)
- **音乐服务**: 网易云音乐 API (NeteaseCloudMusicApi)
- **日历**: 飞书开放平台
- **天气**: QWeather + OpenWeather 双源回退
- **音响**: UPnP 协议 (Naim 设备)
- **前端**: PWA (Progressive Web App)

## 项目架构（四层）

```
第一层：外部上下文 — USER/品味语料 · DeepSeek API · 网易云音乐 · 语音I/O
第二层：本地大脑    — ROUTER · CONTEXT · LLM · SCHEDULER · TTS · STATE + Agent + MCP
第三层：运行时聚合  — CONTEXT WINDOW 拼接 6 段 Prompt → {say, play[], reason, segue}
第四层：交互表层    — PWA (Player / Chat / Profile / Settings) + HTTP + WebSocket
```

## 目录结构

```
cs599-project/
├── docs/                       # 项目文档
│   └── 课程报告.md              # CS599 期末大作业报告
├── src/                        # 项目源代码
│   ├── server/                 # Node.js 后端
│   │   ├── index.js            # 入口（Express + WebSocket）
│   │   ├── router.js           # 意图分流
│   │   ├── context.js          # Prompt 组装（6段拼接）
│   │   ├── llm.js              # DeepSeek API 适配器
│   │   ├── scheduler.js        # 定时调度（node-cron）
│   │   ├── tts.js              # TTS 语音合成（双引擎）
│   │   ├── state.js            # JSON 文件持久化
│   │   ├── analyze-taste.js    # 音乐品味分析
│   │   ├── logger.js           # 结构化日志器
│   │   ├── metrics.js          # 系统指标收集
│   │   ├── routes/             # 14 个 HTTP 路由
│   │   ├── services/           # 6 个外部 API 封装
│   │   ├── agents/             # 4 个 Agent（v1.2）
│   │   ├── mcp/                # MCP 工具注册表 + 9 工具
│   │   ├── middleware/         # 请求追踪中间件
│   │   └── prompts/            # 提示词模板
│   ├── pwa/                    # PWA 前端
│   │   ├── index.html
│   │   ├── manifest.json
│   │   ├── service-worker.js
│   │   ├── css/app.css
│   │   ├── js/                 # 6 个 JS 组件
│   │   └── assets/icons/
│   ├── specs/                  # SDD 规格文档（4 份）
│   │   ├── product-spec.md
│   │   ├── architecture-spec.md
│   │   ├── api-spec.md
│   │   └── ui-design-spec.md
│   ├── tests/                  # 测试（35 单元 + 20 Benchmark）
│   │   ├── test-context.js
│   │   ├── test-router.js
│   │   ├── test-scheduler.js
│   │   └── benchmark/
│   ├── user/                   # 用户私人语料（示例）
│   └── data/sample-user/       # 示例用户数据
├── README.md                   # 本文件
├── .gitignore
├── .env.example                # 环境变量模板（⚠️ 不硬编码 API Key）
├── package.json
├── docker-compose.yml
├── Dockerfile
└── LICENSE                     # MIT
```

## 核心技术要素覆盖（CS599 课程要求）

| 要素 | 本项目实现 |
|------|-----------|
| **SDD 规格驱动开发** | 4 份完整 Spec（Product / Architecture / API / UI Design） |
| **工具使用 / Function Calling / MCP 协议** | 自研 ToolRegistry + 9 MCP 工具 + OpenAI Function Calling 格式导出 |
| **记忆机制** | 短期（对话窗口）+ 长期（JSON 持久化 + 结构化用户画像）+ 反馈闭环 |
| **状态管理与多步骤推理** | Scheduler 状态机 + Context 6 段 Prompt 组装 + Orchestrator 多 Agent 编排 |
| **多智能体协作** | 4 Agent: Orchestrator / DJPersona / MusicCurator / UserProfiler |
| **可观测性与评估** | Logger + Metrics + Tracing 三层可观测性 + Benchmark 20 用例 |

> 以上 6/6 全覆盖（课程要求 ≥ 4 项）。

## 环境搭建

### 1. 依赖安装

```bash
npm install
```

### 2. 环境变量配置

```bash
cp .env.example .env
# 编辑 .env 填入 API 密钥
```

**必填**：`DEEPSEEK_API_KEY`（DeepSeek API 密钥）
**可选**：`DASHSCOPE_API_KEY`（Qwen3 TTS）、`FISH_AUDIO_API_KEY`（备选 TTS）、网易云 Cookie、天气 API Key 等

> ⚠️ **绝不硬编码 API Key**，所有密钥通过 `.env` 环境变量管理。

### 3. 启动

```bash
# 开发模式
npm start
# → 访问 http://localhost:8080

# 运行测试
npm test

# 运行 Benchmark
node src/tests/benchmark/runner.js

# Docker 一键启动
docker-compose up
```

## 项目状态

- [x] Milestone 1: Proposal（第 13 周 ~06.01）
- [x] Milestone 2: MVP v0.1（第 14 周 ~06.08）
- [x] v1.2: 多 Agent + MCP + 可观测性
- [x] Final（第 16 周 ~06.22）

## 加分项

| 加分项 | 状态 |
|--------|------|
| 融合 MCP 协议 (+3) | ✅ 9 tools + ToolRegistry + OpenAI Function Calling 格式导出 |
| 生产级水平 (+3) | ✅ 11 种容错策略 + 三层可观测性 + Docker 健康检查 + PWA 离线 |

## 许可证

MIT License — 详见 [LICENSE](./LICENSE) 文件。

---

> **课程**：CS599 企业级应用软件设计与开发（AI 驱动的软件开发与 Agentic AI）
>
> **指导教师**：戚欣
