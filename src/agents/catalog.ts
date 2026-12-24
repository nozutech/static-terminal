import type { AgentId, ForegroundProcess } from "../session/types";

/** `{id}` becomes the shell-quoted session id. `{bin}` becomes the launcher seen in argv. */
export type ResumeTemplate = {
  withId: string | null;
  latest: string;
};

export type AgentSpec = {
  id: AgentId;
  label: string;
  names: readonly string[];
  resume: ResumeTemplate | null;
};

function agentId(value: string): AgentId {
  return value as AgentId;
}

const INTERPRETERS = new Set([
  "node",
  "nodejs",
  "bun",
  "deno",
  "python",
  "python3",
  "ruby",
]);

const SCRIPT_EXT = /\.(?:js|mjs|cjs|ts|mts|cts|py|rb)$/i;

export const AGENTS: readonly AgentSpec[] = [
  {
    id: agentId("claude"),
    label: "Claude",
    names: ["claude", "claude-code"],
    resume: { withId: "claude --resume {id}", latest: "claude --continue" },
  },
  {
    id: agentId("codex"),
    label: "Codex",
    names: ["codex"],
    resume: { withId: "codex resume {id}", latest: "codex resume --last" },
  },
  {
    id: agentId("opencode"),
    label: "OpenCode",
    names: ["opencode"],
    resume: { withId: "opencode --session {id}", latest: "opencode --continue" },
  },
  {
    id: agentId("gemini"),
    label: "Gemini",
    names: ["gemini", "gemini-cli"],
    resume: { withId: "gemini --resume {id}", latest: "gemini --resume" },
  },
  {
    id: agentId("cursor"),
    label: "Cursor",
    names: ["cursor-agent", "agent"],
    resume: { withId: "{bin} --resume={id}", latest: "{bin} resume" },
  },
  {
    id: agentId("copilot"),
    label: "Copilot",
    names: ["copilot", "github-copilot", "copilot-cli"],
    resume: { withId: "copilot --resume={id}", latest: "copilot --continue" },
  },
  {
    id: agentId("aider"),
    label: "Aider",
    names: ["aider"],
    resume: { withId: null, latest: "aider --restore-chat-history" },
  },
  {
    id: agentId("goose"),
    label: "Goose",
    names: ["goose"],
    resume: {
      withId: "goose session --resume --session-id {id}",
      latest: "goose session --resume",
    },
  },
  {
    id: agentId("qwen"),
    label: "Qwen",
    names: ["qwen", "qwen-code"],
    resume: { withId: "qwen --resume {id}", latest: "qwen --continue" },
  },
  {
    id: agentId("vibe"),
    label: "Vibe",
    names: ["vibe", "mistral-vibe"],
    resume: null,
  },
  {
    id: agentId("ollama"),
    label: "Ollama",
    names: ["ollama"],
    resume: null,
  },
  {
    id: agentId("deepseek"),
    label: "DeepSeek",
    names: ["deepseek"],
    resume: null,
  },
  {
    id: agentId("zai"),
    label: "Z.ai",
    names: ["zai", "zhipu", "glm", "glm-cli"],
    resume: null,
  },
  {
    id: agentId("grok"),
    label: "Grok",
    names: ["grok", "grok-cli"],
    resume: { withId: "grok --resume {id}", latest: "grok --continue" },
  },
];

export function processName(value: string): string {
  const trimmed = value.trim();
  const base = trimmed.split(/[/\\]/).pop() ?? trimmed;
  const unhidden = base.replace(/^[-.]+/, "");
  return unhidden.replace(SCRIPT_EXT, "").toLowerCase();
}

function argvOf(proc: ForegroundProcess): string[] {
  if (proc.argv.length > 0) return [...proc.argv];
  return proc.argv0 ? [proc.argv0] : [];
}

function tokensOf(proc: ForegroundProcess): string[] {
  const argv = argvOf(proc);
  const tokens = [processName(proc.comm)];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    tokens.push(processName(arg));
    if (arg === "-m" && argv[i + 1]) {
      tokens.push(processName(argv[i + 1].split(".")[0] ?? argv[i + 1]));
    }
  }
  return tokens.filter(Boolean);
}

function hasName(tokens: readonly string[], names: readonly string[]): boolean {
  return names.some((name) => tokens.includes(name));
}

function looksLikeCursor(proc: ForegroundProcess, tokens: readonly string[]): boolean {
  if (tokens.includes("cursor-agent")) return true;
  const blob = [proc.comm, ...argvOf(proc)].join(" ").toLowerCase();
  return blob.includes("cursor-agent") || blob.includes("/cursor-agent/");
}

function looksLikeGrok(tokens: readonly string[]): boolean {
  return tokens.includes("grok") || tokens.includes("grok-cli");
}

export function resolveAgent(proc: ForegroundProcess | null): AgentId | null {
  if (!proc) return null;
  const tokens = tokensOf(proc);
  const command = processName(proc.comm);
  const argv0 = proc.argv0 ? processName(proc.argv0) : command;

  if (hasName(tokens, ["gh"]) && hasName(tokens, ["copilot"])) {
    return agentId("copilot");
  }

  if (looksLikeCursor(proc, tokens) && !looksLikeGrok(tokens)) {
    return agentId("cursor");
  }

  for (const spec of AGENTS) {
    if (spec.id === agentId("cursor")) {
      if (tokens.includes("agent") && !looksLikeGrok(tokens)) {
        const launcher = INTERPRETERS.has(command) ? argv0 : command;
        if (launcher === "agent" || tokens.includes("cursor-agent")) {
          return spec.id;
        }
      }
      continue;
    }
    if (hasName(tokens, spec.names)) return spec.id;
  }
  return null;
}

export function agentLabel(id: AgentId | null): string | null {
  if (!id) return null;
  return AGENTS.find((spec) => spec.id === id)?.label ?? null;
}

function shellQuote(value: string): string {
  if (/^[A-Za-z0-9_.:@%+=,/-]+$/.test(value)) return value;
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function resumeCommand(
  agent: AgentId,
  sessionId: string | null,
  proc: ForegroundProcess,
): string | null {
  const template = AGENTS.find((spec) => spec.id === agent)?.resume;
  if (!template) return null;
  const bin = tokensOf(proc).includes("cursor-agent") ? "cursor-agent" : "agent";
  const command =
    sessionId && template.withId
      ? template.withId.replace("{id}", () => shellQuote(sessionId))
      : template.latest;
  return command.replace("{bin}", bin);
}
