import type { AgentId, ForegroundProcess } from "../session/types";

export type AgentSpec = {
  id: AgentId;
  label: string;
  names: readonly string[];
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
  },
  {
    id: agentId("codex"),
    label: "Codex",
    names: ["codex"],
  },
  {
    id: agentId("opencode"),
    label: "OpenCode",
    names: ["opencode"],
  },
  {
    id: agentId("gemini"),
    label: "Gemini",
    names: ["gemini", "gemini-cli"],
  },
  {
    id: agentId("cursor"),
    label: "Cursor",
    names: ["cursor-agent", "agent"],
  },
  {
    id: agentId("copilot"),
    label: "Copilot",
    names: ["copilot", "github-copilot", "copilot-cli"],
  },
  {
    id: agentId("aider"),
    label: "Aider",
    names: ["aider"],
  },
  {
    id: agentId("goose"),
    label: "Goose",
    names: ["goose"],
  },
  {
    id: agentId("qwen"),
    label: "Qwen",
    names: ["qwen", "qwen-code"],
  },
  {
    id: agentId("vibe"),
    label: "Vibe",
    names: ["vibe", "mistral-vibe"],
  },
  {
    id: agentId("ollama"),
    label: "Ollama",
    names: ["ollama"],
  },
  {
    id: agentId("deepseek"),
    label: "DeepSeek",
    names: ["deepseek"],
  },
  {
    id: agentId("zai"),
    label: "Z.ai",
    names: ["zai", "zhipu", "glm", "glm-cli"],
  },
  {
    id: agentId("grok"),
    label: "Grok",
    names: ["grok", "grok-cli"],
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
