import type { AgentId } from "../session/types";
import { agentLabel } from "./catalog";
import aiderLogo from "./logos/aider.svg?raw";
import claudeLogo from "./logos/claude.svg?raw";
import codexLogo from "./logos/codex.svg?raw";
import copilotLogo from "./logos/copilot.svg?raw";
import cursorLogo from "./logos/cursor.svg?raw";
import deepseekLogo from "./logos/deepseek.svg?raw";
import geminiLogo from "./logos/gemini.svg?raw";
import gooseLogo from "./logos/goose.svg?raw";
import grokLogo from "./logos/grok.svg?raw";
import ollamaLogo from "./logos/ollama.svg?raw";
import opencodeLogo from "./logos/opencode.svg?raw";
import qwenLogo from "./logos/qwen.svg?raw";
import terminalLogo from "./logos/terminal.svg?raw";
import vibeLogo from "./logos/vibe.svg?raw";
import zaiLogo from "./logos/zai.svg?raw";

const LOGOS: Record<string, string> = {
  terminal: terminalLogo,
  claude: claudeLogo,
  codex: codexLogo,
  opencode: opencodeLogo,
  gemini: geminiLogo,
  cursor: cursorLogo,
  copilot: copilotLogo,
  aider: aiderLogo,
  goose: gooseLogo,
  qwen: qwenLogo,
  vibe: vibeLogo,
  ollama: ollamaLogo,
  deepseek: deepseekLogo,
  zai: zaiLogo,
  grok: grokLogo,
};

export function AgentLogo({
  agent,
  className = "tab-logo-wrap",
}: {
  agent: AgentId | null;
  className?: string;
}) {
  const label = agentLabel(agent) ?? "Terminal";
  const markup = (agent && LOGOS[agent]) || LOGOS.terminal;
  return (
    <span
      className={className}
      data-agent={agent ? "true" : "false"}
      title={label}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: markup }}
    />
  );
}
