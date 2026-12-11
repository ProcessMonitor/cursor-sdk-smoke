// OpenAI 兼容网关（小测试项目）——两种后端模式：
//
//  1) SDK 模式（默认）：把 @cursor/sdk（Cursor/Grok Build）包装成 OpenAI 接口
//       GET  /v1/models             → OpenAI 模型列表
//       POST /v1/chat/completions   → 转发到 Cursor/Grok（支持 stream:true）
//  2) 代理模式：设置 UPSTREAM_BASE_URL 后，所有 /v1/* 请求原样转发到该上游
//     （保留方法/头/体，SSE 边收边发）。
//
// 另有：GET /healthz、GET /（人看的探针：出口 IP/地区、key 校验、模型列表）。
//
// 环境变量：
//   GROK_BUILD_API_KEY | CURSOR_API_KEY   必填（SDK 模式）
//   UPSTREAM_BASE_URL                     可选；设置则启用代理模式
//   DEFAULT_MODEL                         可选；请求未带 model 时的默认模型
//   PORT                                  由平台注入（默认 3000）
import http from "node:http";
import { Cursor, Agent, tempFs } from "@cursor/sdk";

const apiKey = process.env.GROK_BUILD_API_KEY || process.env.CURSOR_API_KEY || "";
const UPSTREAM = process.env.UPSTREAM_BASE_URL || "";
const DEFAULT_MODEL = process.env.DEFAULT_MODEL || "composer-2.5";
const PORT = process.env.PORT || 3000;
// 云端 agent（默认）：模型在 Cursor 侧跑，客户端只发 HTTP —— 请求走本进程出网，
//   因此经美国代理/海外主机时可解锁 claude/gpt。
// 本地 agent：起子进程，子进程一般不读 HTTP(S)_PROXY —— 需整机出口在支持区域。
const AGENT_MODE = (process.env.AGENT_MODE || "cloud").toLowerCase();

const now = () => Math.floor(Date.now() / 1000);
const cid = () => "chatcmpl-" + Math.random().toString(36).slice(2, 12);

async function egress() {
  try {
    const r = await fetch("https://ipinfo.io/json", { signal: AbortSignal.timeout(4000) });
    return await r.json();
  } catch (e) {
    return { error: String(e) };
  }
}

// ---------- /v1/models ----------
async function listModels() {
  const models = await Cursor.models.list({ apiKey });
  return {
    object: "list",
    data: models.map((m) => ({
      id: m.id,
      object: "model",
      created: 0,
      owned_by: "cursor",
      display_name: m.displayName,
      aliases: m.aliases || [],
    })),
  };
}

// ---------- messages -> 单一 prompt ----------
function messagesToPrompt(messages = []) {
  const lines = [];
  for (const m of messages) {
    const content =
      typeof m.content === "string"
        ? m.content
        : Array.isArray(m.content)
          ? m.content.map((p) => p?.text || "").join("")
          : "";
    if (!content) continue;
    if (m.role === "system") lines.push(`System: ${content}`);
    else if (m.role === "assistant") lines.push(`Assistant: ${content}`);
    else lines.push(`User: ${content}`);
  }
  return lines.join("\n\n");
}

const modelOpts = (modelId) => {
  const o = { apiKey, model: { id: modelId } };
  if (AGENT_MODE === "local") {
    o.local = {
      fs: tempFs({ "/AGENTS.md": "You are a helpful assistant. Answer directly and concisely." }),
      reportedWorkspacePath: "/repo",
    };
  } else {
    // 云端 agent：无需本地二进制/沙箱，随本进程出网（便于经代理/海外主机解锁 claude/gpt）。
    o.cloud = { repos: [] };
  }
  return o;
};

function openaiError(message, code, status = 502) {
  return { status, body: { error: { message: String(message), type: "upstream_error", code: code || "upstream_error" } } };
}

// ---------- POST /v1/chat/completions (SDK) ----------
async function chatCompletionsSDK(req, res, bodyBuf) {
  let req_ = {};
  try { req_ = JSON.parse(bodyBuf.toString("utf8") || "{}"); } catch { /* ignore */ }
  const modelId = req_.model || DEFAULT_MODEL;
  const prompt = messagesToPrompt(req_.messages);
  const stream = req_.stream === true;

  const emitError = (status, e) => {
    res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ error: { message: e?.message || String(e), type: "upstream_error", code: e?.code || "upstream_error" } }));
  };

  if (stream) {
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    });
    const id = cid();
    const send = (delta, finish = null) =>
      res.write(`data: ${JSON.stringify({ id, object: "chat.completion.chunk", created: now(), model: modelId, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
    let agent;
    try {
      send({ role: "assistant", content: "" });
      agent = await Agent.create(modelOpts(modelId));
      const run = await agent.send(prompt);
      for await (const msg of run.stream()) {
        if (msg.type === "assistant" && msg.message?.content) {
          for (const b of msg.message.content) {
            if (b.type === "text" && b.text) send({ content: b.text });
          }
        }
      }
      const result = await run.wait();
      if (result.status === "error") send({ content: `\n[error: ${result.error?.message || "run failed"}]` });
      send({}, "stop");
    } catch (e) {
      send({ content: `[error: ${e?.message || e}]` });
      send({}, "stop");
    } finally {
      res.write("data: [DONE]\n\n");
      res.end();
      try { await agent?.close(); } catch { /* ignore */ }
    }
    return;
  }

  try {
    const result = await Agent.prompt(prompt, modelOpts(modelId));
    if (result.status === "error") {
      return emitError(502, result.error || new Error("run failed"));
    }
    res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
    res.end(
      JSON.stringify({
        id: cid(),
        object: "chat.completion",
        created: now(),
        model: modelId,
        choices: [{ index: 0, message: { role: "assistant", content: result.result || "" }, finish_reason: "stop" }],
        usage: {
          prompt_tokens: result.usage?.inputTokens ?? 0,
          completion_tokens: result.usage?.outputTokens ?? 0,
          total_tokens: (result.usage?.inputTokens ?? 0) + (result.usage?.outputTokens ?? 0),
        },
      }),
    );
  } catch (e) {
    emitError(502, e);
  }
}

// ---------- 代理模式：/v1/* 原样转发 ----------
async function proxy(req, res, bodyBuf) {
  const target = UPSTREAM.replace(/\/$/, "") + req.url;
  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) {
    if (["host", "content-length", "connection"].includes(k.toLowerCase())) continue;
    headers[k] = v;
  }
  let up;
  try {
    up = await fetch(target, {
      method: req.method,
      headers,
      body: ["GET", "HEAD"].includes(req.method) ? undefined : bodyBuf,
    });
  } catch (e) {
    res.writeHead(502, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: { message: `proxy upstream error: ${e?.message || e}`, type: "upstream_error" } }));
    return;
  }
  const outHeaders = {};
  up.headers.forEach((v, k) => {
    if (!["content-encoding", "content-length", "transfer-encoding", "connection"].includes(k.toLowerCase())) outHeaders[k] = v;
  });
  res.writeHead(up.status, outHeaders);
  if (up.body) {
    const reader = up.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(Buffer.from(value));
    }
  }
  res.end();
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  try {
    if (url.pathname === "/healthz") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, mode: UPSTREAM ? "proxy" : "sdk", keyPresent: Boolean(apiKey) }));
      return;
    }
    if (url.pathname === "/") {
      const out = { mode: UPSTREAM ? "proxy" : "sdk", egress: await egress(), keyPresent: Boolean(apiKey) };
      try { out.me = await Cursor.me({ apiKey }); } catch (e) { out.me = { error: e?.message, code: e?.code }; }
      try { const m = await Cursor.models.list({ apiKey }); out.models = { count: m.length, ids: m.map((x) => x.id) }; } catch (e) { out.models = { error: e?.message, code: e?.code }; }
      res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(out, null, 2));
      return;
    }

    const bodyBuf = await readBody(req);

    if (UPSTREAM) return proxy(req, res, bodyBuf);

    if (req.method === "GET" && url.pathname === "/v1/models") {
      res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(await listModels()));
      return;
    }
    if (req.method === "POST" && url.pathname === "/v1/chat/completions") {
      return chatCompletionsSDK(req, res, bodyBuf);
    }

    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify(openaiError("not found", "not_found", 404).body));
  } catch (e) {
    res.writeHead(500, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: { message: e?.message || String(e), type: "internal_error" } }));
  }
});

server.listen(PORT, () => console.log(`cursor-openai-gateway listening on :${PORT} mode=${UPSTREAM ? "proxy" : "sdk"}`));
