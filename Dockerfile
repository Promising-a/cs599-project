# AIaudio — 个人 AI 音乐电台
# Node.js 运行环境

FROM node:22-alpine

# 安装 Claude CLI（如可用）
# 注意：Claude CLI 需要单独安装配置
# RUN npm install -g @anthropic-ai/claude-code

WORKDIR /app

# 复制依赖文件
COPY package.json package-lock.json* ./

# 安装依赖（跳过 better-sqlite3 原生编译）
RUN npm install --omit=optional

# 复制项目文件
COPY . .

# 创建数据目录
RUN mkdir -p data/state pwa/assets/tts

# 暴露端口
EXPOSE 8080

# 健康检查
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "require('http').get('http://localhost:8080/api/health', (r) => {process.exit(r.statusCode === 200 ? 0 : 1)})"

# 启动
CMD ["node", "server/index.js"]
