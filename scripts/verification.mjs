import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const FOLLOWUP_MESSAGE = [
  "验证钩子：工作区还有没记入验证的代码改动。",
  "模拟层和测试改动运行 npm test；表现层、脚本、配置或钩子改动运行 npm run check。",
  "读完这一轮的退出码再继续。",
  "如果这轮还在等人类决定，直接说明尚未验证，不要宣称已经完成。",
].join("");

const CHECK_ROOTS = new Set([
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "vite.config.ts",
  "vitest.config.ts",
  "eslint.config.js",
  "index.html",
]);

const CHECK_PREFIXES = [
  "src/view/",
  "src/platform/",
  "src/debug/",
  "scripts/",
  ".github/",
  ".husky/",
  ".cursor/",
  ".agents/",
];

export function requiredCommand(paths) {
  const product = paths.map(normalizePath).filter(isProductPath);
  if (product.length === 0) return "none";
  if (product.some(needsCheck)) return "check";
  return "test";
}

export function followupFor(state) {
  if (state.status !== "completed") return null;
  if (state.loopCount > 0) return null;
  const required = requiredCommand(state.dirtyPaths);
  if (required === "none") return null;
  if (
    state.stamp !== null &&
    commandCovers(required, state.stamp.command) &&
    state.stamp.fingerprint === state.fingerprint
  ) {
    return null;
  }
  return FOLLOWUP_MESSAGE;
}

export function parseStatusZ(text) {
  const parts = text.split("\0").filter((part) => part.length > 0);
  const paths = [];
  for (let index = 0; index < parts.length; index += 1) {
    const entry = parts[index];
    if (entry === undefined || entry.length < 4) continue;
    const status = entry.slice(0, 2);
    paths.push(entry.slice(3));
    if (status.includes("R") || status.includes("C")) {
      index += 1;
      const renamed = parts[index];
      if (renamed !== undefined) paths.push(renamed);
    }
  }
  return paths;
}

export function fingerprintFiles(root, paths) {
  const hash = createHash("sha256");
  for (const path of [...paths].sort()) {
    hash.update(path);
    hash.update("\0");
    try {
      hash.update(readFileSync(join(root, path)));
    } catch {
      hash.update("deleted");
    }
    hash.update("\0");
  }
  return hash.digest("hex");
}

export function parsePushUpdates(text) {
  const updates = [];
  for (const line of text.split(/\r?\n/)) {
    if (line.trim().length === 0) continue;
    const [localRef, localSha, remoteRef, remoteSha] = line.trim().split(" ");
    if (
      localRef === undefined ||
      localSha === undefined ||
      remoteRef === undefined ||
      remoteSha === undefined
    ) {
      continue;
    }
    updates.push({ localRef, localSha, remoteRef, remoteSha });
  }
  return updates;
}

export function pathsForPush(updates, listNames, hasBase = true) {
  const paths = [];
  for (const update of updates) {
    if (isZeroSha(update.localSha)) continue;
    if (isZeroSha(update.remoteSha)) {
      paths.push(...listNames(hasBase ? "origin/master" : null, update.localSha));
      continue;
    }
    paths.push(...listNames(update.remoteSha, update.localSha));
  }
  return paths;
}

export function dirtyProductPaths(root) {
  const result = spawnSync("git", ["status", "--porcelain=v1", "-z", "-uall"], {
    cwd: root,
    encoding: "utf8",
  });
  if (result.status !== 0) return [];
  return parseStatusZ(result.stdout).map(normalizePath).filter(isProductPath);
}

export function readStamp(root) {
  try {
    const parsed = JSON.parse(readFileSync(join(root, ".tmp", "verification.json"), "utf8"));
    if (parsed.command !== "test" && parsed.command !== "check") return null;
    if (typeof parsed.fingerprint !== "string" || parsed.fingerprint.length === 0) return null;
    return { command: parsed.command, fingerprint: parsed.fingerprint };
  } catch {
    return null;
  }
}

export function recordVerification(root, command) {
  if (command !== "test" && command !== "check") {
    throw new Error(`unknown verification command: ${command}`);
  }
  const paths = dirtyProductPaths(root);
  const payload = {
    command,
    fingerprint: fingerprintFiles(root, paths),
  };
  mkdirSync(join(root, ".tmp"), { recursive: true });
  writeFileSync(join(root, ".tmp", "verification.json"), `${JSON.stringify(payload)}\n`);
}

function commandCovers(required, recorded) {
  if (recorded === "check") return true;
  return recorded === required;
}

function isZeroSha(sha) {
  return /^0+$/.test(sha);
}

function normalizePath(file) {
  return file.replaceAll("\\", "/").replace(/\/+$/, "");
}

function isProductPath(file) {
  if (file === "src" || file.startsWith("src/")) return true;
  if (file === "tests" || file.startsWith("tests/")) return true;
  if (CHECK_PREFIXES.some((prefix) => file === prefix.slice(0, -1) || file.startsWith(prefix))) {
    return true;
  }
  return CHECK_ROOTS.has(file);
}

function needsCheck(file) {
  if (file === "src") return true;
  if (file.startsWith("src/") && !file.startsWith("src/sim/") && !file.startsWith("src/content/")) {
    return true;
  }
  if (CHECK_PREFIXES.some((prefix) => file === prefix.slice(0, -1) || file.startsWith(prefix))) {
    return true;
  }
  return CHECK_ROOTS.has(file);
}
