// LangChain.js tool definitions for the Dadong Token Risk x402 API.
//
//   npm install @langchain/core zod
//   node examples/langchain-tool.mjs            # free sample
//   EVM_PRIVATE_KEY=0x... node examples/langchain-tool.mjs
//
// Then bind `tokenRiskTools` to your chat model with model.bindTools(tokenRiskTools).

import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { sample, callPaid } from "../src/client.js";

const chain = z.enum(["base", "ethereum", "bsc", "arbitrum", "solana"]).describe("Target chain");

export const tokenRiskSample = tool(
  async ({ preset }) => JSON.stringify((await sample(preset)).body),
  {
    name: "token_risk_sample",
    description: "Free live token security verdict for a preset token (brett, weth, bonk).",
    schema: z.object({ preset: z.enum(["brett", "weth", "bonk"]).optional() }),
  },
);

export const tokenRiskQuick = tool(
  async ({ chain, address }) => JSON.stringify(await callPaid("quick", { chain, address }, { sampleFallback: true })),
  {
    name: "token_risk_quick",
    description: "Fast pre-trade safety gate (allow_trade, verdict, risk_score, taxes, liquidity). $0.005 USDC via x402.",
    schema: z.object({ chain, address: z.string() }),
  },
);

export const tokenRiskVerdict = tool(
  async ({ chain, address }) => JSON.stringify(await callPaid("verdict", { chain, address }, { sampleFallback: true })),
  {
    name: "token_risk_verdict",
    description: "Full token security verdict before a swap: SAFE/CAUTION/HIGH_RISK/SCAM_OR_HONEYPOT, risk_score, flags, metrics. $0.01 USDC via x402.",
    schema: z.object({ chain, address: z.string() }),
  },
);

export const tokenRiskBatch = tool(
  async ({ chain, addresses }) => JSON.stringify(await callPaid("batch", { chain, addresses }, { sampleFallback: true })),
  {
    name: "token_risk_batch",
    description: "Batch security audit of 1 to 5 tokens on one chain. $0.03 USDC via x402.",
    schema: z.object({ chain, addresses: z.array(z.string()).min(1).max(5) }),
  },
);

export const tokenRiskTools = [tokenRiskSample, tokenRiskQuick, tokenRiskVerdict, tokenRiskBatch];

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(await tokenRiskSample.invoke({ preset: "brett" }));
  console.log(await tokenRiskVerdict.invoke({ chain: "base", address: "0x532f27101965dd16442e59d40670faf5ebb142e4" }));
}
