#!/usr/bin/env node
// Smoke tests against the LIVE API. No real payment is made.
// Optional: set X402_TEST_SIGNING=1 to also verify that the x402 client builds a
// PAYMENT-SIGNATURE with a throwaway, zero-balance key (settlement must fail, nothing is charged).

import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import assert from "node:assert/strict";
import { health, sample, callPaid, baseUrl } from "../src/client.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const results = [];
async function check(name, fn) {
  try { const info = await fn(); results.push({ name, ok: true, info }); console.log("PASS", name, info ? "- " + info : ""); }
  catch (e) { results.push({ name, ok: false, info: String(e.message || e) }); console.log("FAIL", name, "-", e.message || e); }
}

delete process.env.EVM_PRIVATE_KEY;
const BRETT = "0x532f27101965dd16442e59d40670faf5ebb142e4";

await check("GET /health returns 200 ok", async () => {
  const r = await health();
  assert.equal(r.status, 200); assert.equal(r.body.status, "ok");
  return `chains=${r.body.chains.join(",")}`;
});

await check("GET /sample returns free live verdict", async () => {
  const r = await sample("brett");
  assert.equal(r.status, 200); assert.equal(r.body.sample, true);
  assert.ok(["SAFE", "CAUTION", "HIGH_RISK", "SCAM_OR_HONEYPOT"].includes(r.body.data.verdict));
  return `verdict=${r.body.data.verdict} risk_score=${r.body.data.risk_score}`;
});

for (const [kind, amount] of [["quick", "5000"], ["verdict", "10000"], ["batch", "30000"]]) {
  await check(`paid /${kind} without wallet returns 402 challenge (${Number(amount) / 1e6} USDC)`, async () => {
    const args = kind === "batch" ? { chain: "base", addresses: [BRETT] } : { chain: "base", address: BRETT };
    const r = await callPaid(kind, args, { sampleFallback: true });
    assert.equal(r.status, 402);
    const a = r.payment_required.accepts[0];
    assert.equal(a.amount, amount); assert.equal(a.network, "eip155:8453");
    assert.equal(a.payTo.toLowerCase(), "0xd79d554bf7d6dab54bb1ab0f6c4bc76e98e1da47");
    assert.ok(r.sample_fallback && r.sample_fallback.sample === true);
    return `payTo=${a.payTo}`;
  });
}

await check("invalid chain is rejected client-side", async () => {
  await assert.rejects(() => callPaid("verdict", { chain: "dogecoin", address: BRETT }), /Unsupported chain/);
});

// ---- MCP server over stdio ----
function mcpSession(env = {}) {
  const child = spawn(process.execPath, [path.join(here, "..", "mcp-server", "index.js")], {
    stdio: ["pipe", "pipe", "inherit"],
    env: { ...process.env, EVM_PRIVATE_KEY: "", ...env },
  });
  let buf = ""; const pending = new Map(); let nextId = 1;
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (c) => {
    buf += c; let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      const msg = JSON.parse(line);
      const p = pending.get(msg.id); if (p) { pending.delete(msg.id); p(msg); }
    }
  });
  const request = (method, params) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, resolve);
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    setTimeout(() => reject(new Error("MCP timeout " + method)), 30000);
  });
  const notify = (method) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method }) + "\n");
  return { request, notify, close: () => child.kill() };
}

const mcp = mcpSession();
let toolText = (m) => JSON.parse(m.result.content[0].text);

await check("MCP initialize", async () => {
  const m = await mcp.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "smoke", version: "1" } });
  mcp.notify("notifications/initialized");
  assert.equal(m.result.serverInfo.name, "dadong-token-risk-x402");
  return `protocol=${m.result.protocolVersion}`;
});

await check("MCP tools/list exposes 5 tools", async () => {
  const m = await mcp.request("tools/list", {});
  const names = m.result.tools.map((t) => t.name);
  for (const n of ["token_risk_health", "token_risk_sample", "token_risk_quick", "token_risk_verdict", "token_risk_batch"]) assert.ok(names.includes(n), n);
  return names.join(",");
});

await check("MCP token_risk_health", async () => {
  const m = await mcp.request("tools/call", { name: "token_risk_health", arguments: {} });
  const b = toolText(m); assert.equal(b.status, "ok"); assert.equal(b.wallet_configured, false);
});

await check("MCP token_risk_sample (bonk)", async () => {
  const m = await mcp.request("tools/call", { name: "token_risk_sample", arguments: { preset: "bonk" } });
  const b = toolText(m); assert.equal(b.preset, "bonk"); assert.equal(b.data.chain, "solana");
  return `verdict=${b.data.verdict}`;
});

for (const name of ["token_risk_quick", "token_risk_verdict", "token_risk_batch"]) {
  await check(`MCP ${name} without wallet returns 402 + sample fallback`, async () => {
    const args = name === "token_risk_batch"
      ? { chain: "base", addresses: [BRETT, "0x4200000000000000000000000000000000000006"], fallback_to_sample: true }
      : { chain: "base", address: BRETT, fallback_to_sample: true };
    const m = await mcp.request("tools/call", { name, arguments: args });
    assert.equal(m.result.isError, false);
    const b = toolText(m); assert.equal(b.status, 402); assert.ok(b.payment_required.accepts.length >= 1); assert.ok(b.sample_fallback);
    return `price=${b.payment_required.accepts[0].price_usd} USDC`;
  });
}

await check("MCP invalid args reported as tool error", async () => {
  const m = await mcp.request("tools/call", { name: "token_risk_verdict", arguments: { chain: "nope", address: BRETT } });
  assert.equal(m.result.isError, true);
});

await check("MCP unknown method -> -32601", async () => {
  const m = await mcp.request("does/not/exist", {});
  assert.equal(m.error.code, -32601);
});
mcp.close();

if (process.env.X402_TEST_SIGNING === "1") {
  await check("x402 client signs payment with zero-balance throwaway key (no charge expected)", async () => {
    const { generatePrivateKey } = await import("viem/accounts");
    process.env.EVM_PRIVATE_KEY = generatePrivateKey();
    const r = await callPaid("quick", { chain: "base", address: BRETT });
    delete process.env.EVM_PRIVATE_KEY;
    assert.notEqual(r.status, 200, "unexpected success: a zero-balance key should not settle");
    return `HTTP ${r.status}; body=${JSON.stringify(r.body).slice(0, 300)}; settlement=${JSON.stringify(r.settlement || null).slice(0, 200)}`;
  });
}

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed against ${baseUrl()}`);
process.exit(failed ? 1 : 0);
