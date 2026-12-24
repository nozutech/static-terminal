export type SessionId = string & { readonly __brand: "SessionId" };

export type SessionExit = {
  sessionId: SessionId;
  code: number | null;
};

export type ForegroundProcess = {
  pid: number;
  comm: string;
  argv0: string | null;
  argv: string[];
  cwd: string | null;
  sessionId: string | null;
};

export type SessionForeground = {
  sessionId: SessionId;
  foreground: ForegroundProcess | null;
};

export function parseSessionId(value: unknown): SessionId {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error("respuesta de sesión inválida");
  }
  return value as SessionId;
}

export function parseSessionExit(value: unknown): SessionExit | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (typeof record.sessionId !== "string" || record.sessionId.length === 0) {
    return null;
  }
  if (record.code !== null && typeof record.code !== "number") return null;
  return {
    sessionId: record.sessionId as SessionId,
    code: record.code as number | null,
  };
}

function parseArgv(value: unknown): string[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return null;
  if (!value.every((item) => typeof item === "string")) return null;
  return value;
}

export function parseForegroundProcess(value: unknown): ForegroundProcess | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (typeof record.pid !== "number" || !Number.isFinite(record.pid)) return null;
  if (typeof record.comm !== "string") return null;
  if (record.argv0 !== null && typeof record.argv0 !== "string") return null;
  const argv = parseArgv(record.argv);
  if (!argv) return null;
  return {
    pid: record.pid,
    comm: record.comm,
    argv0: record.argv0,
    argv,
    cwd: optionalString(record.cwd),
    sessionId: optionalString(record.sessionId),
  };
}

function optionalString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

export function parseSessionForeground(value: unknown): SessionForeground | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (typeof record.sessionId !== "string" || record.sessionId.length === 0) {
    return null;
  }
  if (record.foreground === null) {
    return { sessionId: record.sessionId as SessionId, foreground: null };
  }
  const foreground = parseForegroundProcess(record.foreground);
  if (!foreground) return null;
  return {
    sessionId: record.sessionId as SessionId,
    foreground,
  };
}

export function parseOutputChunk(value: unknown): Uint8Array | null {
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (value instanceof Uint8Array) return new Uint8Array(value);
  if (Array.isArray(value) && value.every((item) => typeof item === "number")) {
    return Uint8Array.from(value);
  }
  return null;
}
