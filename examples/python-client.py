#!/usr/bin/env python3
"""Python client example for the Dadong Token Risk x402 API.

Free usage (no wallet, standard library only):
    python3 examples/python-client.py

Paid usage (x402, Base USDC):
    python3 -m venv .venv && . .venv/bin/activate
    pip install "x402[evm,requests]"
    EVM_PRIVATE_KEY=0x... python3 examples/python-client.py verdict base 0x532f27101965dd16442e59d40670faf5ebb142e4
    EVM_PRIVATE_KEY=0x... python3 examples/python-client.py batch base 0x4200...0006,0x532f...42e4

The wallet only needs Base USDC (the facilitator pays gas). Never commit a private key.
"""
import base64
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

BASE_URL = os.environ.get("DADONG_API_BASE_URL", "https://dadong-token-risk-x402.clean-joggers.workers.dev").rstrip("/")


def get(path):
    """GET without payment. Returns (status, headers, json_body)."""
    req = urllib.request.Request(BASE_URL + path, headers={"Accept": "application/json", "User-Agent": "dadong-token-risk-example/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            return res.status, dict(res.headers), json.loads(res.read().decode())
    except urllib.error.HTTPError as err:
        body = err.read().decode()
        try:
            body = json.loads(body)
        except ValueError:
            pass
        return err.code, dict(err.headers), body


def decode_header(headers, name):
    for k, v in headers.items():
        if k.lower() == name:
            try:
                return json.loads(base64.b64decode(v).decode())
            except Exception:
                return None
    return None


def paid_path(kind, chain, addr):
    q = {"chain": chain}
    if kind == "batch":
        q["addresses"] = addr
    else:
        q["address"] = addr
    return f"/v1/token/{kind}?" + urllib.parse.urlencode(q)


def pay_and_get(path):
    """Use the official x402 Python SDK to pay the 402 challenge automatically."""
    from eth_account import Account
    from x402 import x402ClientSync
    from x402.http.clients import wrapRequestsWithPayment
    from x402.mechanisms.evm import EthAccountSigner
    from x402.mechanisms.evm.exact import ExactEvmScheme
    import requests

    key = os.environ["EVM_PRIVATE_KEY"].strip()
    account = Account.from_key(key if key.startswith("0x") else "0x" + key)
    scheme = ExactEvmScheme(EthAccountSigner(account))
    client = x402ClientSync()
    client.register("eip155:8453", scheme)
    client.register_v1("base", scheme)
    session = wrapRequestsWithPayment(requests.Session(), client)
    res = session.get(BASE_URL + path, headers={"Accept": "application/json"}, timeout=60)
    receipt = decode_header(res.headers, "payment-response") or decode_header(res.headers, "x-payment-response")
    return res.status_code, res.json(), receipt, account.address


def main():
    kind = sys.argv[1] if len(sys.argv) > 1 else "verdict"
    chain = sys.argv[2] if len(sys.argv) > 2 else "base"
    addr = sys.argv[3] if len(sys.argv) > 3 else "0x532f27101965dd16442e59d40670faf5ebb142e4"
    if kind not in ("quick", "verdict", "batch"):
        sys.exit("kind must be quick, verdict or batch")

    status, _, h = get("/health")
    print("health:", status, h.get("status"), "chains:", ",".join(h.get("chains", [])))

    status, _, s = get("/sample?preset=brett")
    d = s.get("data", {})
    print("free sample:", status, json.dumps({"symbol": d.get("metrics", {}).get("symbol"), "verdict": d.get("verdict"), "risk_score": d.get("risk_score")}))

    path = paid_path(kind, chain, addr)
    if os.environ.get("EVM_PRIVATE_KEY"):
        status, body, receipt, payer = pay_and_get(path)
        print(f"paid endpoint {path}: HTTP {status}, payer {payer}")
        print(json.dumps(body, indent=2))
        if receipt:
            print("settlement:", json.dumps(receipt))
    else:
        status, headers, body = get(path)
        challenge = decode_header(headers, "payment-required") or body
        print(f"paid endpoint {path}: HTTP {status} (no EVM_PRIVATE_KEY set, nothing paid)")
        for a in challenge.get("accepts", []) if isinstance(challenge, dict) else []:
            print(f"  price: {int(a['amount']) / 1e6} USDC  network: {a['network']}  asset: {a['asset']}  payTo: {a['payTo']}")
        print("  set EVM_PRIVATE_KEY to a Base wallet holding USDC to pay automatically.")


if __name__ == "__main__":
    main()
