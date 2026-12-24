import { processName, resolveAgent, resumeCommand } from "../agents/catalog";
import type { AgentResume, ForegroundProcess } from "./types";

function isSsh(proc: ForegroundProcess): boolean {
  if (processName(proc.comm) === "ssh") return true;
  return proc.argv0 !== null && processName(proc.argv0) === "ssh";
}

export function captureResume(proc: ForegroundProcess | null): AgentResume | null {
  if (!proc || isSsh(proc)) return null;
  const agent = resolveAgent(proc);
  if (!agent) return null;
  const command = resumeCommand(agent, proc.sessionId, proc);
  if (!command) return null;
  return { agent, sessionId: proc.sessionId, command, cwd: proc.cwd };
}

/** A restored resume survives until an AI CLI takes the foreground. A captured one ends when its CLI leaves. */
export function nextResume(
  current: AgentResume | null,
  prev: ForegroundProcess | null,
  next: ForegroundProcess | null,
): AgentResume | null {
  const live = captureResume(next);
  if (live) return live;
  return captureResume(prev) ? null : current;
}

/** Session-id lookup can miss on a poll. A process keeps its last id until a new one appears. */
export function keepSessionId(
  prev: ForegroundProcess | null,
  next: ForegroundProcess | null,
): ForegroundProcess | null {
  if (!next || next.sessionId || !prev?.sessionId || prev.pid !== next.pid) return next;
  return { ...next, sessionId: prev.sessionId };
}
