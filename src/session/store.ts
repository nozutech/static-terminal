import { sessionClient, type TermSize } from "../ipc/client";
import type { ForegroundProcess, SessionId } from "../ipc/protocol";
import { loadChrome, saveChrome } from "./persist";
import { keepSessionId, nextResume } from "./resume";
import {
  EMPTY_CHROME,
  type AgentResume,
  type Label,
  type Tab,
  type TabChrome,
  type TabColor,
  type TabId,
  type TabSnapshot,
  type UiState,
} from "./types";

const INITIAL_SIZE: TermSize = { cols: 80, rows: 24 };
const encoder = new TextEncoder();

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
  pendingForeground: { value: ForegroundProcess | null } | null;
  outputListener: OutputListener | null;
  outputBuffer: Uint8Array[];
  exitListener: ExitListener | null;
  errorListener: ErrorListener | null;
  spawnError: string | null;
  stopOutput: (() => void) | null;
  stopExit: (() => void) | null;
  stopForeground: (() => void) | null;
};

let nextNumber = 1;
let hydrated = false;
let ui: UiState = {
  activeTabId: null,
  editingTabId: null,
  sidebarCollapsed: false,
};
let snapshot: TabSnapshot = { tabs: [], ui };
const entries: Entry[] = [];
const listeners = new Set<() => void>();

function cloneChrome(chrome: TabChrome): TabChrome {
  return {
    title: chrome.title,
    pinned: chrome.pinned,
    color: chrome.color,
    labels: chrome.labels.map((label) => ({ id: label.id, text: label.text })),
  };
}

function persist() {
  saveChrome({
    nextNumber,
    tabs: entries.map((entry) => ({
      id: entry.tab.id,
      chrome: entry.tab.chrome,
      cwd: entry.tab.cwd,
      resume: entry.tab.resume,
    })),
  });
}

function publish() {
  snapshot = {
    tabs: entries.map((entry) => entry.tab),
    ui,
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

function sameForeground(
  left: ForegroundProcess | null,
  right: ForegroundProcess | null,
): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  return (
    left.pid === right.pid &&
    left.comm === right.comm &&
    left.argv0 === right.argv0 &&
    left.cwd === right.cwd &&
    left.sessionId === right.sessionId &&
    left.argv.length === right.argv.length &&
    left.argv.every((arg, index) => arg === right.argv[index])
  );
}

function autoTitleFor(proc: ForegroundProcess | null): string {
  if (!proc) return "";
  return proc.comm;
}

function normalizeTitle(title: string | null): string | null {
  if (title === null) return null;
  const trimmed = title.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeLabels(labels: readonly Label[]): Label[] {
  const next: Label[] = [];
  const seen = new Set<string>();
  for (const label of labels) {
    const text = label.text.trim();
    if (!text || !label.id || seen.has(label.id)) continue;
    seen.add(label.id);
    next.push({ id: label.id, text });
  }
  return next;
}

function sameLabels(left: readonly Label[], right: readonly Label[]): boolean {
  if (left.length !== right.length) return false;
  return left.every(
    (label, index) =>
      label.id === right[index]?.id && label.text === right[index]?.text,
  );
}

function pushOutput(entry: Entry, data: Uint8Array) {
  if (entry.discarded) return;
  if (entry.outputListener) entry.outputListener(data);
  else entry.outputBuffer.push(data);
}

function applyForeground(entry: Entry, proc: ForegroundProcess | null) {
  if (entry.discarded) return;
  if (entry.tab.runtime.kind === "starting") {
    entry.pendingForeground = { value: proc };
    return;
  }
  if (entry.tab.runtime.kind !== "running") return;
  const prev = entry.tab.runtime.foreground;
  const next = keepSessionId(prev, proc);
  if (sameForeground(prev, next)) return;
  const cwd = next?.cwd ?? entry.tab.cwd;
  const resume = nextResume(entry.tab.resume, prev, next);
  const changed = cwd !== entry.tab.cwd || resume !== entry.tab.resume;
  entry.tab = {
    ...entry.tab,
    cwd,
    resume,
    runtime: {
      ...entry.tab.runtime,
      foreground: next,
      autoTitle: autoTitleFor(next),
    },
  };
  if (changed) persist();
  publish();
}

function clearResume(entry: Entry) {
  if (entry.tab.resume === null) return;
  entry.tab = { ...entry.tab, resume: null };
  persist();
  publish();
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
      cwd: entry.tab.cwd ?? undefined,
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
  entry.stopForeground = sessionClient.onForeground(sessionId, (proc) => {
    applyForeground(entry, proc);
  });
  if (entry.discarded || entry.tab.runtime.kind === "exited") return;

  const pending = entry.pendingForeground;
  entry.pendingForeground = null;
  entry.tab = {
    ...entry.tab,
    runtime: {
      kind: "running",
      sessionId,
      foreground: null,
      autoTitle: autoTitleFor(null),
      oscTitle: null,
    },
  };
  applyForeground(entry, pending?.value ?? null);
  publish();
  await flush(entry, sessionId);
}

function makeEntry(
  id: TabId,
  chrome: TabChrome,
  cwd: string | null,
  resume: AgentResume | null,
): Entry {
  return {
    tab: {
      id,
      chrome: cloneChrome(chrome),
      cwd,
      resume,
      runtime: { kind: "starting" },
    },
    sessionId: null,
    ready: false,
    discarded: false,
    task: Promise.resolve(),
    pendingWrites: [],
    pendingSize: null,
    pendingForeground: null,
    outputListener: null,
    outputBuffer: [],
    exitListener: null,
    errorListener: null,
    spawnError: null,
    stopOutput: null,
    stopExit: null,
    stopForeground: null,
  };
}

function updateChrome(id: TabId, patch: Partial<TabChrome>): boolean {
  const entry = find(id);
  if (!entry || entry.discarded) return false;
  const next: TabChrome = {
    title:
      patch.title !== undefined
        ? normalizeTitle(patch.title)
        : entry.tab.chrome.title,
    pinned: patch.pinned ?? entry.tab.chrome.pinned,
    color: patch.color !== undefined ? patch.color : entry.tab.chrome.color,
    labels:
      patch.labels !== undefined
        ? normalizeLabels(patch.labels)
        : entry.tab.chrome.labels,
  };
  if (
    next.title === entry.tab.chrome.title &&
    next.pinned === entry.tab.chrome.pinned &&
    next.color === entry.tab.chrome.color &&
    sameLabels(next.labels, entry.tab.chrome.labels)
  ) {
    return false;
  }
  entry.tab = { ...entry.tab, chrome: next };
  persist();
  publish();
  return true;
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

  hydrate() {
    if (hydrated) return;
    hydrated = true;
    const saved = loadChrome();
    nextNumber = saved.nextNumber;
    if (saved.tabs.length === 0) {
      void tabStore.createTab();
      return;
    }
    for (const item of saved.tabs) {
      const entry = makeEntry(item.id, item.chrome, item.cwd, item.resume);
      entries.push(entry);
      entry.task = boot(entry);
    }
    ui = {
      ...ui,
      activeTabId: entries[0]?.tab.id ?? null,
      editingTabId: null,
    };
    persist();
    publish();
  },

  createTab(): Promise<TabId> {
    const number = nextNumber;
    nextNumber += 1;
    const id = `tab_${number}` as TabId;
    const entry = makeEntry(id, EMPTY_CHROME, null, null);
    entries.push(entry);
    entry.task = boot(entry);
    ui = { ...ui, activeTabId: id, editingTabId: null };
    persist();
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
    ui = {
      ...ui,
      activeTabId: ui.activeTabId === id ? (neighbor?.tab.id ?? null) : ui.activeTabId,
      editingTabId: ui.editingTabId === id ? null : ui.editingTabId,
    };
    persist();
    publish();
    await entry.task;
    entry.stopOutput?.();
    entry.stopExit?.();
    entry.stopForeground?.();
    entry.outputListener = null;
    entry.exitListener = null;
    entry.errorListener = null;
    if (entry.sessionId) await sessionClient.close(entry.sessionId);
  },

  activate(id: TabId) {
    if (!find(id)) return;
    if (ui.activeTabId === id && ui.editingTabId === null) return;
    ui = {
      ...ui,
      activeTabId: id,
      editingTabId: ui.editingTabId === id ? ui.editingTabId : null,
    };
    publish();
  },

  beginEdit(id: TabId) {
    if (!find(id)) return;
    ui = { ...ui, activeTabId: id, editingTabId: id };
    publish();
  },

  cancelEdit() {
    if (ui.editingTabId === null) return;
    ui = { ...ui, editingTabId: null };
    publish();
  },

  setSidebarCollapsed(collapsed: boolean) {
    if (ui.sidebarCollapsed === collapsed) return;
    ui = { ...ui, sidebarCollapsed: collapsed };
    publish();
  },

  setTitle(id: TabId, title: string | null) {
    updateChrome(id, { title });
    if (ui.editingTabId === id) {
      ui = { ...ui, editingTabId: null };
      publish();
    }
  },

  setPinned(id: TabId, pinned: boolean) {
    updateChrome(id, { pinned });
  },

  setColor(id: TabId, color: TabColor | null) {
    updateChrome(id, { color });
  },

  setLabels(id: TabId, labels: readonly Label[]) {
    updateChrome(id, { labels });
  },

  setOscTitle(id: TabId, title: string) {
    const entry = find(id);
    if (!entry || entry.discarded) return;
    if (entry.tab.runtime.kind !== "running") return;
    const oscTitle = title.trim() ? title.trim() : null;
    if (entry.tab.runtime.oscTitle === oscTitle) return;
    entry.tab = {
      ...entry.tab,
      runtime: { ...entry.tab.runtime, oscTitle },
    };
    publish();
  },

  resumeAgent(id: TabId) {
    const entry = find(id);
    const resume = entry?.tab.resume;
    if (!entry || entry.discarded || !resume) return;
    clearResume(entry);
    tabStore.write(id, encoder.encode(`${resume.command}\n`));
  },

  dismissResume(id: TabId) {
    const entry = find(id);
    if (!entry || entry.discarded) return;
    clearResume(entry);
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
