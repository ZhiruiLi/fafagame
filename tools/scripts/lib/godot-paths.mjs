import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
export const TOOLS_DIR = join(REPO_ROOT, "tools");
export const GODOT_HOME = join(TOOLS_DIR, "godot");
export const GAME_DIR = join(REPO_ROOT, "game");

export function readPin() {
  const pinPath = join(TOOLS_DIR, "godot-version.json");
  const pin = JSON.parse(readFileSync(pinPath, "utf8"));
  if (!pin.version) throw new Error(`Missing "version" in ${pinPath}`);
  return { ...pin, sdkVersion: pin.version.replace(/-.*$/, "") };
}

/** Asset file name + binary search hints for the current OS/arch. */
export function platformAsset(version) {
  const { platform, arch } = process;
  if (platform === "win32" && arch === "x64") {
    return { asset: `Godot_v${version}_mono_win64.zip`, kind: "win" };
  }
  if (platform === "darwin") {
    return { asset: `Godot_v${version}_mono_macos.universal.zip`, kind: "mac" };
  }
  if (platform === "linux" && arch === "x64") {
    return { asset: `Godot_v${version}_mono_linux_x86_64.zip`, kind: "linux" };
  }
  if (platform === "linux" && arch === "arm64") {
    return { asset: `Godot_v${version}_mono_linux_arm64.zip`, kind: "linux" };
  }
  throw new Error(`Unsupported platform for Godot download: ${platform}/${arch}`);
}

export function installDir(version) {
  return join(GODOT_HOME, version);
}

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === "Godot.app") out.push(full);
      else walk(full, out);
    } else {
      out.push(full);
    }
  }
  return out;
}

/** Locate the Godot executable inside an extracted install dir. Returns null if absent. */
export function findGodotBinary(version) {
  const dir = installDir(version);
  const files = walk(dir);
  if (process.platform === "darwin") {
    const appBinary = files.find((f) => f.endsWith(join("Godot.app", "Contents", "MacOS", "Godot")));
    if (appBinary) return appBinary;
  }
  if (process.platform === "win32") {
    const exes = files.filter((f) => /Godot_v.*\.exe$/i.test(f.split(/[\\/]/).pop()));
    // Prefer the GUI exe over the *_console.exe companion.
    return exes.find((f) => !/_console\.exe$/i.test(f)) ?? exes[0] ?? null;
  }
  const bins = files.filter((f) => /^Godot_v[^/\\]*$/.test(f.split(/[\\/]/).pop()));
  return bins[0] ?? null;
}
