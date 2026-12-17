import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  fingerprintFiles,
  followupFor,
  parsePushUpdates,
  parseStatusZ,
  pathsForPush,
  recordVerification,
  requiredCommand,
} from "../scripts/verification.mjs";

const repoRoot = join(import.meta.dirname, "..");

describe("requiredCommand", () => {
  it("ignores docs and asks for unit tests when simulation code changes", () => {
    expect(requiredCommand(["README.md", "docs/design/specs/example.md"])).toBe("none");
    expect(requiredCommand(["src/sim/farm-rules.ts", "tests/farm-rules.test.ts"])).toBe("test");
    expect(requiredCommand(["src/content/items.json"])).toBe("test");
    expect(requiredCommand(["src/main.ts"])).toBe("check");
  });

  it("asks for the full check when view, scripts, or tooling change", () => {
    expect(requiredCommand(["src/view/island-game.ts"])).toBe("check");
    expect(requiredCommand(["scripts/check.mjs"])).toBe("check");
    expect(requiredCommand(["package.json"])).toBe("check");
    expect(requiredCommand([".github/workflows/check.yml"])).toBe("check");
  });

  it("uses the full check when a view file is mixed with simulation files", () => {
    expect(requiredCommand(["src/sim/types.ts", "src/view/props.ts"])).toBe("check");
  });
});

describe("followupFor", () => {
  const dirty = ["src/sim/types.ts"];
  const fingerprint = "abc";

  it("stays quiet when the recorded test matches the dirty simulation files", () => {
    expect(
      followupFor({
        status: "completed",
        loopCount: 0,
        dirtyPaths: dirty,
        fingerprint,
        stamp: { command: "test", fingerprint },
      }),
    ).toBeNull();
  });

  it("accepts a full check as covering a test-only change", () => {
    expect(
      followupFor({
        status: "completed",
        loopCount: 0,
        dirtyPaths: dirty,
        fingerprint,
        stamp: { command: "check", fingerprint },
      }),
    ).toBeNull();
  });

  it("asks once when simulation changes have no matching test record", () => {
    const message = followupFor({
      status: "completed",
      loopCount: 0,
      dirtyPaths: dirty,
      fingerprint,
      stamp: null,
    });
    expect(message).toContain("npm test");
    expect(message).toContain("npm run check");
  });

  it("does not accept a unit-test record for a view change", () => {
    const message = followupFor({
      status: "completed",
      loopCount: 0,
      dirtyPaths: ["src/view/island-game.ts"],
      fingerprint,
      stamp: { command: "test", fingerprint },
    });
    expect(message).toContain("npm run check");
  });

  it("does not ask again after the hook already continued this conversation", () => {
    expect(
      followupFor({
        status: "completed",
        loopCount: 1,
        dirtyPaths: dirty,
        fingerprint,
        stamp: null,
      }),
    ).toBeNull();
  });

  it("does not ask when the turn was aborted or only docs changed", () => {
    expect(
      followupFor({
        status: "aborted",
        loopCount: 0,
        dirtyPaths: dirty,
        fingerprint,
        stamp: null,
      }),
    ).toBeNull();
    expect(
      followupFor({
        status: "completed",
        loopCount: 0,
        dirtyPaths: ["README.md"],
        fingerprint: "docs",
        stamp: null,
      }),
    ).toBeNull();
  });
});

describe("git text parsers", () => {
  it("reads porcelain -z paths, including a rename", () => {
    const text = " M src/sim/types.ts\0?? tests/farm.test.ts\0R  src/old.ts\0src/new.ts\0";
    expect(parseStatusZ(text)).toEqual([
      "src/sim/types.ts",
      "tests/farm.test.ts",
      "src/old.ts",
      "src/new.ts",
    ]);
  });

  it("hashes file bytes so an edit changes the fingerprint", () => {
    const root = mkdtempSync(join(tmpdir(), "fafagame-fingerprint-"));
    try {
      writeFileSync(join(root, "a.ts"), "one\n");
      const first = fingerprintFiles(root, ["a.ts"]);
      writeFileSync(join(root, "a.ts"), "two\n");
      expect(fingerprintFiles(root, ["a.ts"])).not.toBe(first);
      expect(fingerprintFiles(root, ["missing.ts"])).not.toBe(first);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("parses pre-push lines and skips branch deletes", () => {
    const text = [
      "refs/heads/topic abc remote/topic def",
      "refs/heads/gone 0000000000000000000000000000000000000000 remote/gone abc",
    ].join("\n");
    expect(parsePushUpdates(text)).toEqual([
      {
        localRef: "refs/heads/topic",
        localSha: "abc",
        remoteRef: "remote/topic",
        remoteSha: "def",
      },
      {
        localRef: "refs/heads/gone",
        localSha: "0000000000000000000000000000000000000000",
        remoteRef: "remote/gone",
        remoteSha: "abc",
      },
    ]);
    const names = pathsForPush(parsePushUpdates(text), (from, to) => [`${from}..${to}`]);
    expect(names).toEqual(["def..abc"]);
  });

  it("uses origin/master as the base for a new branch", () => {
    const updates = parsePushUpdates(
      "refs/heads/topic abc remote/topic 0000000000000000000000000000000000000000",
    );
    expect(pathsForPush(updates, (from, to) => [`${from}..${to}`], true)).toEqual([
      "origin/master..abc",
    ]);
  });
});

describe("agent stop hook", () => {
  it("asks for tests when a dirty simulation file has no verification stamp", () => {
    const root = mkdtempSync(join(tmpdir(), "fafagame-stop-"));
    try {
      git(root, ["init"]);
      mkdirSync(join(root, "src", "sim"), { recursive: true });
      writeFileSync(join(root, "src", "sim", "sample.ts"), "export const n = 1;\n");
      const result = runStop(root, { status: "completed", loop_count: 0 });
      expect(result.status).toBe(0);
      expect(result.json.followup_message).toContain("npm test");

      recordVerification(root, "test");
      const again = runStop(root, { status: "completed", loop_count: 0 });
      expect(again.status).toBe(0);
      expect(again.json.followup_message).toBeUndefined();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

function git(cwd, args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout);
  }
}

function runStop(cwd, input) {
  const result = spawnSync(process.execPath, [join(repoRoot, "scripts", "agent-stop.mjs")], {
    cwd,
    input: JSON.stringify(input),
    encoding: "utf8",
  });
  let json;
  try {
    json = JSON.parse(result.stdout);
  } catch {
    json = { raw: result.stdout };
  }
  return { status: result.status, json, stderr: result.stderr };
}
