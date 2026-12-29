#!/usr/bin/env node
// Short-lived piped stdin: write JSON-RPC requests and immediately close stdin.
// The MCP server must flush every response before exiting 0.

import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import assert from "node:assert/strict";

const here = path.dirname(fileURLToPath(import.meta.url));
const serverPath = path.join(here, "..", "mcp-server", "index.js");

function runPipedSession(requests, { timeoutMs = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [serverPath], {
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, EVM_PRIVATE_KEY: "" },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });

    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`MCP server timed out after ${timeoutMs}ms; stdout=${JSON.stringify(stdout)} stderr=${JSON.stringify(stderr)}`));
    }, timeoutMs);

    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, stdout, stderr });
    });

    for (const req of requests) {
      child.stdin.write(JSON.stringify(req) + "\n");
    }
    child.stdin.end();
  });
}

function parseResponses(stdout) {
  return stdout
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

const requests = [
  {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "stdin-eof", version: "1" } },
  },
  { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
  { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "token_risk_health", arguments: {} } },
];

const { code, signal, stdout, stderr } = await runPipedSession(requests);
assert.equal(signal, null, `server killed by signal ${signal}; stderr=${stderr}`);
assert.equal(code, 0, `expected exit 0, got ${code}; stderr=${stderr}; stdout=${stdout}`);

const responses = parseResponses(stdout);
assert.equal(responses.length, 3, `expected 3 JSON-RPC responses, got ${responses.length}: ${stdout}`);

const byId = new Map(responses.map((msg) => [msg.id, msg]));
const init = byId.get(1);
assert.ok(init, "missing initialize response");
assert.equal(init.jsonrpc, "2.0");
assert.equal(init.result.serverInfo.name, "dadong-token-risk-x402");

const listed = byId.get(2);
assert.ok(listed, "missing tools/list response");
assert.equal(listed.jsonrpc, "2.0");
assert.ok(Array.isArray(listed.result.tools) && listed.result.tools.length >= 5);

const health = byId.get(3);
assert.ok(health, "missing tools/call token_risk_health response");
assert.equal(health.jsonrpc, "2.0");
assert.equal(health.result.isError, false);
const healthBody = JSON.parse(health.result.content[0].text);
assert.equal(healthBody.status, "ok");

console.log("PASS MCP piped stdin EOF returns full JSON-RPC responses before exit 0");
