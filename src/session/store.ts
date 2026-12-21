import { sessionClient, type TermSize } from "../ipc/client";
import type { SessionId } from "../ipc/protocol";
import type { Tab, TabId, TabSnapshot } from "./types";

const INITIAL_SIZE: TermSize = { cols: 80, rows: 24 };

type OutputListener = (data: Uint8Array) => void;
type ExitListener = (code: number | null) => void;
type ErrorListener = (message: string) => void;

type Entry = {
  tab: Tab;
  sessionId: SessionId | null;
  ready: boolean;
  discarded: boolean;
  task: Promise<void>;
  pendingWrites: Uint8Array[];
  pendingSize: TermSize | null;
  outputListener: OutputListener | null;
  outputBuffer: Uint8Array[];
  exitListener: ExitListener | null;
  errorListener: ErrorListener | null;
  spawnError: string | null;
  stopOutput: (() => void) | null;
  stopExit: (() => void) | null;
};

let nextNumber = 1;
let activeTabId: TabId | null = null;
let snapshot: TabSnapshot = { tabs: [], activeTabId: null };
const entries: Entry[] = [];
const listeners = new Set<() => void>();

function publish() {
  snapshot = {
    tabs: entries.map((entry) => entry.tab),
    activeTabId,
  };
  for (const listener of [...listeners]) listener();
}

function find(id: TabId): Entry | undefined {
  return entries.find((entry) => entry.tab.id === id);
}

function errorText(error: unknown): string {
  if (typeof error === "string" && error.length > 0) return error;
  if (error instanceof Error && error.message) return error.message;
  return "error desconocido";
}

function pushOutput(entry: Entry, data: Uint8Array) {
  if (entry.discarded) return;
  if (entry.outputListener) entry.outputListener(data);
  else entry.outputBuffer.push(data);
}

function markExited(entry: Entry, code: number | null) {
  if (entry.discarded) return;
  if (entry.tab.runtime.kind === "exited") return;
  entry.ready = false;
  entry.tab = { ...entry.tab, runtime: { kind: "exited", code } };
  publish();
  entry.exitListener?.(code);
}

function fail(entry: Entry, message: string) {
  if (entry.discarded) return;
  entry.ready = false;
  entry.spawnError = message;
  entry.tab = { ...entry.tab, runtime: { kind: "exited", code: null } };
  publish();
  entry.errorListener?.(message);
}

async function flush(entry: Entry, sessionId: SessionId) {
  for (;;) {
    if (entry.discarded || entry.tab.runtime.kind !== "running") return;
    const chunk = entry.pendingWrites.shift();
    const size = entry.pendingSize;
    if (!chunk && !size) {
      entry.ready = true;
      return;
    }
    if (size) entry.pendingSize = null;
    if (chunk) await sessionClient.write(sessionId, chunk).catch(() => {});
    if (
      size &&
      !entry.discarded &&
      entry.tab.runtime.kind === "running" &&
      (size.cols !== INITIAL_SIZE.cols || size.rows !== INITIAL_SIZE.rows)
    ) {
      await sessionClient.resize(sessionId, size).catch(() => {});
    }
  }
}

async function boot(entry: Entry) {
  let sessionId: SessionId;
  try {
    sessionId = await sessionClient.spawn({
      cols: INITIAL_SIZE.cols,
      rows: INITIAL_SIZE.rows,
    });
  } catch (error) {
    fail(entry, errorText(error));
    return;
  }

  entry.sessionId = sessionId;
  if (entry.discarded) return;

  entry.stopOutput = sessionClient.onOutput(sessionId, (data) => {
    pushOutput(entry, data);
  });
  entry.stopExit = sessionClient.onExit(sessionId, (code) => {
    markExited(entry, code);
  });
  if (entry.discarded || entry.tab.runtime.kind === "exited") return;

  entry.tab = {
    ...entry.tab,
    runtime: {
      kind: "running",
      sessionId,
      foreground: null,
      autoTitle: "",
    },
  };
  publish();
  await flush(entry, sessionId);
}

export const tabStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  getSnapshot(): TabSnapshot {
    return snapshot;
  },

  createTab(): Promise<TabId> {
    const number = nextNumber;
    nextNumber += 1;
    const id = `tab_${number}` as TabId;
    const entry: Entry = {
      tab: {
        id,
        label: `Sesión ${number}`,
        runtime: { kind: "starting" },
      },
      sessionId: null,
      ready: false,
      discarded: false,
      task: Promise.resolve(),
      pendingWrites: [],
      pendingSize: null,
      outputListener: null,
      outputBuffer: [],
      exitListener: null,
      errorListener: null,
      spawnError: null,
      stopOutput: null,
      stopExit: null,
    };
    entries.push(entry);
    entry.task = boot(entry);
    activeTabId = id;
    publish();
    return entry.task.then(() => id);
  },

  async closeTab(id: TabId) {
    const index = entries.findIndex((entry) => entry.tab.id === id);
    if (index === -1) return;
    const entry = entries[index];
    if (!entry || entry.discarded) return;
    entry.discarded = true;
    const neighbor = entries[index + 1] ?? entries[index - 1];
    entries.splice(index, 1);
    if (activeTabId === id) activeTabId = neighbor?.tab.id ?? null;
    publish();
    await entry.task;
    entry.stopOutput?.();
    entry.stopExit?.();
    entry.outputListener = null;
    entry.exitListener = null;
    entry.errorListener = null;
    if (entry.sessionId) await sessionClient.close(entry.sessionId);
  },

  activate(id: TabId) {
    if (activeTabId === id) return;
    if (!find(id)) return;
    activeTabId = id;
    publish();
  },

  write(id: TabId, data: Uint8Array) {
    if (data.byteLength === 0) return;
    const entry = find(id);
    if (!entry || entry.discarded || entry.tab.runtime.kind === "exited") return;
    if (!entry.ready || entry.tab.runtime.kind !== "running") {
      entry.pendingWrites.push(data);
      return;
    }
    void sessionClient.write(entry.tab.runtime.sessionId, data).catch(() => {});
  },

  resize(id: TabId, size: TermSize) {
    if (size.cols < 1 || size.rows < 1) return;
    const entry = find(id);
    if (!entry || entry.discarded || entry.tab.runtime.kind === "exited") return;
    if (!entry.ready || entry.tab.runtime.kind !== "running") {
      entry.pendingSize = size;
      return;
    }
    void sessionClient.resize(entry.tab.runtime.sessionId, size).catch(() => {});
  },

  onOutput(id: TabId, cb: OutputListener) {
    const entry = find(id);
    if (!entry) return () => {};
    entry.outputListener = cb;
    const pending = entry.outputBuffer.splice(0);
    for (const chunk of pending) cb(chunk);
    return () => {
      if (entry.outputListener === cb) entry.outputListener = null;
    };
  },

  onExit(id: TabId, cb: ExitListener) {
    const entry = find(id);
    if (!entry) return () => {};
    entry.exitListener = cb;
    if (entry.tab.runtime.kind === "exited" && !entry.spawnError) {
      cb(entry.tab.runtime.code);
    }
    return () => {
      if (entry.exitListener === cb) entry.exitListener = null;
    };
  },

  onSpawnError(id: TabId, cb: ErrorListener) {
    const entry = find(id);
    if (!entry) return () => {};
    entry.errorListener = cb;
    if (entry.spawnError) cb(entry.spawnError);
    return () => {
      if (entry.errorListener === cb) entry.errorListener = null;
    };
  },
};
