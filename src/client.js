// Shared client for the Dadong Token Risk x402 API.
// Free endpoints need no wallet. Paid endpoints are paid automatically via x402
// (Base mainnet USDC) when EVM_PRIVATE_KEY is set; otherwise the HTTP 402
// payment challenge is returned so callers can inspect price and payTo.

export const DEFAULT_BASE_URL = "https://dadong-token-risk-x402.clean-joggers.workers.dev";
export const CHAINS = ["base", "ethereum", "bsc", "arbitrum", "solana"];
export const SAMPLE_PRESETS = ["brett", "weth", "bonk"];
export const PRICES_USD = { quick: 0.005, verdict: 0.01, batch: 0.03 };

export function baseUrl() {
  return (process.env.DADONG_API_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, "");
}

export function normalizeChain(chain) {
  const c = String(chain || "").trim().toLowerCase();
  const aliases = { eth: "ethereum", mainnet: "ethereum", bnb: "bsc", "binance-smart-chain": "bsc", arb: "arbitrum", sol: "solana" };
  const out = aliases[c] || c;
  if (!CHAINS.includes(out)) throw new Error(`Unsupported chain "${chain}". Use one of: ${CHAINS.join(", ")}`);
  return out;
}

async function readJson(res) {
  const text = await res.text();
  try { return JSON.parse(text); } catch { return { raw: text }; }
}

export async function getJson(path) {
  const res = await fetch(baseUrl() + path, { headers: { Accept: "application/json" } });
  return { status: res.status, body: await readJson(res) };
}

export function health() { return getJson("/health"); }

export function sample(preset) {
  const p = preset ? String(preset).toLowerCase() : "";
  if (p && !SAMPLE_PRESETS.includes(p)) throw new Error(`Unknown preset "${preset}". Use one of: ${SAMPLE_PRESETS.join(", ")}`);
  return getJson("/sample" + (p ? `?preset=${encodeURIComponent(p)}` : ""));
}

export function paidPath(kind, { chain, address, addresses }) {
  const c = normalizeChain(chain);
  if (kind === "batch") {
    const list = (Array.isArray(addresses) ? addresses : String(addresses || "").split(","))
      .map((a) => String(a).trim()).filter(Boolean);
    if (list.length < 1 || list.length > 5) throw new Error("batch needs 1 to 5 token addresses");
    return `/v1/token/batch?chain=${c}&addresses=${encodeURIComponent(list.join(","))}`;
  }
  if (!address || !String(address).trim()) throw new Error("address is required");
  return `/v1/token/${kind}?chain=${c}&address=${encodeURIComponent(String(address).trim())}`;
}

let payingFetchPromise = null;

export function walletConfigured() {
  return Boolean(process.env.EVM_PRIVATE_KEY && process.env.EVM_PRIVATE_KEY.trim());
}

async function getPayingFetch() {
  if (!payingFetchPromise) {
    payingFetchPromise = (async () => {
      const [{ wrapFetchWithPayment, x402Client }, { ExactEvmScheme }, { privateKeyToAccount }] = await Promise.all([
        import("@x402/fetch"),
        import("@x402/evm"),
        import("viem/accounts"),
      ]);
      let pk = process.env.EVM_PRIVATE_KEY.trim();
      if (!pk.startsWith("0x")) pk = "0x" + pk;
      const account = privateKeyToAccount(pk);
      const scheme = new ExactEvmScheme(account);
      const client = new x402Client()
        .register("eip155:8453", scheme)
        .registerV1("base", scheme);
      // Safety cap: never sign a payment above $0.05 per call (batch is $0.03).
      const cap = process.env.X402_MAX_USD_PER_CALL || "0.05";
      client.setSpendControls({ maxAmountPerPayment: `$${cap}` });
      return { fetch: wrapFetchWithPayment(fetch, client), payer: account.address };
    })().catch((err) => { payingFetchPromise = null; throw err; });
  }
  return payingFetchPromise;
}

function decodeB64Json(value) {
  if (!value) return null;
  try { return JSON.parse(Buffer.from(value, "base64").toString("utf8")); } catch { return null; }
}

/**
 * Call a paid endpoint.
 * Returns { status, paid, body, payment_required?, settlement?, payer? }.
 */
export async function callPaid(kind, args, { sampleFallback = false } = {}) {
  const path = paidPath(kind, args);
  const url = baseUrl() + path;

  if (walletConfigured()) {
    const { fetch: payFetch, payer } = await getPayingFetch();
    const res = await payFetch(url, { headers: { Accept: "application/json" } });
    const body = await readJson(res);
    const settlement = decodeB64Json(res.headers.get("payment-response") || res.headers.get("x-payment-response"));
    const out = { status: res.status, paid: res.ok, payer, endpoint: path, body };
    if (settlement) out.settlement = settlement;
    if (res.status === 402) out.payment_required = decodeB64Json(res.headers.get("payment-required")) || body;
    return out;
  }

  const res = await fetch(url, { headers: { Accept: "application/json" } });
  const body = await readJson(res);
  if (res.status !== 402) return { status: res.status, paid: false, endpoint: path, body };

  const challenge = decodeB64Json(res.headers.get("payment-required")) || body;
  const accepts = (challenge.accepts || []).map((a) => ({
    ...a,
    price_usd: Number(a.amount) / 1e6,
  }));
  const out = {
    status: 402,
    paid: false,
    endpoint: path,
    payment_required: { x402Version: challenge.x402Version, accepts },
    hint: "No EVM_PRIVATE_KEY configured, so no payment was made. Set EVM_PRIVATE_KEY to a Base wallet holding USDC to pay automatically, or use the free /sample endpoint.",
  };
  if (sampleFallback) {
    const s = await sample();
    out.sample_fallback = s.body;
    out.sample_fallback_note = "Free live sample (preset token), NOT an analysis of the token you requested.";
  }
  return out;
}
