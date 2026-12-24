import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { loadChrome, saveChrome } from "./persist";
import type { AgentId, TabId } from "./types";

const KEY = "static.chrome.v1";
const store = new Map<string, string>();

Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  },
});

beforeEach(() => store.clear());

const chrome = { title: "api", pinned: true, color: "blue" as const, labels: [] };

test("chrome-only records from 0.1 still load", () => {
  store.set(
    KEY,
    JSON.stringify({
      version: 1,
      nextNumber: 3,
      tabs: [{ id: "tab_2", chrome: { title: "api", pinned: true, color: "blue", labels: [] } }],
    }),
  );
  assert.deepEqual(loadChrome(), {
    nextNumber: 3,
    tabs: [{ id: "tab_2", chrome, cwd: null, resume: null }],
  });
});

test("cwd and resume round-trip beside chrome", () => {
  const tab = {
    id: "tab_1" as TabId,
    chrome,
    cwd: "/Users/me/app",
    resume: {
      agent: "claude" as AgentId,
      sessionId: "8af4e6d0-b8b4-4a43-acfa-7c0c790df339",
      command: "claude --resume 8af4e6d0-b8b4-4a43-acfa-7c0c790df339",
      cwd: "/Users/me/app",
    },
  };
  saveChrome({ nextNumber: 2, tabs: [tab] });
  assert.deepEqual(loadChrome(), { nextNumber: 2, tabs: [tab] });
});

test("unknown or malformed cwd and resume load as null", () => {
  const resume = { agent: "claude", sessionId: null, command: "claude --continue", cwd: null };
  store.set(
    KEY,
    JSON.stringify({
      version: 1,
      nextNumber: 1,
      tabs: [
        { id: "tab_1", chrome, cwd: "relative/dir", resume: { ...resume, agent: "mystery" } },
        { id: "tab_2", chrome, cwd: 42, resume: { ...resume, command: "  " } },
        { id: "tab_3", chrome, cwd: "/tmp", resume: "claude --continue" },
        { id: "tab_4", chrome, cwd: "/tmp", resume },
      ],
    }),
  );
  const tabs = loadChrome().tabs;
  assert.deepEqual(
    tabs.map((tab) => [tab.cwd, tab.resume]),
    [
      [null, null],
      [null, null],
      ["/tmp", null],
      ["/tmp", resume],
    ],
  );
});
