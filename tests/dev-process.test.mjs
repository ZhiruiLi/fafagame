import { spawn, spawnSync } from "node:child_process";
import { clearTimeout, setTimeout } from "node:timers";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  linuxProcessState,
  linuxStartTime,
  parseDevArgs,
  pidsListeningOnPort,
  planDevCleanup,
} from "../scripts/dev-process.mjs";

const root = "C:/projects/fafagame";

function waitForExit(child) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 2000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function devLock(pid, extra = {}) {
  return {
    path: `locks/${pid}.json`,
    record: {
      command: "dev",
      root,
      configFile: null,
      mode: "development",
      pid,
      urls: { local: ["http://127.0.0.1:5184/"], network: [] },
      ...extra,
    },
  };
}

describe("planDevCleanup", () => {
  it("kills a live dev process when the lock start time still matches", () => {
    const plan = planDevCleanup({
      projectRoot: root,
      platform: "win32",
      locks: [devLock(218316, { startTime: "win32:100" })],
      processes: {
        218316: {
          alive: true,
          startTime: "win32:100",
          commandLine: `node ${root}/node_modules/vite/bin/vite.js`,
        },
      },
      listeners: [{ port: 5184, pid: 218316 }],
    });

    expect(plan.killPids).toEqual([218316]);
    expect(plan.deleteLocks).toEqual(["locks/218316.json"]);
    expect(plan.blocked).toEqual([]);
  });

  it("deletes a lock whose process has already exited", () => {
    const plan = planDevCleanup({
      projectRoot: root,
      platform: "win32",
      locks: [devLock(42, { startTime: "win32:100" })],
      processes: { 42: { alive: false } },
      listeners: [],
    });

    expect(plan.killPids).toEqual([]);
    expect(plan.deleteLocks).toEqual(["locks/42.json"]);
    expect(plan.blocked).toEqual([]);
  });

  it("does not kill a reused pid and still drops the stale lock", () => {
    const plan = planDevCleanup({
      projectRoot: root,
      platform: "win32",
      locks: [devLock(42, { startTime: "win32:100" })],
      processes: {
        42: { alive: true, startTime: "win32:999", commandLine: "C:/Windows/System32/svchost.exe" },
      },
      listeners: [],
    });

    expect(plan.killPids).toEqual([]);
    expect(plan.deleteLocks).toEqual(["locks/42.json"]);
    expect(plan.blocked).toEqual([]);
  });

  it("kills from the command line when the lock has no start time", () => {
    const plan = planDevCleanup({
      projectRoot: root,
      platform: "win32",
      locks: [devLock(7)],
      processes: {
        7: {
          alive: true,
          startTime: "win32:50",
          commandLine: `node ${root}\\node_modules\\vite\\bin\\vite.js`,
        },
      },
      listeners: [],
    });

    expect(plan.killPids).toEqual([7]);
    expect(plan.deleteLocks).toEqual(["locks/7.json"]);
  });

  it("leaves an unverified live process and its lock alone", () => {
    const plan = planDevCleanup({
      projectRoot: root,
      platform: "win32",
      locks: [devLock(7)],
      processes: {
        7: { alive: true, commandLine: "node -e setInterval(() => {}, 1000)" },
      },
      listeners: [],
    });

    expect(plan.killPids).toEqual([]);
    expect(plan.deleteLocks).toEqual([]);
    expect(plan.blocked).toEqual([{ pid: 7, lockPath: "locks/7.json", reason: "unverified" }]);
  });

  it("does not treat another project or a preview lock as this dev server", () => {
    const plan = planDevCleanup({
      projectRoot: root,
      platform: "win32",
      locks: [
        {
          path: "locks/other.json",
          record: {
            command: "dev",
            root: "C:/other/game",
            configFile: null,
            mode: "development",
            pid: 3,
            startTime: "win32:1",
            urls: { local: ["http://127.0.0.1:5173/"], network: [] },
          },
        },
        {
          path: "locks/preview.json",
          record: {
            command: "preview",
            root,
            configFile: null,
            mode: "production",
            pid: 4,
            startTime: "win32:1",
            urls: { local: ["http://127.0.0.1:4173/"], network: [] },
          },
        },
      ],
      processes: {
        3: { alive: true, startTime: "win32:1", commandLine: "node vite.js" },
        4: { alive: true, startTime: "win32:1", commandLine: "node vite.js" },
      },
      listeners: [],
    });

    expect(plan.killPids).toEqual([]);
    expect(plan.deleteLocks).toEqual([]);
    expect(plan.blocked).toEqual([]);
  });

  it("kills a vite process that still holds the locked port after the recorded pid exited", () => {
    const plan = planDevCleanup({
      projectRoot: root,
      platform: "win32",
      locks: [devLock(10, { startTime: "win32:1" })],
      processes: {
        10: { alive: false },
        11: {
          alive: true,
          commandLine: `node ${root}/node_modules/vite/bin/vite.js`,
        },
      },
      listeners: [{ port: 5184, pid: 11 }],
    });

    expect(plan.killPids).toEqual([11]);
    expect(plan.deleteLocks).toEqual(["locks/10.json"]);
  });

  it("does not kill an unrelated process that happens to listen on the same port", () => {
    const plan = planDevCleanup({
      projectRoot: root,
      platform: "win32",
      locks: [devLock(10, { startTime: "win32:1" })],
      processes: {
        10: { alive: false },
        11: { alive: true, commandLine: "C:/Program Files/app/server.exe" },
      },
      listeners: [{ port: 5184, pid: 11 }],
    });

    expect(plan.killPids).toEqual([]);
    expect(plan.deleteLocks).toEqual(["locks/10.json"]);
  });

  it("matches windows paths without caring about slash or case", () => {
    const plan = planDevCleanup({
      projectRoot: "C:\\Projects\\FaFaGame",
      platform: "win32",
      locks: [
        {
          path: "locks/8.json",
          record: {
            command: "dev",
            root: "c:/projects/fafagame",
            configFile: null,
            mode: "development",
            pid: 8,
            urls: { local: [], network: [] },
          },
        },
      ],
      processes: {
        8: {
          alive: true,
          commandLine: "node c:\\projects\\fafagame\\node_modules\\vite\\bin\\vite.js",
        },
      },
      listeners: [],
    });

    expect(plan.killPids).toEqual([8]);
  });
});

describe("parseDevArgs", () => {
  it("keeps Vite's own --force while also requesting a cleanup", () => {
    expect(parseDevArgs(["--force", "--host", "--port", "5180"])).toEqual({
      force: true,
      killOnly: false,
      viteArgs: ["--force", "--host", "--port", "5180"],
    });
  });

  it("treats --replace as a cleanup that Vite should not see", () => {
    expect(parseDevArgs(["--replace", "--host"])).toEqual({
      force: true,
      killOnly: false,
      viteArgs: ["--host"],
    });
  });

  it("treats --kill as a cleanup command that does not start Vite", () => {
    expect(parseDevArgs(["--kill"])).toEqual({
      force: false,
      killOnly: true,
      viteArgs: [],
    });
  });
});

describe("lock helpers", () => {
  it("reads listening pids from Windows netstat output", () => {
    const output = [
      "  TCP    127.0.0.1:5184    0.0.0.0:0    LISTENING    218316",
      "  TCP    127.0.0.1:5173    0.0.0.0:0    LISTENING    99",
      "  TCP    [::1]:5184        [::]:0       LISTENING    218316",
    ].join("\n");

    expect(pidsListeningOnPort(output, 5184)).toEqual([218316]);
  });

  it("reads a zombie state from the field after the process name", () => {
    expect(linuxProcessState("1 (node) Z 0 1")).toBe("Z");
    expect(linuxProcessState("1 (node name) S 0 1")).toBe("S");
  });

  it("builds the same linux start token Vite stores in the lock", () => {
    const stat =
      "1 (node) S 0 1 1 0 -1 0 0 0 0 0 0 0 0 0 0 0 0 0 12345 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0";
    const systemStat = "cpu 0 0 0 0 0 0 0 0\nbtime 1700000000\n";
    expect(linuxStartTime(stat, systemStat)).toBe("linux:1700000000:12345");
  });
});

describe("dev-server command", () => {
  it("kills a process whose command line is this project's Vite and removes the lock", async () => {
    const repoRoot = join(import.meta.dirname, "..");
    const lockDir = mkdtempSync(join(tmpdir(), "fafagame-dev-lock-"));
    const child = spawn(
      process.execPath,
      [
        "-e",
        "setInterval(() => {}, 1000)",
        join(repoRoot, "node_modules", "vite", "bin", "vite.js"),
      ],
      { windowsHide: true, stdio: "ignore" },
    );

    try {
      writeFileSync(
        join(lockDir, "server.json"),
        JSON.stringify({
          command: "dev",
          root: repoRoot,
          configFile: null,
          mode: "development",
          pid: child.pid,
          urls: { local: [], network: [] },
        }),
      );

      const result = spawnSync(
        process.execPath,
        [join(repoRoot, "scripts", "dev-server.mjs"), "--kill"],
        {
          cwd: repoRoot,
          encoding: "utf8",
          env: { ...process.env, FAFAGAME_DEV_LOCK_DIR: lockDir },
        },
      );

      expect(result.status).toBe(0);
      expect(result.stdout).toContain(String(child.pid));
      expect(() => readFileSync(join(lockDir, "server.json"), "utf8")).toThrow();
      await waitForExit(child);
      expect(child.exitCode !== null || child.signalCode !== null).toBe(true);
    } finally {
      if (child.exitCode === null && child.signalCode === null && child.pid !== undefined) {
        if (process.platform === "win32") {
          spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true });
        } else {
          try {
            process.kill(child.pid, "SIGKILL");
          } catch {
            // already gone
          }
        }
      }
      rmSync(lockDir, { recursive: true, force: true });
    }
  }, 20000);

  it("does not kill an unrelated live pid recorded in a stale lock", async () => {
    const repoRoot = join(import.meta.dirname, "..");
    const lockDir = mkdtempSync(join(tmpdir(), "fafagame-dev-lock-"));
    mkdirSync(lockDir, { recursive: true });
    const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
      windowsHide: true,
      stdio: "ignore",
    });

    try {
      writeFileSync(
        join(lockDir, "stale.json"),
        JSON.stringify({
          command: "dev",
          root: repoRoot,
          configFile: null,
          mode: "development",
          pid: child.pid,
          startTime: "win32:1",
          urls: { local: [], network: [] },
        }),
      );

      const result = spawnSync(
        process.execPath,
        [join(repoRoot, "scripts", "dev-server.mjs"), "--kill"],
        {
          cwd: repoRoot,
          encoding: "utf8",
          env: { ...process.env, FAFAGAME_DEV_LOCK_DIR: lockDir },
        },
      );

      expect(result.status).toBe(0);
      expect(child.exitCode).toBeNull();
      expect(child.signalCode).toBeNull();
      expect(() => readFileSync(join(lockDir, "stale.json"), "utf8")).toThrow();
    } finally {
      if (child.exitCode === null && child.pid !== undefined) {
        if (process.platform === "win32") {
          spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true });
        } else {
          try {
            process.kill(child.pid, "SIGKILL");
          } catch {
            // already gone
          }
        }
      }
      rmSync(lockDir, { recursive: true, force: true });
    }
  }, 20000);
});
