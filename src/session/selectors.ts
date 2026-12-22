import { resolveAgent } from "../agents/catalog";
import type { AgentId, Tab } from "./types";

export function tabAgent(tab: Tab): AgentId | null {
  if (tab.runtime.kind !== "running") return null;
  return resolveAgent(tab.runtime.foreground);
}
