// 阿里云函数计算（Node.js runtime）HTTP 处理器（CommonJS）。
// 环境变量：GROK_BUILD_API_KEY（或 CURSOR_API_KEY）；可选 MODEL_ID（跑一句 prompt）。
const { Cursor, Agent, tempFs } = require("@cursor/sdk");

exports.handler = async (event, context) => {
  const apiKey = process.env.GROK_BUILD_API_KEY || process.env.CURSOR_API_KEY;
  const out = {
    runtime: { node: process.version },
    regionHint: process.env.FC_REGION || process.env.REGION || null,
    apiKeyPresent: Boolean(apiKey),
    me: null,
    models: null,
    prompt: null,
  };

  if (!apiKey) {
    return resp(400, { ...out, error: "missing GROK_BUILD_API_KEY" });
  }

  try {
    out.me = await Cursor.me({ apiKey });
  } catch (e) {
    out.me = { error: e?.message || String(e) };
  }

  try {
    const models = await Cursor.models.list({ apiKey });
    out.models = { count: models.length, ids: models.map((m) => m.id) };
  } catch (e) {
    out.models = { error: e?.message || String(e) };
  }

  const modelId = process.env.MODEL_ID;
  if (modelId) {
    try {
      out.prompt = await Agent.prompt("Reply with exactly: PONG", {
        apiKey,
        model: { id: modelId },
        local: { fs: tempFs({ "/AGENTS.md": "Be terse." }), reportedWorkspacePath: "/repo" },
      });
    } catch (e) {
      out.prompt = { error: e?.message || String(e), code: e?.code };
    }
  }

  return resp(200, out);
};

function resp(statusCode, body) {
  return {
    statusCode,
    headers: { "content-type": "application/json; charset=utf-8" },
    body: JSON.stringify(body, null, 2),
  };
}
