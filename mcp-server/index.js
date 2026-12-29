#!/usr/bin/env node
// Minimal stdio MCP server (JSON-RPC 2.0, newline-delimited) for the
// Dadong Token Risk x402 API. No MCP SDK dependency.
//
// Tools:
//   token_risk_health  (free)
//   token_risk_sample  (free live sample; presets brett | weth | bonk)
//   token_risk_quick   ($0.005 USDC on Base via x402)
//   token_risk_verdict ($0.01 USDC)
//   token_risk_batch   ($0.03 USDC, up to 5 tokens on one chain)
//
// Paid tools pay automatically when EVM_PRIVATE_KEY is set. Without a wallet
// they return the 402 payment challenge; pass fallback_to_sample=true to also
// receive the free /sample response for schema testing.

import { health, sample, callPaid, walletConfigured, baseUrl, CHAINS, SAMPLE_PRESETS } from "../src/client.js";

const SERVER_INFO = { name: "dadong-token-risk-x402", version: "1.0.0" };
const SUPPORTED_PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

const chainProp = { type: "string", enum: CHAINS, description: "Target chain: base, ethereum, bsc, arbitrum or solana" };
const addressProp = { type: "string", description: "Token contract address (EVM 0x...) or Solana mint address" };
const fallbackProp = { type: "boolean", description: "If no wallet is configured, also return the free /sample response (a preset token, not the requested one) so you can inspect the schema. Default false." };

const TOOLS = [
  {
    name: "token_risk_health",
    description: "Free health check of the Dadong Token Risk x402 API (supported chains and payment configuration).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: "token_risk_sample",
    description: "Free live token security verdict for a preset token (brett or weth on Base, bonk on Solana). Use this to see the full response schema before paying.",
    inputSchema: { type: "object", properties: { preset: { type: "string", enum: SAMPLE_PRESETS, description: "Sample preset, default brett" } }, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: "token_risk_quick",
    description: "Fast pre-trade safety gate for one token ($0.005 USDC via x402 on Base): allow_trade, verdict, risk_score, flags, buy/sell tax, liquidity. Pays automatically if EVM_PRIVATE_KEY is set.",
    inputSchema: { type: "object", properties: { chain: chainProp, address: addressProp, fallback_to_sample: fallbackProp }, required: ["chain", "address"], additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: "token_risk_verdict",
    description: "Full multi-source token security verdict for one token ($0.01 USDC via x402 on Base): SAFE / CAUTION / HIGH_RISK / SCAM_OR_HONEYPOT, 0-100 risk_score, flags, taxes, liquidity, holder concentration, mint/freeze authority, honeypot check. Call before a swap or snipe. Pays automatically if EVM_PRIVATE_KEY is set.",
    inputSchema: { type: "object", properties: { chain: chainProp, address: addressProp, fallback_to_sample: fallbackProp }, required: ["chain", "address"], additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: "token_risk_batch",
    description: "Batch security audit of 1 to 5 tokens on the same chain ($0.03 USDC via x402 on Base). Pays automatically if EVM_PRIVATE_KEY is set.",
    inputSchema: {
      type: "object",
      properties: {
        chain: chainProp,
        addresses: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 5, description: "1 to 5 token addresses on the same chain" },
        fallback_to_sample: fallbackProp,
      },
      required: ["chain", "addresses"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
];

function result(obj, isError = false) {
  return { content: [{ type: "text", text: JSON.stringify(obj, null, 2) }], isError };
}

async function callTool(name, args = {}) {
  switch (name) {
    case "token_risk_health": {
      const r = await health();
      return result({ ...r.body, wallet_configured: walletConfigured() }, r.status !== 200);
    }
    case "token_risk_sample": {
      const r = await sample(args.preset);
      return result(r.body, r.status !== 200);
    }
    case "token_risk_quick":
    case "token_risk_verdict":
    case "token_risk_batch": {
      const kind = name.replace("token_risk_", "");
      const r = await callPaid(kind, args, { sampleFallback: args.fallback_to_sample === true });
      const isError = !(r.status === 200 || r.status === 402);
      return result(r, isError);
    }
    default:
      throw Object.assign(new Error(`Unknown tool: ${name}`), { code: -32602 });
  }
}

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + "\n");
}

async function handle(msg) {
  const { id, method, params } = msg;
  const isNotification = id === undefined || id === null;
  try {
    let out;
    switch (method) {
      case "initialize": {
        const requested = params && params.protocolVersion;
        out = {
          protocolVersion: SUPPORTED_PROTOCOLS.includes(requested) ? requested : SUPPORTED_PROTOCOLS[1],
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER_INFO,
          instructions: `Token security checks for Base, Ethereum, BSC, Arbitrum and Solana via ${baseUrl()}. token_risk_sample is free. Paid tools settle in Base USDC over x402 when EVM_PRIVATE_KEY is configured.`,
        };
        break;
      }
      case "ping":
        out = {};
        break;
      case "tools/list":
        out = { tools: TOOLS };
        break;
      case "tools/call":
        out = await callTool(params && params.name, (params && params.arguments) || {});
        break;
      case "resources/list":
        out = { resources: [] };
        break;
      case "prompts/list":
        out = { prompts: [] };
        break;
      default:
        if (isNotification) return; // ignore notifications such as notifications/initialized
        send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
        return;
    }
    if (!isNotification) send({ jsonrpc: "2.0", id, result: out });
  } catch (err) {
    if (isNotification) return;
    if (method === "tools/call" && !err.code) {
      send({ jsonrpc: "2.0", id, result: result({ error: String(err && err.message || err) }, true) });
      return;
    }
    send({ jsonrpc: "2.0", id, error: { code: err.code || -32603, message: String(err && err.message || err) } });
  }
}

const inFlight = new Set();

function track(promise) {
  inFlight.add(promise);
  promise.finally(() => inFlight.delete(promise));
}

function dispatch(msg) {
  if (Array.isArray(msg)) msg.forEach((m) => track(handle(m)));
  else track(handle(msg));
}

function processLine(line) {
  const trimmed = line.trim();
  if (!trimmed) return;
  let msg;
  try { msg = JSON.parse(trimmed); } catch {
    send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
    return;
  }
  dispatch(msg);
}

let buffer = "";
function drainBuffer({ flushRemainder = false } = {}) {
  let idx;
  while ((idx = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, idx);
    buffer = buffer.slice(idx + 1);
    processLine(line);
  }
  if (flushRemainder && buffer.trim()) {
    const leftover = buffer;
    buffer = "";
    processLine(leftover);
  }
}

process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  drainBuffer();
});

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  drainBuffer({ flushRemainder: true });
  while (inFlight.size > 0) {
    await Promise.allSettled([...inFlight]);
  }
  process.stdout.write("", () => process.exit(0));
}

process.stdin.on("end", shutdown);
process.stdin.on("close", shutdown);
