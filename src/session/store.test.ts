import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import type { ForegroundProcess, SessionId } from "../ipc/protocol";
import type { Tab } from "./types";

const KEY = "static.chrome.v1";
const CLAUDE_ID = "8af4e6d0-b8b4-4a43-acfa-7c0c790df339";
const CODEX_ID = "01a29e55-7f95-7a63-b676-ce617d84b2f5";

const storage = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
  },
});

type Pty = {
  id: SessionId;
  cwd: string | undefined;
  foreground: (proc: ForegroundProcess | null) => void;
};
const ptys: Pty[] = [];
const writes: string[] = [];
const decoder = new TextDecoder();

Object.assign(globalThis, {
  __fakeSessionClient: {
    async spawn(req: { cwd?: string }) {
      const id = `s${ptys.length + 1}` as SessionId;
      ptys.push({ id, cwd: req.cwd, foreground: () => {} });
      return id;
    },
    async write(id: SessionId, data: Uint8Array) {
      writes.push(`${id}:${decoder.decode(data)}`);
    },
    async resize() {},
    async close() {},
    onOutput: () => () => {},
    onExit: () => () => {},
    onForeground(id: SessionId, cb: (proc: ForegroundProcess | null) => void) {
      const pty = ptys.find((item) => item.id === id);
      if (pty) pty.foreground = cb;
      return () => {};
    },
  },
});

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier !== "../ipc/client") return nextResolve(specifier, context);
    return {
      url: "data:text/javascript,export const sessionClient = globalThis.__fakeSessionClient;",
      shortCircuit: true,
    };
  },
});

const { tabStore } = await import("./store");
const { resumeBanner } = await import("./selectors");

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const chrome = { title: null, pinned: false, color: null, labels: [] };

function tab(id: string): Tab {
  const found = tabStore.getSnapshot().tabs.find((item) => item.id === id);
  assert.ok(found, id);
  return found;
}

function saved(id: string) {
  const state = JSON.parse(storage.get(KEY) ?? "{}");
  return state.tabs.find((item: { id: string }) => item.id === id);
}

let nextPid = 100;
function proc(argv: string[], cwd: string, sessionId: string | null = null): ForegroundProcess {
  nextPid += 1;
  return { pid: nextPid, comm: argv[0], argv0: argv[0], argv, cwd, sessionId };
}

const claudeResume = {
  agent: "claude",
  sessionId: CLAUDE_ID,
  command: `claude --resume ${CLAUDE_ID}`,
  cwd: "/Users/me/app",
};
const codexResume = {
  agent: "codex",
  sessionId: null,
  command: "codex resume --last",
  cwd: "/Users/me/api",
};

test("restored tabs reopen in their cwd and offer the saved resume", async () => {
  storage.set(
    KEY,
    JSON.stringify({
      version: 1,
      nextNumber: 4,
      tabs: [
        { id: "tab_1", chrome, cwd: "/Users/me/app", resume: claudeResume },
        { id: "tab_2", chrome },
        { id: "tab_3", chrome, cwd: "/Users/me/api", resume: codexResume },
      ],
    }),
  );
  tabStore.hydrate();
  await settle();

  assert.deepEqual(
    ptys.map((pty) => pty.cwd),
    ["/Users/me/app", undefined, "/Users/me/api"],
  );
  assert.deepEqual(resumeBanner(tab("tab_1")), claudeResume);
  assert.equal(resumeBanner(tab("tab_2")), null);
  assert.deepEqual(resumeBanner(tab("tab_3")), codexResume);
  assert.equal(writes.length, 0);

  ptys[0].foreground(proc(["-zsh"], "/Users/me/app"));
  assert.deepEqual(resumeBanner(tab("tab_1")), claudeResume);

  tabStore.resumeAgent(tab("tab_1").id);
  await settle();
  assert.deepEqual(writes, [`s1:claude --resume ${CLAUDE_ID}\n`]);
  assert.equal(resumeBanner(tab("tab_1")), null);
  assert.equal(saved("tab_1").resume, null);

  tabStore.dismissResume(tab("tab_3").id);
  await settle();
  assert.equal(resumeBanner(tab("tab_3")), null);
  assert.equal(saved("tab_3").resume, null);
  assert.equal(saved("tab_3").cwd, "/Users/me/api");
  assert.equal(writes.length, 1);
});

test("a live AI CLI is saved while it runs and cleared when it exits", () => {
  const pty = ptys[1];
  pty.foreground(proc(["-zsh"], "/Users/me/api"));
  assert.equal(saved("tab_2").cwd, "/Users/me/api");
  assert.equal(saved("tab_2").resume, null);

  pty.foreground(proc(["codex"], "/Users/me/api", CODEX_ID));
  assert.equal(resumeBanner(tab("tab_2")), null);
  assert.deepEqual(saved("tab_2").resume, {
    agent: "codex",
    sessionId: CODEX_ID,
    command: `codex resume ${CODEX_ID}`,
    cwd: "/Users/me/api",
  });

  pty.foreground(proc(["-zsh"], "/Users/me/api"));
  assert.equal(saved("tab_2").resume, null);

  pty.foreground(proc(["ssh", "legion", "claude"], "/Users/me/api"));
  assert.equal(saved("tab_2").resume, null);

  pty.foreground(proc(["ollama", "run", "llama3"], "/Users/me/api"));
  assert.equal(saved("tab_2").resume, null);
  assert.equal(resumeBanner(tab("tab_2")), null);
});
