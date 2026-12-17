#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  parsePushUpdates,
  pathsForPush,
  recordVerification,
  requiredCommand,
} from "./verification.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function git(args) {
  return spawnSync("git", args, { cwd: REPO_ROOT, encoding: "utf8" });
}

function readStdin() {
  if (process.stdin.isTTY) return null;
  return readFileSync(0, "utf8");
}

function updatesFromInvocation() {
  const stdin = readStdin();
  if (stdin !== null) return parsePushUpdates(stdin);
  const head = git(["rev-parse", "HEAD"]);
  if (head.status !== 0) return [];
  const remote = git(["rev-parse", "origin/master"]);
  const remoteSha =
    remote.status === 0 ? remote.stdout.trim() : "0000000000000000000000000000000000000000";
  return [
    {
      localRef: "HEAD",
      localSha: head.stdout.trim(),
      remoteRef: "origin/master",
      remoteSha,
    },
  ];
}

function hasOriginMaster() {
  return git(["rev-parse", "--verify", "origin/master"]).status === 0;
}

function diffNames(from, to) {
  if (from === null) return [];
  const result = git(["diff", "--name-only", from, to]);
  if (result.status !== 0) {
    console.error(result.stderr.trim() || `git diff failed for ${from} ${to}`);
    process.exit(result.status ?? 1);
  }
  return result.stdout.split(/\r?\n/).filter((line) => line.length > 0);
}

function resolveBin(pkgName, binName) {
  const pkgDir = join(REPO_ROOT, "node_modules", pkgName);
  const pkg = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
  const rel = typeof pkg.bin === "string" ? pkg.bin : pkg.bin[binName];
  return join(pkgDir, rel);
}

function runNode(script, args) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: REPO_ROOT,
    stdio: "inherit",
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const updates = updatesFromInvocation();
if (updates.length === 0) process.exit(0);

const baseAvailable = hasOriginMaster();
const newBranchWithoutBase = updates.some(
  (update) => !/^0+$/.test(update.localSha) && /^0+$/.test(update.remoteSha) && !baseAvailable,
);
const command = newBranchWithoutBase
  ? "check"
  : requiredCommand(pathsForPush(updates, diffNames, baseAvailable));

if (command === "none") process.exit(0);

console.log(`pre-push: running npm ${command === "test" ? "test" : "run check"}`);
if (command === "test") {
  runNode(resolveBin("vitest", "vitest"), ["run"]);
  recordVerification(REPO_ROOT, "test");
} else {
  runNode(join(REPO_ROOT, "scripts", "check.mjs"), []);
}
