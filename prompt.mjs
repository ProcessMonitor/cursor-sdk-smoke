// 真正调用模型一次（隔离在内存 FS，不碰本机磁盘）。
import { Agent, tempFs } from "@cursor/sdk";

const apiKey = process.env.GROK_BUILD_API_KEY || process.env.CURSOR_API_KEY;
const modelId = process.env.MODEL_ID || "grok-4.7";

const res = await Agent.prompt("Reply with exactly: PONG", {
  apiKey,
  model: { id: modelId },
  local: {
    fs: tempFs({ "/AGENTS.md": "Answer in one short paragraph." }),
    reportedWorkspacePath: "/repo",
  },
});

console.log(JSON.stringify(res, null, 2));
