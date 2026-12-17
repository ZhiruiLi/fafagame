#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { recordVerification } from "./verification.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const KEBAB_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+)*$/;

let failures = 0;
const ok = (msg) => console.log(`  OK    ${msg}`);
const fail = (msg) => {
  failures += 1;
  console.log(`  FAIL  ${msg}`);
};

function resolveBin(pkgName, binName) {
  const pkgDir = join(REPO_ROOT, "node_modules", pkgName);
  const pkg = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
  const rel = typeof pkg.bin === "string" ? pkg.bin : pkg.bin[binName];
  return join(pkgDir, rel);
}

function runNodeTool(label, pkgName, binName, args) {
  console.log(`\nRunning ${label}...`);
  const res = spawnSync(process.execPath, [resolveBin(pkgName, binName), ...args], {
    cwd: REPO_ROOT,
    stdio: "inherit",
  });
  if (res.status === 0) {
    ok(label);
  } else {
    fail(`${label} exited with ${String(res.status)}`);
  }
}

function walkKebabProblems(dirPath, problems) {
  if (!existsSync(dirPath)) return;
  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    const full = join(dirPath, entry.name);
    if (!KEBAB_PATTERN.test(entry.name)) {
      problems.push(relative(REPO_ROOT, full).replaceAll("\\", "/"));
    }
    if (entry.isDirectory()) {
      walkKebabProblems(full, problems);
    }
  }
}

const nodeMajor = Number(process.versions.node.split(".")[0]);
if (nodeMajor >= 20) {
  ok(`Node ${process.versions.node}`);
} else {
  fail(`Node >= 20 required, got ${process.versions.node}`);
}

const git = spawnSync("git", ["ls-files"], { cwd: REPO_ROOT, encoding: "utf8" });
if (git.status === 0) {
  const tracked = git.stdout.split("\n").filter(Boolean);
  const forbidden = tracked.filter(
    (file) => file.includes("node_modules/") || file.startsWith("dist/") || file.includes("/dist/"),
  );
  if (forbidden.length === 0) {
    ok("no build output or node_modules tracked by git");
  } else {
    fail(`tracked files that must stay ignored: ${forbidden.join(", ")}`);
  }
}

const namingProblems = [];
for (const dir of ["src", "tests", "scripts", "public"]) {
  walkKebabProblems(join(REPO_ROOT, dir), namingProblems);
}
if (namingProblems.length === 0) {
  ok("all files and folders under src/, tests/, scripts/, public/ use kebab-case");
} else {
  fail(`non-kebab-case paths found: ${namingProblems.join(", ")}`);
}

runNodeTool("TypeScript typecheck", "typescript", "tsc", ["--noEmit"]);
runNodeTool("ESLint strict check", "eslint", "eslint", ["."]);
runNodeTool("Prettier format check", "prettier", "prettier", ["--check", "."]);
runNodeTool("Vitest unit tests", "vitest", "vitest", ["run"]);
runNodeTool("Vite production build", "vite", "vite", ["build"]);

if (failures === 0) recordVerification(REPO_ROOT, "check");
console.log(failures > 0 ? `\n${failures} check(s) failed.` : "\nAll checks passed.");
process.exit(failures > 0 ? 1 : 0);
