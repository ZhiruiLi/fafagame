#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { dirtyProductPaths, fingerprintFiles, followupFor, readStamp } from "./verification.mjs";

let input = {};
try {
  const raw = readFileSync(0, "utf8");
  if (raw.trim().length > 0) input = JSON.parse(raw);
} catch {
  input = {};
}

let message;
try {
  const root = process.cwd();
  const paths = dirtyProductPaths(root);
  const loopCount = typeof input.loop_count === "number" ? input.loop_count : 0;
  message = followupFor({
    status: input.status,
    loopCount,
    dirtyPaths: paths,
    fingerprint: fingerprintFiles(root, paths),
    stamp: readStamp(root),
  });
} catch {
  message = null;
}

const output = message === null ? {} : { followup_message: message };
process.stdout.write(`${JSON.stringify(output)}\n`);
