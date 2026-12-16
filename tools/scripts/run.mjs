#!/usr/bin/env node
// The Godot player does not compile C#. It only loads the assembly already
// built under game/.godot/mono/temp. A fresh checkout, or a pull that adds
// new script classes, otherwise fails with "class could not be found".
import { spawnSync } from "node:child_process";

const build = spawnSync("dotnet", ["build", "game/Fafagame.csproj", "--nologo"], {
  stdio: "inherit",
  shell: false,
});
if (build.error) {
  console.error(build.error.message);
  process.exit(1);
}
if ((build.status ?? 1) !== 0) process.exit(build.status ?? 1);

const userArgs = process.argv.slice(2);
const godotArgs = ["--path", "game", ...(userArgs.length > 0 ? ["--", ...userArgs] : [])];
const result = spawnSync(process.execPath, ["tools/scripts/godot.mjs", ...godotArgs], {
  stdio: "inherit",
  shell: false,
});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
