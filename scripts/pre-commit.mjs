#!/usr/bin/env node
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MAX_BYTES = 10 * 1024 * 1024;
const KEBAB_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+)*$/;

function resolveBin(pkgName, binName) {
  const pkgDir = join(REPO_ROOT, "node_modules", pkgName);
  const pkg = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
  const rel = typeof pkg.bin === "string" ? pkg.bin : pkg.bin[binName];
  return join(pkgDir, rel);
}

const diff = spawnSync("git", ["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"], {
  cwd: REPO_ROOT,
  encoding: "utf8",
});
if (diff.status !== 0) process.exit(0);

const staged = diff.stdout.split("\0").filter(Boolean);
if (staged.length === 0) process.exit(0);

const forbidden = staged.filter(
  (file) => file.includes("node_modules/") || file.startsWith("dist/") || file.includes("/dist/"),
);
if (forbidden.length > 0) {
  console.error("pre-commit: refusing to commit node_modules or dist build output:");
  for (const file of forbidden) console.error(`  ${file}`);
  process.exit(1);
}

const oversized = staged.filter((file) => {
  const full = join(REPO_ROOT, file);
  return existsSync(full) && statSync(full).size > MAX_BYTES;
});
if (oversized.length > 0) {
  console.error(`pre-commit: staged files larger than ${MAX_BYTES / 1048576} MB:`);
  for (const file of oversized) {
    const mb = (statSync(join(REPO_ROOT, file)).size / 1048576).toFixed(1);
    console.error(`  ${file} (${mb} MB)`);
  }
  process.exit(1);
}

const kebabTargets = staged.filter(
  (file) =>
    file.startsWith("src/") ||
    file.startsWith("tests/") ||
    file.startsWith("scripts/") ||
    file.startsWith("public/"),
);
const badNames = kebabTargets.filter((file) =>
  file.split("/").some((segment) => !KEBAB_PATTERN.test(segment)),
);
if (badNames.length > 0) {
  console.error(
    "pre-commit: paths under src/, tests/, scripts/, public/ must use lowercase kebab-case:",
  );
  for (const file of badNames) console.error(`  ${file}`);
  process.exit(1);
}

if (existsSync(join(REPO_ROOT, "node_modules", "prettier"))) {
  const formattable = staged.filter((file) => /\.(ts|mts|mjs|js|json|html|css|md)$/.test(file));
  if (formattable.length > 0) {
    const res = spawnSync(
      process.execPath,
      [resolveBin("prettier", "prettier"), "--check", ...formattable],
      { cwd: REPO_ROOT, stdio: "inherit" },
    );
    if (res.status !== 0) process.exit(1);
  }
}

if (existsSync(join(REPO_ROOT, "node_modules", "eslint"))) {
  const lintable = staged.filter((file) => /\.(ts|mts|mjs|js)$/.test(file));
  if (lintable.length > 0) {
    const res = spawnSync(process.execPath, [resolveBin("eslint", "eslint"), ...lintable], {
      cwd: REPO_ROOT,
      stdio: "inherit",
    });
    if (res.status !== 0) process.exit(1);
  }
}

if (
  existsSync(join(REPO_ROOT, "node_modules", "typescript")) &&
  staged.some((file) => file.endsWith(".ts") || file === "tsconfig.json")
) {
  const res = spawnSync(process.execPath, [resolveBin("typescript", "tsc"), "--noEmit"], {
    cwd: REPO_ROOT,
    stdio: "inherit",
  });
  if (res.status !== 0) process.exit(1);
}
