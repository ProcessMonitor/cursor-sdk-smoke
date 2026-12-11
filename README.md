# cursor-sdk-smoke

用 `@cursor/sdk`（Grok Build / Cursor）：① 探针 ② **OpenAI 兼容网关**（`/v1/models`、`/v1/chat/completions`，含流式；或用代理模式转发 `/v1/*`）。

## 模型可用性（2026-12-11 实测）

| 模型 | 本机（中国出口） | 美国出口 |
|---|---|---|
| `grok-4.6` / `grok-4.5` | ✅ | ✅ |
| `composer-2.5` / `auto` / `default` | ✅ | ✅ |
| `grok-4.7` | ❌ 团队管理员屏蔽 | ❌ 同 |
| **`claude-*` / `gpt-*` / `gemini-*`** | ❌ 地域不支持 | ✅ **可用** |

**结论：Claude/GPT/Gemini 的地域限制按「实际请求出口 IP」判定**（`account/regions`）：
- **云端 agent**：请求走本进程出网 → 经**美国代理/海外主机**即可解锁。
- **本地 agent**：子进程不读 `HTTP(S)_PROXY` → 需整机出口在支持区域。

## 用法

### A. 本地（经美国代理，解锁全部模型）

```bash
npm i
# 让 node 走你的本地代理（Clash/V2Ray 的 mixed 端口，如 7897），并启用云端 agent
export NODE_USE_ENV_PROXY=1
export HTTPS_PROXY=http://127.0.0.1:7897
export HTTP_PROXY=http://127.0.0.1:7897

AGENT_MODE=cloud PORT=3000 node --env-file=.env server.mjs
# 任意 OpenAI 客户端指向 http://localhost:3000/v1，model 填 claude-sonnet-5 / gpt-5.6-sol / grok-4.6 ...
```

> `@cursor/sdk` 会自动读取 `GROK_BUILD_API_KEY`。本机代理端口用 `lsof -iTCP -sTCP:LISTEN -P | grep 127.0.0.1` 找（Clash 常见 7897）。

### B. 部署到海外主机（Render，美国区）

见 `render.yaml`：`region: oregon` + `AGENT_MODE=cloud`。部署后服务自身出口即美国，无需代理：

```bash
curl https://<service>.onrender.com/                                  # 看出口 IP/地区
curl https://<service>.onrender.com/v1/chat/completions -H 'content-type: application/json' \
  -d '{"model":"claude-sonnet-5","messages":[{"role":"user","content":"hi"}]}'
```

### C. 探针

```bash
node --env-file=.env smoke.mjs
AGENT_MODE=cloud MODEL_ID=claude-sonnet-5 node --env-file=.env prompt.mjs
node --env-file=.env openai-compat-test.mjs   # 用官方 openai 客户端验证兼容性
```

## 环境变量

| 变量 | 说明 |
|---|---|
| `GROK_BUILD_API_KEY` / `CURSOR_API_KEY` | 必填（`@cursor/sdk` 自动读取） |
| `AGENT_MODE` | `cloud`（默认，随进程出网、无需本地二进制）\| `local`（起子进程，需整机在支持区域） |
| `UPSTREAM_BASE_URL` | 设置后进入**代理模式**：`/v1/*` 原样转发到该上游（保留方法/头/体，SSE 边收边发） |
| `DEFAULT_MODEL` | 请求未带 `model` 时的默认模型（默认 `composer-2.5`） |
| `PORT` | 监听端口（Render 自动注入） |

## 文件

- `server.mjs`：OpenAI 兼容网关（SDK 模式 + 代理模式）。
- `smoke.mjs` / `prompt.mjs`：探针；`openai-compat-test.mjs`：官方客户端验证。
- `Dockerfile` / `render.yaml`：容器 / Render 部署（美国区）。
- `index.js` / `s.yaml`：阿里云 FC 处理器（备选；注意其出口在国内，claude/gpt 仍受限）。

## 平台可行性

- ✅ 能跑：任何 Docker/Node 容器（Render、Fly.io、Cloud Run、阿里云 FC 自定义容器…）。
- ❌ 不能跑：Supabase Edge（Deno）、Cloudflare/Vercel Edge（V8 isolate）——SDK 需 Node。
