#!/usr/bin/env node
// Repository / environment sanity checks. Structural problems fail (exit 1);
// missing local tools (Godot not downloaded yet, dotnet absent) only warn,
// so this stays useful on a fresh clone before `npm run setup`.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { GAME_DIR, REPO_ROOT, findGodotBinary, readPin } from "./lib/godot-paths.mjs";
import { findScriptUidProblems } from "./lib/script-uids.mjs";

let failures = 0;
const ok = (msg) => console.log(`  OK    ${msg}`);
const warn = (msg) => console.log(`  WARN  ${msg}`);
const fail = (msg) => { failures++; console.log(`  FAIL  ${msg}`); };

const pin = readPin();
console.log(`Pinned Godot: ${pin.version} (Godot.NET.Sdk ${pin.sdkVersion})`);

const nodeMajor = Number(process.versions.node.split(".")[0]);
nodeMajor >= 20 ? ok(`Node ${process.versions.node}`) : fail(`Node >= 20 required, got ${process.versions.node}`);

const projectFile = join(GAME_DIR, "project.godot");
if (!existsSync(projectFile)) fail("game/project.godot missing");
else {
  const content = readFileSync(projectFile, "utf8");
  content.includes("run/main_scene") ? ok("game/project.godot has a main scene") : fail("game/project.godot lacks run/main_scene");
}

const csprojPath = join(GAME_DIR, "Fafagame.csproj");
if (!existsSync(csprojPath)) fail("game/Fafagame.csproj missing");
else {
  const csproj = readFileSync(csprojPath, "utf8");
  csproj.includes(`Godot.NET.Sdk/${pin.sdkVersion}`)
    ? ok("csproj Godot.NET.Sdk version matches pin")
    : fail(`csproj must reference Godot.NET.Sdk/${pin.sdkVersion} (see tools/godot-version.json)`);
}

const git = spawnSync("git", ["ls-files"], { cwd: REPO_ROOT, encoding: "utf8" });
if (git.status === 0) {
  const tracked = git.stdout.split("\n").filter(Boolean);
  const bad = tracked.filter((f) =>
    (f.startsWith("tools/godot/") && f !== "tools/godot/.gitkeep") ||
    f.includes("node_modules/") || f.includes("/.godot/") || f.startsWith(".godot/"));
  bad.length === 0 ? ok("no engine binaries / generated files tracked by git") : fail(`tracked files that must stay ignored: ${bad.join(", ")}`);
} else {
  warn("git not available, skipped tracked-files check");
}

const uidProblems = findScriptUidProblems(REPO_ROOT);
uidProblems.length === 0
  ? ok("Godot .uid sidecars for scripts and shaders are committed")
  : uidProblems.forEach((problem) => fail(problem));

const binary = findGodotBinary(pin.version);
if (!binary) warn(`Godot not downloaded yet - run \`npm run setup\``);
else {
  const version = spawnSync(binary, ["--version"], { encoding: "utf8" });
  const out = (version.stdout || "").trim();
  out.startsWith(pin.sdkVersion) ? ok(`Godot binary: ${out}`) : warn(`Godot binary reports "${out}", expected ${pin.version}`);
}

const dotnet = spawnSync("dotnet", ["--version"], { encoding: "utf8" });
dotnet.status === 0 ? ok(`dotnet SDK ${(dotnet.stdout || "").trim()}`) : warn("dotnet SDK not found - .NET 8 SDK is required for C#: https://dotnet.microsoft.com/download");

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll structural checks passed.");
process.exit(failures ? 1 : 0);
