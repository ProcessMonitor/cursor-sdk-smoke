// 真正调用模型一次。AGENT_MODE=cloud（默认）用云端 agent（随进程出网，便于经代理/海外解锁 claude/gpt）；
// AGENT_MODE=local 用本地 agent（隔离在内存 FS，但子进程不走代理）。
import { Agent, tempFs } from "@cursor/sdk";

const apiKey = process.env.GROK_BUILD_API_KEY || process.env.CURSOR_API_KEY;
const modelId = process.env.MODEL_ID || "composer-2.5";
const mode = (process.env.AGENT_MODE || "cloud").toLowerCase();

const opts = { apiKey, model: { id: modelId } };
if (mode === "local") {
  opts.local = {
    fs: tempFs({ "/AGENTS.md": "Answer in one short paragraph." }),
    reportedWorkspacePath: "/repo",
  };
} else {
  opts.cloud = { repos: [] };
}

try {
  const res = await Agent.prompt("Reply with exactly: PONG", opts);
  console.log(JSON.stringify(res, null, 2));
} catch (e) {
  console.log(JSON.stringify({ status: "error", error: { code: e?.code, message: e?.message } }, null, 2));
}
