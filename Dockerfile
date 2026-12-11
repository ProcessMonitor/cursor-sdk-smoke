# OpenAI 兼容网关（@cursor/sdk 后端）。适配 Render / 阿里云 FC 自定义容器 / 任意容器平台。
FROM node:22-slim

WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --omit=dev

COPY server.mjs smoke.mjs prompt.mjs index.js README.md ./

ENV PORT=3000
ENV DEFAULT_MODEL=composer-2.5
ENV AGENT_MODE=cloud
EXPOSE 3000
CMD ["node", "server.mjs"]
