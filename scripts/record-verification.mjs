#!/usr/bin/env node
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { recordVerification } from "./verification.mjs";

const command = process.argv[2];
if (command !== "test" && command !== "check") {
  console.error("usage: node scripts/record-verification.mjs <test|check>");
  process.exit(2);
}

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
recordVerification(repoRoot, command);
