#!/usr/bin/env node
// Node.js client example for the Dadong Token Risk x402 API.
//
//   node examples/node-client.mjs                                  # free sample only
//   EVM_PRIVATE_KEY=0x... node examples/node-client.mjs verdict base 0x532f27101965dd16442e59d40670faf5ebb142e4
//   EVM_PRIVATE_KEY=0x... node examples/node-client.mjs quick solana DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263
//   EVM_PRIVATE_KEY=0x... node examples/node-client.mjs batch base 0x4200000000000000000000000000000000000006,0x532f27101965dd16442e59d40670faf5ebb142e4
//
// Setup: npm install @x402/fetch @x402/evm viem
// The wallet only needs Base USDC (the facilitator pays gas). Never commit a private key.

import { health, sample, callPaid, walletConfigured } from "../src/client.js";

const [kind = "verdict", chain = "base", addr = "0x532f27101965dd16442e59d40670faf5ebb142e4"] = process.argv.slice(2);

const h = await health();
console.log("health:", h.status, h.body.status, "chains:", h.body.chains.join(","));

const s = await sample("brett");
console.log("free sample:", s.status, JSON.stringify({ verdict: s.body.data?.verdict, risk_score: s.body.data?.risk_score, symbol: s.body.data?.metrics?.symbol }));

if (!["quick", "verdict", "batch"].includes(kind)) {
  console.error("kind must be quick, verdict or batch");
  process.exit(2);
}

const args = kind === "batch" ? { chain, addresses: addr } : { chain, address: addr };
const r = await callPaid(kind, args, { sampleFallback: true });
console.log(`paid endpoint ${r.endpoint}: HTTP ${r.status}, wallet configured: ${walletConfigured()}`);
console.log(JSON.stringify(r.status === 200 ? r.body : r, null, 2));
if (r.settlement) console.log("settlement:", JSON.stringify(r.settlement));
