// @cursor/sdk 冒烟测试：验证 Grok Build / Cursor API key 是否可用、可用模型列表，
// 可选地真正跑一句 prompt（设置 RUN_PROMPT=1）。
import { Cursor, Agent } from "@cursor/sdk";

const apiKey =
  process.env.GROK_BUILD_API_KEY ||
  process.env.CURSOR_API_KEY ||
  process.env.CURSOR_API_KEY_FILE;

if (!apiKey) {
  console.error("未找到 API key：请设置 GROK_BUILD_API_KEY（或 CURSOR_API_KEY）");
  process.exit(2);
}

function shortKey(k) {
  if (!k) return "(none)";
  const s = String(k);
  return s.length > 14 ? `${s.slice(0, 10)}…${s.slice(-4)}` : "***";
}

async function step(label, fn) {
  process.stdout.write(`\n== ${label} ==\n`);
  try {
    const out = await fn();
    console.log(JSON.stringify(out, null, 2));
    return { ok: true, out };
  } catch (err) {
    console.error(`FAILED: ${err?.name || "Error"}: ${err?.message || err}`);
    if (err?.cause) console.error("  cause:", err.cause?.message || err.cause);
    return { ok: false, err };
  }
}

async function main() {
  console.log(`key: ${shortKey(apiKey)}`);

  const me = await step("Cursor.me()  (校验 key)", () => Cursor.me({ apiKey }));

  const models = await step("Cursor.models.list()  (可用模型)", () =>
    Cursor.models.list({ apiKey }),
  );

  const list = Array.isArray(models.out) ? models.out : [];
  console.log(
    `\n可用模型数：${list.length}` +
      (list.length ? ` → ${list.map((m) => m.id).join(", ")}` : ""),
  );

  if (process.env.RUN_PROMPT === "1") {
    const modelId = process.env.MODEL_ID || list[0]?.id;
    if (!modelId) {
      console.error("\nRUN_PROMPT=1 但没有可用模型 id，跳过 prompt。");
    } else {
      await step(`Agent.prompt(model=${modelId})`, () =>
        Agent.prompt("Reply with exactly: PONG", { apiKey, model: { id: modelId } }),
      );
    }
  } else {
    console.log("\n（未跑 prompt；如需真正调用模型，设 RUN_PROMPT=1）");
  }

  const ok = me.ok && models.ok;
  console.log(`\n== 结论：${ok ? "key 有效、模型列表可用 ✅" : "存在失败项 ❌"} ==`);
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error("unexpected:", e);
  process.exit(1);
});
