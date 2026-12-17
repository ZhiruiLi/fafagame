const LISTENING_STATE = /^(LISTENING|侦听)$/i;

export function parseDevArgs(argv) {
  return {
    force: argv.includes("--force") || argv.includes("--replace"),
    killOnly: argv.includes("--kill"),
    viteArgs: argv.filter((arg) => arg !== "--kill" && arg !== "--replace"),
  };
}

export function linuxProcessState(stat) {
  const fields = stat
    .slice(stat.lastIndexOf(")") + 1)
    .trim()
    .split(/\s+/);
  return fields[0];
}

export function linuxStartTime(stat, systemStat) {
  const fields = stat
    .slice(stat.lastIndexOf(")") + 1)
    .trim()
    .split(/\s+/);
  const ticks = fields[22 - 3];
  const bootTime = /^btime (\d+)$/m.exec(systemStat)?.[1];
  if (!bootTime || ticks === undefined || !/^\d+$/.test(ticks)) return undefined;
  return `linux:${bootTime}:${ticks}`;
}

export function pidsListeningOnPort(netstatOutput, port) {
  const pids = new Set();
  for (const line of netstatOutput.split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 5) continue;
    const state = parts[3];
    const local = parts[1];
    if (state === undefined || local === undefined || !LISTENING_STATE.test(state)) continue;
    const colon = local.lastIndexOf(":");
    if (colon === -1 || Number(local.slice(colon + 1)) !== port) continue;
    const pid = Number(parts[4]);
    if (Number.isInteger(pid) && pid > 0) pids.add(pid);
  }
  return [...pids];
}

function normalizePathKey(value, platform) {
  const slashed = value.replaceAll("\\", "/").replace(/\/+$/, "");
  return platform === "win32" ? slashed.toLowerCase() : slashed;
}

function mentionsVite(commandLine) {
  return /(?:^|[^a-z0-9])vite(?:[^a-z0-9]|$)/i.test(commandLine);
}

function includesPathPrefix(commandLine, projectRoot, platform) {
  const text = normalizePathKey(commandLine, platform);
  const prefix = normalizePathKey(projectRoot, platform);
  if (prefix.length === 0) return false;
  let from = 0;
  while (from < text.length) {
    const at = text.indexOf(prefix, from);
    if (at === -1) return false;
    const next = text[at + prefix.length];
    if (next === undefined || next === "/" || next === " " || next === '"' || next === "'") {
      return true;
    }
    from = at + prefix.length;
  }
  return false;
}

function commandLineMatches(commandLine, projectRoot, platform) {
  if (commandLine === undefined || commandLine.length === 0) return false;
  return mentionsVite(commandLine) && includesPathPrefix(commandLine, projectRoot, platform);
}

function portFromUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.port === "") return null;
    const port = Number(parsed.port);
    return Number.isInteger(port) && port > 0 ? port : null;
  } catch {
    return null;
  }
}

function asLockRecord(value) {
  if (typeof value !== "object" || value === null) return null;
  const record = value;
  if (record.command !== "dev" && record.command !== "preview" && record.command !== "build") {
    return null;
  }
  if (typeof record.root !== "string" || record.root.length === 0) return null;
  if (typeof record.pid !== "number" || !Number.isInteger(record.pid) || record.pid <= 0)
    return null;
  if (
    record.startTime !== undefined &&
    (typeof record.startTime !== "string" || record.startTime.length === 0)
  ) {
    return null;
  }
  const urls = record.urls;
  if (urls !== undefined && urls !== null) {
    if (typeof urls !== "object") return null;
    if (!Array.isArray(urls.local) || !urls.local.every((item) => typeof item === "string")) {
      return null;
    }
    if (!Array.isArray(urls.network) || !urls.network.every((item) => typeof item === "string")) {
      return null;
    }
  }
  return {
    command: record.command,
    root: record.root,
    pid: record.pid,
    startTime: typeof record.startTime === "string" ? record.startTime : undefined,
    urls: urls ?? null,
  };
}

function identify(record, proc, platform) {
  if (
    record.startTime !== undefined &&
    proc.startTime !== undefined &&
    record.startTime !== proc.startTime
  ) {
    return "reused";
  }
  if (
    record.startTime !== undefined &&
    proc.startTime !== undefined &&
    record.startTime === proc.startTime
  ) {
    return "match";
  }
  if (commandLineMatches(proc.commandLine, record.root, platform)) return "match";
  return "unverified";
}

export function planDevCleanup({ projectRoot, platform, locks, processes, listeners }) {
  const kill = new Set();
  const deleteLocks = [];
  const liveLocks = [];
  const blocked = [];
  const portsWanted = new Set();
  const rootKey = normalizePathKey(projectRoot, platform);

  for (const lock of locks) {
    const record = asLockRecord(lock.record);
    if (record === null || record.command !== "dev") continue;
    if (normalizePathKey(record.root, platform) !== rootKey) continue;

    const urls = record.urls;
    if (urls !== null) {
      for (const url of [...urls.local, ...urls.network]) {
        const port = portFromUrl(url);
        if (port !== null) portsWanted.add(port);
      }
    }

    const proc = processes[record.pid] ?? { alive: false };
    if (!proc.alive) {
      deleteLocks.push(lock.path);
      continue;
    }
    const decision = identify(record, proc, platform);
    if (decision === "match") {
      kill.add(record.pid);
      deleteLocks.push(lock.path);
      liveLocks.push({ path: lock.path, pid: record.pid });
    } else if (decision === "reused") {
      deleteLocks.push(lock.path);
    } else {
      blocked.push({ pid: record.pid, lockPath: lock.path, reason: "unverified" });
    }
  }

  for (const listener of listeners) {
    if (!portsWanted.has(listener.port) || kill.has(listener.pid)) continue;
    const proc = processes[listener.pid] ?? { alive: false };
    if (!proc.alive) continue;
    if (commandLineMatches(proc.commandLine, projectRoot, platform)) kill.add(listener.pid);
  }

  return {
    killPids: [...kill].sort((left, right) => left - right),
    deleteLocks,
    liveLocks,
    blocked,
  };
}
