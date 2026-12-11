# cursor-sdk-smoke

用 `@cursor/sdk`（Grok Build / Cursor）做两件事：

1. **探针**：验证 key 是否可用、列出可用模型、实测调用。
2. **OpenAI 兼容网关**：把 Cursor/Grok 包装成 OpenAI 接口（`/v1/models`、`/v1/chat/completions`，含流式），或用代理模式把 `/v1/*` 原样转发到指定上游。

## 结论（本机实测 2026-12-11）

key：`grok_9a035…3972`（`GROK_BUILD_API_KEY`）

- `Cursor.me()` ✅ → 用户 `Zhangle Xie / xie.zhangle.edgar@vertiv.com`
- `Cursor.models.list()` ✅ → **50 个模型**
- 实际调用：

| 模型 | 结果 |
|---|---|
| `auto` / `default` / `composer-2.5` | ✅ 可用 |
| `grok-4.7` | ❌ `MODEL_BLOCKED`（团队管理员屏蔽） |
| `claude-*` / `gpt-*` / `gemini-*` | ❌ `Model not available：provider 在本地区不受支持`（**地域限制**） |

> 地域限制由**出网区域**决定。本机区域不支持 claude/gpt/gemini；换到海外 FaaS（Render 等）复测可能可用。

## 本地运行

```bash
npm i

# 1) 探针
node --env-file=.env smoke.mjs
RUN_PROMPT=1 MODEL_ID=composer-2.5 node --env-file=.env smoke.mjs

# 2) OpenAI 兼容网关
PORT=3000 node --env-file=.env server.mjs
#   浏览器访问 http://localhost:3000/          → key/出口IP/模型列表
#   curl http://localhost:3000/v1/models
#   curl http://localhost:3000/v1/chat/completions -H 'content-type: application/json' \
#        -d '{"model":"composer-2.5","messages":[{"role":"user","content":"hi"}]}'

# 3) 用官方 openai 客户端验证兼容性
node --env-file=.env openai-compat-test.mjs
```

`.env`（已 gitignore）：`GROK_BUILD_API_KEY=grok_...`

## 环境变量

| 变量 | 说明 |
|---|---|
| `GROK_BUILD_API_KEY` / `CURSOR_API_KEY` | SDK 模式必填（`@cursor/sdk` 自动读取） |
| `UPSTREAM_BASE_URL` | 设置后进入**代理模式**：`/v1/*` 原样转发到该上游（保留方法/头/体，SSE 边收边发） |
| `DEFAULT_MODEL` | 请求未带 `model` 时的默认模型（默认 `composer-2.5`） |
| `PORT` | 监听端口（Render 自动注入） |

## 部署到 Render（免费）

1. 把本目录推到你自己的 GitHub/GitLab 仓库。
2. Render → **New +** → **Blueprint**（读 `render.yaml`）或 **Web Service**（Runtime: Docker）。
3. 在服务环境变量里填 `GROK_BUILD_API_KEY`（`render.yaml` 里 `sync:false`，不入库）。
4. Deploy 后访问 `https://<service>.onrender.com/` 看探针结果，`/v1/chat/completions` 即 OpenAI 接口。

> 其它可跑 `@cursor/sdk` 的平台：任何 Docker/Node 容器（阿里云 FC 自定义容器、Fly.io、Koyeb…）。
> **不能**跑的平台：Supabase Edge（Deno）、Cloudflare/Vercel Edge（V8 isolate）——SDK 需要 Node + 原生二进制。

## 文件

- `smoke.mjs` / `prompt.mjs`：探针。
- `server.mjs`：OpenAI 兼容网关（SDK 模式 + 代理模式）。
- `openai-compat-test.mjs`：用官方 `openai` 客户端验证兼容性。
- `index.js` / `s.yaml`：阿里云 FC 处理器（备选部署）。
- `Dockerfile` / `render.yaml`：容器 / Render 部署。
