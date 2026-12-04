#!/usr/bin/env node
// PreToolUse on write tools: block a write that targets a real .env file or that would
// put a credential into the repo. Reads the hook event JSON on stdin.
// Exit 2 blocks the tool call; stderr is the reason the agent sees. Fails open on bad input.
import { readFileSync } from "node:fs";

let event;
try { event = JSON.parse(readFileSync(0, "utf8") || "{}"); } catch { process.exit(0); }
const input = JSON.stringify(event.tool_input ?? {});

// Paths: .env, .env.local, .env.production … but not .env.example.
const envFile = /"(?:[^"]*[\\/])?\.env(?:\.(?!example\b)[\w.-]+)?"/;
const secrets = [
  [/-----BEGIN (RSA |EC |OPENSSH |)PRIVATE KEY-----/, "a private key"],
  [/\bAKIA[0-9A-Z]{16}\b/, "an AWS access key id"],
  [/\bgh[pousr]_[A-Za-z0-9]{36,}\b/, "a GitHub token"],
  [/\bsk-[A-Za-z0-9_-]{32,}\b/, "an API secret key"],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}\b/, "a Slack token"],
];

if (envFile.test(input)) {
  console.error("Blocked: RicedOS never writes .env files from the agent. Put variable names in .env.example and set values outside the repo.");
  process.exit(2);
}
for (const [pattern, what] of secrets) {
  if (pattern.test(input)) {
    console.error(`Blocked: this write contains ${what}. Secrets live in environment variables, never in the repo.`);
    process.exit(2);
  }
}
process.exit(0);
