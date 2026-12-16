export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readString(obj: Record<string, unknown>, key: string, fallback = ""): string {
  const value = obj[key];
  return typeof value === "string" ? value : fallback;
}

export function requireString(obj: Record<string, unknown>, key: string, context: string): string {
  const value = obj[key];
  if (typeof value !== "string") {
    throw new Error(`Expected string '${key}' in ${context}.`);
  }
  return value;
}

export function readOptionalString(obj: Record<string, unknown>, key: string): string | null {
  const value = obj[key];
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== "string") {
    throw new Error(`Expected string or null for '${key}'.`);
  }
  return value;
}

export function readInt(obj: Record<string, unknown>, key: string, fallback = 0): number {
  const value = obj[key];
  return typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : fallback;
}

export function requireInt(obj: Record<string, unknown>, key: string, context: string): number {
  const value = obj[key];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Expected integer '${key}' in ${context}.`);
  }
  return Math.trunc(value);
}

export function readNumber(obj: Record<string, unknown>, key: string, fallback = 0): number {
  const value = obj[key];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function requireNumber(obj: Record<string, unknown>, key: string, context: string): number {
  const value = obj[key];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Expected number '${key}' in ${context}.`);
  }
  return value;
}

export function readBoolean(obj: Record<string, unknown>, key: string, fallback = false): boolean {
  const value = obj[key];
  return typeof value === "boolean" ? value : fallback;
}

export function readStringArray(obj: Record<string, unknown>, key: string): readonly string[] {
  const value = obj[key];
  if (!Array.isArray(value)) {
    return [];
  }
  const result: string[] = [];
  for (const item of value) {
    if (typeof item === "string") {
      result.push(item);
    }
  }
  return result;
}

export function readObject(
  obj: Record<string, unknown>,
  key: string,
  context: string,
): Record<string, unknown> {
  const value = obj[key];
  if (!isRecord(value)) {
    throw new Error(`Expected object '${key}' in ${context}.`);
  }
  return value;
}

export function readArray(
  obj: Record<string, unknown>,
  key: string,
  context: string,
): readonly unknown[] {
  const value = obj[key];
  if (!Array.isArray(value)) {
    throw new Error(`Expected array '${key}' in ${context}.`);
  }
  return value;
}

export function readStringMap(
  obj: Record<string, unknown>,
  key: string,
): ReadonlyMap<string, string> {
  const value = obj[key];
  const map = new Map<string, string>();
  if (!isRecord(value)) {
    return map;
  }
  for (const [entryKey, entryVal] of Object.entries(value)) {
    if (typeof entryVal === "string") {
      map.set(entryKey, entryVal);
    }
  }
  return map;
}

export function readIntMap(obj: Record<string, unknown>, key: string): ReadonlyMap<string, number> {
  const value = obj[key];
  const map = new Map<string, number>();
  if (!isRecord(value)) {
    return map;
  }
  for (const [entryKey, entryVal] of Object.entries(value)) {
    if (typeof entryVal === "number" && Number.isFinite(entryVal)) {
      map.set(entryKey, Math.trunc(entryVal));
    }
  }
  return map;
}
