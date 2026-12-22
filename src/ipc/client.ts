import { Channel, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  parseOutputChunk,
  parseSessionExit,
  parseSessionForeground,
  parseSessionId,
  type ForegroundProcess,
  type SessionId,
} from "./protocol";

export type Unlisten = () => void;

export type SpawnRequest = {
  cwd?: string;
  cols: number;
  rows: number;
};

export type TermSize = {
  cols: number;
  rows: number;
};

export type SessionClient = {
  spawn(req: SpawnRequest): Promise<SessionId>;
  write(id: SessionId, data: Uint8Array): Promise<void>;
  resize(id: SessionId, size: TermSize): Promise<void>;
  close(id: SessionId): Promise<void>;
  onOutput(id: SessionId, cb: (data: Uint8Array) => void): Unlisten;
  onExit(id: SessionId, cb: (code: number | null) => void): Unlisten;
  onForeground(
    id: SessionId,
    cb: (proc: ForegroundProcess | null) => void,
  ): Unlisten;
};

function createSessionClient(): SessionClient {
  const outputListeners = new Map<SessionId, (data: Uint8Array) => void>();
  const outputBuffers = new Map<SessionId, Uint8Array[]>();
  const exitListeners = new Map<SessionId, (code: number | null) => void>();
  const exitBuffers = new Map<SessionId, number | null>();
  const foregroundListeners = new Map<
    SessionId,
    (proc: ForegroundProcess | null) => void
  >();
  const foregroundBuffers = new Map<SessionId, ForegroundProcess | null>();
  const retired = new Set<SessionId>();

  const deliverOutput = (id: SessionId, bytes: Uint8Array) => {
    if (retired.has(id)) return;
    const listener = outputListeners.get(id);
    if (listener) {
      listener(bytes);
      return;
    }
    const pending = outputBuffers.get(id);
    if (pending) pending.push(bytes);
    else outputBuffers.set(id, [bytes]);
  };

  void listen("session://exit", (event) => {
    const exit = parseSessionExit(event.payload);
    if (!exit || retired.has(exit.sessionId)) return;
    const listener = exitListeners.get(exit.sessionId);
    if (listener) listener(exit.code);
    else exitBuffers.set(exit.sessionId, exit.code);
  }).catch(() => {});

  void listen("session://foreground", (event) => {
    const snapshot = parseSessionForeground(event.payload);
    if (!snapshot || retired.has(snapshot.sessionId)) return;
    const listener = foregroundListeners.get(snapshot.sessionId);
    if (listener) listener(snapshot.foreground);
    else foregroundBuffers.set(snapshot.sessionId, snapshot.foreground);
  }).catch(() => {});

  return {
    async spawn(req) {
      const early: Uint8Array[] = [];
      let id: SessionId | null = null;
      const output = new Channel<ArrayBuffer>();
      output.onmessage = (message) => {
        const bytes = parseOutputChunk(message);
        if (!bytes) return;
        if (id) deliverOutput(id, bytes);
        else early.push(bytes);
      };

      const raw = await invoke<unknown>("session_spawn", {
        cwd: req.cwd,
        cols: req.cols,
        rows: req.rows,
        onOutput: output,
      });
      id = parseSessionId(raw);
      for (const chunk of early) deliverOutput(id, chunk);
      return id;
    },

    async write(id, data) {
      if (data.byteLength === 0) return;
      await invoke("session_write", {
        sessionId: id,
        data: Array.from(data),
      });
    },

    async resize(id, size) {
      await invoke("session_resize", {
        sessionId: id,
        cols: size.cols,
        rows: size.rows,
      });
    },

    async close(id) {
      retired.add(id);
      outputListeners.delete(id);
      outputBuffers.delete(id);
      exitListeners.delete(id);
      exitBuffers.delete(id);
      foregroundListeners.delete(id);
      foregroundBuffers.delete(id);
      await invoke("session_close", { sessionId: id });
    },

    onOutput(id, cb) {
      outputListeners.set(id, cb);
      const pending = outputBuffers.get(id);
      if (pending) {
        outputBuffers.delete(id);
        for (const chunk of pending) cb(chunk);
      }
      return () => {
        if (outputListeners.get(id) === cb) outputListeners.delete(id);
      };
    },

    onExit(id, cb) {
      if (exitBuffers.has(id)) {
        const code = exitBuffers.get(id) ?? null;
        exitBuffers.delete(id);
        cb(code);
      }
      exitListeners.set(id, cb);
      return () => {
        if (exitListeners.get(id) === cb) exitListeners.delete(id);
      };
    },

    onForeground(id, cb) {
      if (foregroundBuffers.has(id)) {
        const proc = foregroundBuffers.get(id) ?? null;
        foregroundBuffers.delete(id);
        cb(proc);
      }
      foregroundListeners.set(id, cb);
      return () => {
        if (foregroundListeners.get(id) === cb) foregroundListeners.delete(id);
      };
    },
  };
}

export const sessionClient: SessionClient = createSessionClient();
