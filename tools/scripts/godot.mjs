#!/usr/bin/env node
// Launches the Godot binary downloaded by `npm run setup`, passing all
// arguments through. Examples:
//   npm run editor          -> godot --editor --path game
//   npm run godot -- --help -> godot --help
import { spawnSync } from "node:child_process";
import { findGodotBinary, readPin } from "./lib/godot-paths.mjs";

const { version } = readPin();
const binary = findGodotBinary(version);
if (!binary) {
  console.error(`Godot ${version} is not installed yet. Run \`npm run setup\` first (downloads it into tools/godot/, which is git-ignored).`);
  process.exit(1);
}

const result = spawnSync(binary, process.argv.slice(2), { stdio: "inherit", shell: false });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
