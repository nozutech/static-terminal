import assert from "node:assert/strict";
import { test } from "node:test";
import { resumeCommand } from "../agents/catalog";
import { captureResume, keepSessionId, nextResume } from "./resume";
import type { AgentId, AgentResume, ForegroundProcess } from "./types";

const ID = "8af4e6d0-b8b4-4a43-acfa-7c0c790df339";

function proc(argv: string[], extra: Partial<ForegroundProcess> = {}): ForegroundProcess {
  return {
    pid: 4242,
    comm: argv[0] ?? "",
    argv0: argv[0] ?? null,
    argv,
    cwd: "/Users/me/app",
    sessionId: null,
    ...extra,
  };
}

const agent = (value: string) => value as AgentId;

test("resume commands follow the catalog table", () => {
  const rows: [string, string[], string, string][] = [
    ["claude", ["claude"], `claude --resume ${ID}`, "claude --continue"],
    ["codex", ["codex"], `codex resume ${ID}`, "codex resume --last"],
    ["opencode", ["opencode"], `opencode --session ${ID}`, "opencode --continue"],
    ["gemini", ["gemini"], `gemini --resume ${ID}`, "gemini --resume"],
    ["cursor", ["cursor-agent"], `cursor-agent --resume=${ID}`, "cursor-agent resume"],
    ["cursor", ["agent"], `agent --resume=${ID}`, "agent resume"],
    ["copilot", ["copilot"], `copilot --resume=${ID}`, "copilot --continue"],
    ["aider", ["aider"], "aider --restore-chat-history", "aider --restore-chat-history"],
    [
      "goose",
      ["goose"],
      `goose session --resume --session-id ${ID}`,
      "goose session --resume",
    ],
    ["qwen", ["qwen"], `qwen --resume ${ID}`, "qwen --continue"],
    ["grok", ["grok"], `grok --resume ${ID}`, "grok --continue"],
  ];
  for (const [id, argv, withId, latest] of rows) {
    assert.equal(resumeCommand(agent(id), ID, proc(argv)), withId, `${id} with id`);
    assert.equal(resumeCommand(agent(id), null, proc(argv)), latest, `${id} without id`);
  }
});

test("cursor defaults to the agent launcher", () => {
  const node = proc(["node", "/Users/me/.local/share/cursor/index.js"], { comm: "node" });
  assert.equal(resumeCommand(agent("cursor"), null, node), "agent resume");
});

test("session ids are quoted for the shell when needed", () => {
  assert.equal(
    resumeCommand(agent("claude"), "it's $HOME", proc(["claude"])),
    `claude --resume 'it'\\''s $HOME'`,
  );
  assert.equal(
    resumeCommand(agent("opencode"), "ses_4f2a9c1b", proc(["opencode"])),
    "opencode --session ses_4f2a9c1b",
  );
});

test("agents without a resume command are not captured", () => {
  for (const name of ["vibe", "ollama", "deepseek", "zai"]) {
    assert.equal(resumeCommand(agent(name), ID, proc([name])), null, name);
    assert.equal(captureResume(proc([name])), null, name);
  }
});

test("a live AI CLI is captured with its cwd and session id", () => {
  assert.deepEqual(captureResume(proc(["claude"], { sessionId: ID })), {
    agent: agent("claude"),
    sessionId: ID,
    command: `claude --resume ${ID}`,
    cwd: "/Users/me/app",
  });
  assert.equal(captureResume(proc(["zsh"])), null);
  assert.equal(captureResume(null), null);
});

test("ssh in the foreground never records a resume", () => {
  const remote = ["ssh", "legion", "claude", "--resume", ID];
  assert.notEqual(captureResume(proc(remote, { comm: "claude", argv0: "claude" })), null);
  assert.equal(captureResume(proc(remote, { sessionId: ID })), null);
  assert.equal(
    captureResume(proc(["/usr/bin/ssh", "legion", "codex"], { comm: "codex-wrapper" })),
    null,
  );
});

test("a restored resume survives the shell until an AI CLI takes over", () => {
  const restored: AgentResume = {
    agent: agent("codex"),
    sessionId: null,
    command: "codex resume --last",
    cwd: "/Users/me/app",
  };
  const shell = proc(["-zsh"], { comm: "zsh" });
  const ssh = proc(["ssh", "legion"]);
  const claude = proc(["claude"], { sessionId: ID });

  assert.equal(nextResume(restored, null, shell), restored);
  assert.equal(nextResume(restored, shell, ssh), restored);
  assert.equal(nextResume(restored, shell, null), restored);

  const live = nextResume(restored, shell, claude);
  assert.equal(live?.command, `claude --resume ${ID}`);
  assert.equal(nextResume(live, claude, shell), null);
});

test("a process keeps its last session id when a lookup misses", () => {
  const seen = proc(["claude"], { sessionId: ID });
  const missed = proc(["claude"]);
  assert.equal(keepSessionId(seen, missed)?.sessionId, ID);
  assert.equal(keepSessionId(seen, { ...missed, pid: 99 })?.sessionId, null);
  assert.equal(keepSessionId(seen, proc(["claude"], { sessionId: "new-id" }))?.sessionId, "new-id");
  assert.equal(keepSessionId(seen, null), null);
});
