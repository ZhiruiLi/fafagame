#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  linuxProcessState,
  linuxStartTime,
  parseDevArgs,
  pidsListeningOnPort,
  planDevCleanup,
} from "./dev-process.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function isAlive(pid) {
  try {
    process.kill(pid, 0);
  } catch (error) {
    return !(error instanceof Error && "code" in error && error.code === "ESRCH");
  }
  if (process.platform !== "linux") return true;
  try {
    return linuxProcessState(readFileSync(`/proc/${pid}/stat`, "utf8")) !== "Z";
  } catch {
    return false;
  }
}

function readLocks(lockDir) {
  if (!existsSync(lockDir)) return [];
  const locks = [];
  for (const name of readdirSync(lockDir)) {
    if (!name.endsWith(".json")) continue;
    const path = join(lockDir, name);
    try {
      locks.push({ path, record: JSON.parse(readFileSync(path, "utf8")) });
    } catch {
      locks.push({ path, record: null });
    }
  }
  return locks;
}

function runPowerShell(script) {
  const result = spawnSync(
    "powershell.exe",
    [
      "-NoLogo",
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); " + script,
    ],
    { windowsHide: true, encoding: "utf8", timeout: 15000 },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error((result.stderr || result.stdout || "powershell failed").trim());
  }
  return result.stdout.trim();
}

function inspectWindows(pid) {
  const output = runPowerShell(`
    $p = Get-CimInstance Win32_Process -Filter "ProcessId = ${pid}"
    if (-not $p) { '{"alive":false}'; exit 0 }
    $ticks = $null
    if ($p.CreationDate) { $ticks = $p.CreationDate.ToUniversalTime().Ticks }
    [pscustomobject]@{
      alive = $true
      startTime = $(if ($null -ne $ticks) { "win32:$ticks" } else { $null })
      commandLine = [string]$p.CommandLine
    } | ConvertTo-Json -Compress
  `);
  const parsed = JSON.parse(output);
  return {
    alive: parsed.alive === true,
    ...(typeof parsed.startTime === "string" && parsed.startTime.length > 0
      ? { startTime: parsed.startTime }
      : {}),
    ...(typeof parsed.commandLine === "string" ? { commandLine: parsed.commandLine } : {}),
  };
}

function inspectLinux(pid) {
  if (!isAlive(pid)) return { alive: false };
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    const systemStat = readFileSync("/proc/stat", "utf8");
    const commandLine = readFileSync(`/proc/${pid}/cmdline`, "utf8").replaceAll("\0", " ").trim();
    const startTime = linuxStartTime(stat, systemStat);
    return {
      alive: true,
      ...(startTime !== undefined ? { startTime } : {}),
      commandLine,
    };
  } catch {
    return { alive: true };
  }
}

function inspectPosix(pid) {
  if (!isAlive(pid)) return { alive: false };
  const args = spawnSync("ps", ["-p", String(pid), "-o", "args="], { encoding: "utf8" });
  const started = spawnSync("ps", ["-p", String(pid), "-o", "lstart="], {
    encoding: "utf8",
    env: { ...process.env, LC_ALL: "C", TZ: "UTC" },
  });
  const commandLine = (args.stdout ?? "").trim();
  const start = (started.stdout ?? "").trim();
  return {
    alive: true,
    ...(commandLine.length > 0 ? { commandLine } : {}),
    ...(start.length > 0 ? { startTime: `${process.platform}:${start}` } : {}),
  };
}

function inspectProcess(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return { alive: false };
  try {
    if (process.platform === "win32") return inspectWindows(pid);
    if (process.platform === "linux") return inspectLinux(pid);
    return inspectPosix(pid);
  } catch {
    return isAlive(pid) ? { alive: true } : { alive: false };
  }
}

function listeningPids(port) {
  if (process.platform === "win32") {
    const result = spawnSync("netstat", ["-ano", "-p", "TCP"], {
      windowsHide: true,
      encoding: "utf8",
    });
    return pidsListeningOnPort(result.stdout ?? "", port);
  }
  const result = spawnSync("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"], {
    encoding: "utf8",
  });
  if (result.status !== 0) return [];
  return (result.stdout ?? "")
    .split(/\s+/)
    .map((item) => Number(item))
    .filter((pid) => Number.isInteger(pid) && pid > 0);
}

function killPid(pid) {
  if (pid === process.pid) throw new Error(`refusing to kill the current process ${pid}`);
  if (process.platform === "win32") {
    const result = spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], {
      windowsHide: true,
      encoding: "utf8",
    });
    if (result.status === 0) return;
    const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
    if (/not found/i.test(output) || output.includes("没有找到")) return;
    throw new Error(output.trim() || `taskkill ${pid} failed`);
  }
  try {
    process.kill(pid, "SIGTERM");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ESRCH") return;
    throw error;
  }
}

async function waitUntilDead(pid) {
  const started = Date.now();
  let escalated = false;
  while (Date.now() - started < 3000) {
    if (!isAlive(pid)) return true;
    if (!escalated && process.platform !== "win32" && Date.now() - started >= 400) {
      escalated = true;
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // The process can exit between the liveness check and this signal.
      }
    }
    await delay(100);
  }
  return !isAlive(pid);
}

function collectPlan(repoRoot) {
  const lockDir =
    process.env.FAFAGAME_DEV_LOCK_DIR ?? join(repoRoot, "node_modules", ".vite", "lock");
  const locks = readLocks(lockDir);
  const processes = {};
  const pids = new Set();
  for (const lock of locks) {
    const pid = lock.record?.pid;
    if (Number.isInteger(pid) && pid > 0) pids.add(pid);
  }
  for (const pid of pids) processes[pid] = inspectProcess(pid);

  const listeners = [];
  const seenPorts = new Set();
  for (const lock of locks) {
    const urls = lock.record?.urls;
    if (urls === null || urls === undefined || typeof urls !== "object") continue;
    for (const url of [...(urls.local ?? []), ...(urls.network ?? [])]) {
      let port;
      try {
        const parsed = new URL(url);
        port = parsed.port === "" ? null : Number(parsed.port);
      } catch {
        port = null;
      }
      if (port === null || !Number.isInteger(port) || seenPorts.has(port)) continue;
      seenPorts.add(port);
      for (const listenerPid of listeningPids(port)) {
        listeners.push({ port, pid: listenerPid });
        if (processes[listenerPid] === undefined)
          processes[listenerPid] = inspectProcess(listenerPid);
      }
    }
  }

  return planDevCleanup({
    projectRoot: repoRoot,
    platform: process.platform,
    locks,
    processes,
    listeners,
  });
}

async function applyPlan(plan) {
  const failed = [];
  for (const pid of plan.killPids) {
    try {
      killPid(pid);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`未能结束 PID ${pid}：${message}`);
      failed.push(pid);
    }
  }
  for (const pid of plan.killPids) {
    if (failed.includes(pid)) continue;
    if (!(await waitUntilDead(pid))) {
      console.error(`PID ${pid} 在结束后仍在运行。`);
      failed.push(pid);
    }
  }

  const survived = new Set(failed);
  let removed = 0;
  for (const lockPath of plan.deleteLocks) {
    const owner = plan.liveLocks.find((item) => item.path === lockPath);
    if (owner !== undefined && survived.has(owner.pid)) continue;
    try {
      rmSync(lockPath, { force: true });
      removed += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`未能删除锁 ${lockPath}：${message}`);
      failed.push(lockPath);
    }
  }

  for (const pid of plan.killPids) {
    if (!failed.includes(pid)) console.log(`已结束 Vite 开发进程 PID ${pid}。`);
  }
  if (removed > 0 && plan.killPids.length === 0) console.log("已删除过期的 Vite 开发锁。");
  for (const item of plan.blocked) {
    console.error(`PID ${item.pid} 仍在运行，但无法确认它是本项目的 Vite，未结束该进程。`);
  }

  return failed.length === 0 && plan.blocked.length === 0;
}

function resolveViteBin(repoRoot) {
  const pkgPath = join(repoRoot, "node_modules", "vite", "package.json");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
  const rel = typeof pkg.bin === "string" ? pkg.bin : pkg.bin.vite;
  return join(repoRoot, "node_modules", "vite", rel);
}

function startVite(repoRoot, viteArgs) {
  const child = spawn(process.execPath, [resolveViteBin(repoRoot), ...viteArgs], {
    cwd: repoRoot,
    stdio: "inherit",
    windowsHide: false,
  });
  child.on("error", (error) => {
    console.error(error.message);
    process.exit(1);
  });
  child.on("exit", (code) => {
    process.exit(code ?? 1);
  });
}

async function main() {
  const args = parseDevArgs(process.argv.slice(2));
  if (args.killOnly || args.force) {
    const plan = collectPlan(REPO_ROOT);
    const idle =
      plan.killPids.length === 0 && plan.deleteLocks.length === 0 && plan.blocked.length === 0;
    if (idle && args.killOnly) console.log("没有发现本项目的 Vite 开发进程。");
    const ok = idle || (await applyPlan(plan));
    if (!ok) process.exit(1);
    if (args.killOnly) process.exit(0);
  }
  startVite(REPO_ROOT, args.viteArgs);
}

await main();
