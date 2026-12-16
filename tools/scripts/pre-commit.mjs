#!/usr/bin/env node
// Pre-commit guard (invoked via husky, see .husky/pre-commit):
//  1. Refuse to commit engine binaries / generated files that must stay ignored.
//  2. Refuse suspiciously large staged files (likely an accidental binary dump).
//  3. If .NET is available and C# files are staged, verify formatting.
//  4. Require Godot .uid sidecars for project scripts and shaders to be staged.
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { GAME_DIR, REPO_ROOT } from "./lib/godot-paths.mjs";
import { findScriptUidProblems } from "./lib/script-uids.mjs";

const MAX_BYTES = 10 * 1024 * 1024;
const diff = spawnSync("git", ["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"], { cwd: REPO_ROOT, encoding: "utf8" });
if (diff.status !== 0) process.exit(0); // not a git repo / nothing staged
const staged = diff.stdout.split("\0").filter(Boolean);
if (staged.length === 0) process.exit(0);

const forbidden = staged.filter((f) =>
  (f.startsWith("tools/godot/") && f !== "tools/godot/.gitkeep") ||
  f.includes("node_modules/") || f.includes("/.godot/") || f.startsWith(".godot/") ||
  f.startsWith("game/bin/") || f.startsWith("game/obj/"));
if (forbidden.length) {
  console.error("pre-commit: these files must never be committed (engine binaries / generated output):");
  forbidden.forEach((f) => console.error(`  ${f}`));
  console.error("They belong in .gitignore. Unstage them with: git restore --staged <file>");
  process.exit(1);
}

const oversized = staged.filter((f) => {
  const full = join(REPO_ROOT, f);
  return existsSync(full) && statSync(full).size > MAX_BYTES;
});
if (oversized.length) {
  console.error(`pre-commit: staged files larger than ${MAX_BYTES / 1048576} MB:`);
  oversized.forEach((f) => console.error(`  ${f} (${(statSync(join(REPO_ROOT, f)).size / 1048576).toFixed(1)} MB)`));
  console.error("If this is intentional game asset data, commit it manually after review or use Git LFS.");
  process.exit(1);
}

const uidProblems = findScriptUidProblems(REPO_ROOT);
if (uidProblems.length) {
  console.error("pre-commit: Godot .uid files are missing from this commit.");
  console.error("Godot 4.4 writes these next to .cs, .gd, and .gdshader files. Commit them;");
  console.error("files under obj/, bin/, and .godot/ stay ignored.");
  uidProblems.forEach((problem) => console.error(`  ${problem}`));
  process.exit(1);
}

if (staged.some((f) => f.endsWith(".cs"))) {
  const dotnet = spawnSync("dotnet", ["--version"], { encoding: "utf8" });
  if (dotnet.status === 0) {
    console.log("pre-commit: dotnet format --verify-no-changes ...");
    const format = spawnSync("dotnet", ["format", join(GAME_DIR, "Fafagame.csproj"), "--verify-no-changes"], { cwd: REPO_ROOT, stdio: "inherit" });
    if (format.status !== 0) {
      console.error("pre-commit: C# formatting check failed. Run: dotnet format game/Fafagame.csproj");
      process.exit(1);
    }
  } else {
    console.log("pre-commit: dotnet not found, skipping C# format check.");
  }
}
