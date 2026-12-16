#!/usr/bin/env node
// Downloads the pinned Godot (.NET/mono) engine into tools/godot/<version>/,
// which is git-ignored. Idempotent: skips the download when the binary is
// already present. Usage: npm run setup [-- --force]
import { createHash } from "node:crypto";
import { chmodSync, createWriteStream, existsSync, mkdirSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { GODOT_HOME, findGodotBinary, installDir, platformAsset, readPin } from "./lib/godot-paths.mjs";

const force = process.argv.includes("--force");
const pin = readPin();
const { version } = pin;
const { asset, kind } = platformAsset(version);
const dir = installDir(version);
const cacheDir = join(GODOT_HOME, ".cache");
const zipPath = join(cacheDir, asset);
const baseUrl = `https://github.com/godotengine/godot/releases/download/${version}`;

function run(cmd, args, opts = {}) {
  const result = spawnSync(cmd, args, { stdio: "inherit", shell: false, ...opts });
  if (result.status !== 0) throw new Error(`Command failed (${result.status}): ${cmd} ${args.join(" ")}`);
}

function godotVersion(binary) {
  const result = spawnSync(binary, ["--version"], { encoding: "utf8" });
  return (result.stdout || result.stderr || "").trim();
}

async function download(url, dest) {
  console.log(`Downloading ${url}`);
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok || !res.body) throw new Error(`Download failed: HTTP ${res.status} ${url}`);
  const total = Number(res.headers.get("content-length") ?? 0);
  let done = 0;
  let lastLog = 0;
  const file = createWriteStream(dest);
  const reader = res.body.getReader();
  for (;;) {
    const { done: end, value } = await reader.read();
    if (end) break;
    done += value.length;
    file.write(Buffer.from(value));
    if (done - lastLog > 16 * 1024 * 1024) {
      lastLog = done;
      console.log(`  ${(done / 1048576).toFixed(0)}${total ? ` / ${(total / 1048576).toFixed(0)}` : ""} MB`);
    }
  }
  await new Promise((resolvePromise) => file.end(resolvePromise));
  console.log(`Saved ${(done / 1048576).toFixed(1)} MB -> ${dest}`);
}

async function verifyChecksum() {
  try {
    const res = await fetch(`${baseUrl}/SHA512-SUMS.txt`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const line = (await res.text()).split("\n").find((l) => l.trim().endsWith(asset));
    if (!line) throw new Error(`${asset} not listed`);
    const expected = line.trim().split(/\s+/)[0].toLowerCase();
    const actual = createHash("sha512").update(await readFile(zipPath)).digest("hex");
    if (actual !== expected) {
      rmSync(zipPath, { force: true });
      throw new Error("SHA512 mismatch, downloaded file deleted. Re-run `npm run setup`.");
    }
    console.log("SHA512 checksum OK.");
  } catch (err) {
    if (String(err.message).includes("SHA512 mismatch")) throw err;
    console.warn(`Warning: could not verify checksum (${err.message}), continuing.`);
  }
}

function extract() {
  mkdirSync(dir, { recursive: true });
  if (kind === "win") {
    run("powershell", [
      "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command",
      `Expand-Archive -LiteralPath '${zipPath.replaceAll("'", "''")}' -DestinationPath '${dir.replaceAll("'", "''")}' -Force`,
    ]);
  } else {
    const unzip = spawnSync("unzip", ["-v"], { encoding: "utf8" });
    if (unzip.status === 0) run("unzip", ["-q", "-o", zipPath, "-d", dir]);
    else run("python3", ["-m", "zipfile", "-e", zipPath, dir]);
  }
}

const existing = findGodotBinary(version);
if (existing && !force) {
  console.log(`Godot ${version} already installed: ${existing}`);
  console.log(`Version: ${godotVersion(existing)}`);
  process.exit(0);
}

if (force) rmSync(dir, { recursive: true, force: true });
mkdirSync(cacheDir, { recursive: true });
if (!existsSync(zipPath)) await download(`${baseUrl}/${asset}`, zipPath);
else console.log(`Using cached ${zipPath}`);
await verifyChecksum();
extract();

const binary = findGodotBinary(version);
if (!binary) throw new Error(`Extraction finished but no Godot binary found under ${dir}`);
if (kind !== "win") chmodSync(binary, 0o755);
console.log(`Godot installed: ${binary}`);
console.log(`Version: ${godotVersion(binary)}`);
console.log("\nNext: npm run editor   (or: npm run build / npm run run)");
const dotnet = spawnSync("dotnet", ["--version"], { encoding: "utf8" });
if (dotnet.status !== 0) {
  console.warn("Warning: `dotnet` not found. Godot C# needs the .NET 8 SDK: https://dotnet.microsoft.com/download");
}
