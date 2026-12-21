export type SessionId = string & { readonly __brand: "SessionId" };

export type SessionExit = {
  sessionId: SessionId;
  code: number | null;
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

export function parseOutputChunk(value: unknown): Uint8Array | null {
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (value instanceof Uint8Array) return new Uint8Array(value);
  if (Array.isArray(value) && value.every((item) => typeof item === "number")) {
    return Uint8Array.from(value);
  }
  return null;
}
