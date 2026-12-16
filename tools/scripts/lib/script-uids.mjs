// Godot 4.4 writes a sidecar "<file>.uid" next to scripts and shaders the first
// time a machine opens the project. Those ids are part of the project: if they
// are not committed, every checkout mints its own and references drift.
// Build output under obj/, bin/, and .godot/ is a different story and stays ignored.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const SOURCE_EXT = new Set([".cs", ".gd", ".gdshader"]);

function gitLines(repoRoot, args) {
  const result = spawnSync("git", args, { cwd: repoRoot, encoding: "utf8" });
  if (result.status !== 0) return null;
  return result.stdout.split("\0").filter(Boolean);
}

function isGenerated(path) {
  const norm = path.replace(/\\/g, "/");
  return norm.includes("/.godot/") || norm.startsWith(".godot/")
    || norm.includes("/obj/") || norm.startsWith("obj/")
    || norm.includes("/bin/") || norm.startsWith("bin/");
}

function sourceExt(path) {
  const slash = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  const dot = path.lastIndexOf(".");
  if (dot <= slash) return "";
  return path.slice(dot);
}

export function findScriptUidProblems(repoRoot) {
  const tracked = gitLines(repoRoot, ["ls-files", "-z", "--", "game"]);
  if (tracked === null) return [];
  const untracked = gitLines(repoRoot, ["ls-files", "-z", "--others", "--exclude-standard", "--", "game"]) ?? [];
  const dirty = new Set(gitLines(repoRoot, ["diff", "-z", "--name-only", "--", "game"]) ?? []);
  const index = new Set(tracked);
  const problems = new Set();

  const sources = tracked.filter((path) => SOURCE_EXT.has(sourceExt(path)) && !isGenerated(path));
  const trackedSources = new Set(sources);

  for (const source of sources) {
    const uid = `${source}.uid`;
    const sourceOnDisk = existsSync(join(repoRoot, source));
    const uidOnDisk = existsSync(join(repoRoot, uid));
    if (!sourceOnDisk) {
      if (uidOnDisk) {
        problems.add(`${uid} is still present after ${source} was removed. Delete and stage the .uid file too.`);
      } else if (index.has(uid)) {
        problems.add(`${uid} was deleted in the worktree but is still tracked. Stage the deletion.`);
      }
      continue;
    }
    if (!uidOnDisk) {
      problems.add(`${uid} is missing. Open the Godot editor once (or run \`npm run godot -- --headless --path game --import --quit\`) and commit the generated file.`);
      continue;
    }
    if (!index.has(uid)) {
      problems.add(`${uid} is not committed. Stage it with the script so other machines keep the same id.`);
      continue;
    }
    if (dirty.has(uid)) {
      problems.add(`${uid} has unstaged changes. Stage the .uid file before committing.`);
    }
  }

  for (const path of untracked) {
    if (!path.endsWith(".uid") || isGenerated(path)) continue;
    const source = path.slice(0, -".uid".length);
    if (trackedSources.has(source) && !existsSync(join(repoRoot, source))) continue;
    problems.add(`${path} is not committed. Stage it with the script so other machines keep the same id.`);
  }

  for (const path of tracked) {
    if (!path.endsWith(".uid") || isGenerated(path)) continue;
    const source = path.slice(0, -".uid".length);
    if (trackedSources.has(source)) continue;
    if (existsSync(join(repoRoot, path))) {
      problems.add(`${path} is still tracked after ${source} was removed. Delete and stage the .uid file too.`);
    }
  }

  return [...problems];
}
