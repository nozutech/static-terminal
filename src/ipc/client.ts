import { Channel, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  parseOutputChunk,
  parseSessionExit,
  parseSessionId,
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
};

let tail: Promise<void> = Promise.resolve();

// Spawn and close must run one at a time. A remount can ask for a new
// session before the previous spawn has returned an id to close.
export function enqueueSession<T>(task: () => Promise<T>): Promise<T> {
  const run = tail.then(task, task);
  tail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function createSessionClient(): SessionClient {
  const outputListeners = new Map<SessionId, (data: Uint8Array) => void>();
  const outputBuffers = new Map<SessionId, Uint8Array[]>();
  const exitListeners = new Map<SessionId, (code: number | null) => void>();
  const exitBuffers = new Map<SessionId, number | null>();

  const deliverOutput = (id: SessionId, bytes: Uint8Array) => {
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
    if (!exit) return;
    const listener = exitListeners.get(exit.sessionId);
    if (listener) listener(exit.code);
    else exitBuffers.set(exit.sessionId, exit.code);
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
      outputListeners.delete(id);
      outputBuffers.delete(id);
      exitListeners.delete(id);
      exitBuffers.delete(id);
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
  };
}

export const sessionClient: SessionClient = createSessionClient();
