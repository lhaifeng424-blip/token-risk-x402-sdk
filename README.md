# Dadong Token Risk x402 — Integration Kit

[![Glama MCP](https://glama.ai/mcp/servers/lhaifeng424-blip/token-risk-x402-sdk/badge)](https://glama.ai/mcp/servers/lhaifeng424-blip/token-risk-x402-sdk)

MCP server and copy-paste clients for the **Dadong Token Risk x402 API** (**v1.1.1**): multi-chain token security and honeypot risk scoring for AI trading agents and DeFi bots. It aggregates GoPlus, Honeypot.is, RugCheck and DexScreener in real time. No API keys and no subscriptions: you pay per call in **USDC on Base** via [x402](https://www.x402.org/).

The live API is **fail-closed**. `verdict` is one of `SAFE`, `CAUTION`, `HIGH_RISK`, `SCAM_OR_HONEYPOT`, `UNKNOWN`. When the address is not a confirmed token, or the required contract-security audit is unavailable (GoPlus on EVM; GoPlus or RugCheck on Solana), the API returns `UNKNOWN` with `risk_score: null` and **`allow_trade: false`**. Treat `UNKNOWN` as do-not-trade.

- **Base URL:** https://dadong-token-risk-x402.clean-joggers.workers.dev
- **API version:** v1.1.1
- **OpenAPI 3.1:** https://dadong-token-risk-x402.clean-joggers.workers.dev/openapi.json (vendored copy: [`docs/openapi.json`](docs/openapi.json))
- **x402 manifest:** https://dadong-token-risk-x402.clean-joggers.workers.dev/.well-known/x402
- **Listed on x402scan:** https://www.x402scan.com/server/8d25fc9f-bc21-44f1-9cfe-4935fe49e411
- **Glama MCP listing:** https://glama.ai/mcp/servers/lhaifeng424-blip/token-risk-x402-sdk
- **GitHub Repository:** https://github.com/lhaifeng424-blip/token-risk-x402-sdk
- **Supported chains:** `base`, `ethereum`, `bsc`, `arbitrum`, `solana`

## Pricing

| Endpoint | Price | What you get |
|---|---|---|
| `GET /v1/token/quick?chain=&address=` | **$0.005 USDC** | Fast pre-trade gate: `allow_trade`, `verdict`, `risk_score`, `flags`, buy/sell tax, liquidity |
| `GET /v1/token/verdict?chain=&address=` | **$0.01 USDC** | Full report: verdict, 0–100 risk score, flags, summary, all metrics, sources |
| `GET /v1/token/batch?chain=&addresses=` | **$0.03 USDC** | Up to 5 tokens on one chain (comma-separated) |
| `GET /sample`, `/health`, `/openapi.json`, `/.well-known/x402` | Free | Discovery and a live sample verdict |

Payment details returned in the HTTP 402 challenge: network `eip155:8453` (Base mainnet), asset USDC `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`, payTo `0xd79d554bf7D6daB54BB1ab0F6C4bC76E98E1da47`, scheme `exact`. x402 v2 (`PAYMENT-SIGNATURE`) and v1 (`X-PAYMENT`) are both accepted.

## Try it free (no wallet)

```bash
curl -s "https://dadong-token-risk-x402.clean-joggers.workers.dev/sample"
# presets: ?preset=brett (Base), ?preset=weth (Base), ?preset=bonk (Solana),
#          ?preset=nonexistent (fail-closed UNKNOWN / allow_trade: false)
```

Live response captured from `/sample` (values change as upstream data changes; a metric is `null` when an upstream source did not return it):

```json
{
  "sample": true,
  "preset": "brett",
  "available_presets": ["brett", "weth", "bonk"],
  "note": "Free live preview. For arbitrary tokens use /v1/token/verdict ($0.01 USDC) or /v1/token/quick ($0.005 USDC) via x402.",
  "data": {
    "chain": "base",
    "address": "0x532f27101965dd16442e59d40670faf5ebb142e4",
    "verdict": "SAFE",
    "risk_score": 0,
    "flags": [],
    "summary": "BRETT (base) passed multi-source security checks with low risk (risk_score=0) and no critical contract traps.",
    "metrics": {
      "name": "Brett",
      "symbol": "BRETT",
      "buy_tax_pct": 0,
      "sell_tax_pct": 0,
      "liquidity_usd": null,
      "volume_24h_usd": null,
      "fdv_usd": null,
      "price_usd": null,
      "pair_age_hours": null,
      "top10_holder_pct": null,
      "is_open_source": true,
      "is_honeypot": false,
      "mintable": null,
      "freeze_authority": null
    },
    "sources": {
      "checked": ["honeypot.is", "goplus"],
      "failed": ["dexscreener"],
      "latency_ms": 217
    },
    "checked_at_utc": "2026-12-29T09:29:49.674Z"
  }
}
```

`verdict` is one of `SAFE`, `CAUTION`, `HIGH_RISK`, `SCAM_OR_HONEYPOT`, `UNKNOWN`. `risk_score` ranges from 0 (lowest risk) to 100, or is `null` when `verdict` is `UNKNOWN`.

### Fail-closed `UNKNOWN` (API v1.1.1)

v1.1.1 fails closed. If no upstream confirms the address as a token, or the required contract-security audit cannot run, the API returns:

- `verdict`: `UNKNOWN`
- `risk_score`: `null`
- `allow_trade`: `false`

`allow_trade` is also `false` for `HIGH_RISK`, `SCAM_OR_HONEYPOT`, and blocking flags. Agents should refuse the trade whenever `allow_trade` is `false`. If a required security upstream is down, paid endpoints may answer HTTP 503 with fail-closed results (`allow_trade: false`) and do not settle payment.

Inspect the fail-closed sample for free:

```bash
curl -s "https://dadong-token-risk-x402.clean-joggers.workers.dev/sample?preset=nonexistent"
```

```json
{
  "verdict": "UNKNOWN",
  "risk_score": null,
  "allow_trade": false,
  "token_found": false,
  "flags": ["TOKEN_NOT_FOUND_OR_NO_CONTRACT_DATA"]
}
```

The paid `/v1/token/verdict` returns the same object as `data` above. `/v1/token/quick` returns a compact object:

```json
{
  "chain": "base",
  "address": "0x532f27101965dd16442e59d40670faf5ebb142e4",
  "symbol": "BRETT",
  "verdict": "SAFE",
  "risk_score": 0,
  "allow_trade": true,
  "flags": [],
  "buy_tax_pct": 0,
  "sell_tax_pct": 0,
  "liquidity_usd": 416070.82,
  "checked_at_utc": "2026-12-29T00:00:00.000Z"
}
```

`/v1/token/batch` returns `{ "chain", "count", "results": [ <verdict>, ... ], "checked_at_utc" }`.

See the 402 challenge yourself:

```bash
curl -i "https://dadong-token-risk-x402.clean-joggers.workers.dev/v1/token/verdict?chain=base&address=0x532f27101965dd16442e59d40670faf5ebb142e4"
# HTTP/2 402, payment requirements in the PAYMENT-REQUIRED header (base64 JSON) and the body
```

## MCP server (Claude Desktop, Cursor, OpenClaw, ElizaOS, any MCP client)

```bash
npm install
node mcp-server/index.js
```

Tools:

| Tool | Cost | Notes |
|---|---|---|
| `token_risk_health` | free | Service status |
| `token_risk_sample` | free | Live sample; `preset`: `brett`, `weth`, `bonk` |
| `token_risk_quick` | $0.005 | `chain`, `address` |
| `token_risk_verdict` | $0.01 | `chain`, `address` |
| `token_risk_batch` | $0.03 | `chain`, `addresses` (1–5) |

Without `EVM_PRIVATE_KEY`, the paid tools return the HTTP 402 payment requirements (price, network, payTo) and make no payment. Add `"fallback_to_sample": true` to also get the free `/sample` response for schema testing; it is labelled as a preset sample, not an analysis of the token you asked about. With `EVM_PRIVATE_KEY` set to a Base wallet holding USDC, paid tools sign and pay automatically through `@x402/fetch`. A client-side spend cap of $0.05 per call is enforced (override with `X402_MAX_USD_PER_CALL`).

Claude Desktop (`claude_desktop_config.json`) or Cursor (`.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "dadong-token-risk": {
      "command": "node",
      "args": ["/absolute/path/to/token-risk-x402-sdk/mcp-server/index.js"],
      "env": {
        "EVM_PRIVATE_KEY": "0xYOUR_BASE_WALLET_PRIVATE_KEY"
      }
    }
  }
}
```

Omit `env` to run in free mode (sample + 402 inspection). Never commit a private key; use a dedicated low-balance wallet.

## Client examples

**Node.js** (`@x402/fetch` + `@x402/evm`):

```bash
node examples/node-client.mjs                 # free: health, sample, 402 challenge
EVM_PRIVATE_KEY=0x... node examples/node-client.mjs verdict base 0x532f27101965dd16442e59d40670faf5ebb142e4
EVM_PRIVATE_KEY=0x... node examples/node-client.mjs batch base 0x4200000000000000000000000000000000000006,0x532f27101965dd16442e59d40670faf5ebb142e4
```

**Python** (standard library for free calls; `x402[evm,requests]` for paid calls):

```bash
python3 examples/python-client.py
pip install "x402[evm,requests]"
EVM_PRIVATE_KEY=0x... python3 examples/python-client.py quick solana DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263
```

**Agents:**

- `examples/agent-tool.json` — OpenAI-style function tool definitions plus MCP config snippets for Claude Desktop / Cursor, OpenClaw and ElizaOS.
- `examples/langchain-tool.mjs` — LangChain.js `StructuredTool` definitions (`npm install @langchain/core zod`).

Shared logic lives in `src/client.js`.

## Tests

```bash
npm test                      # live checks: /health, /sample, 402 challenges, MCP stdio protocol, piped stdin EOF
X402_TEST_SIGNING=1 npm test  # additionally signs with a throwaway zero-balance key; server rejects with insufficient balance, nothing is charged
```

## Disclaimer

Risk verdicts are informational signals aggregated from third-party security data. They are not financial advice and cannot guarantee that a token is safe. A `SAFE` verdict is not a guarantee; `UNKNOWN` with `allow_trade: false` means the check could not be completed and the token should not be traded.

## License

MIT
