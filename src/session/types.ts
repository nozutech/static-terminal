import type { ForegroundProcess, SessionId } from "../ipc/protocol";

export type { ForegroundProcess };

export type TabId = string & { readonly __brand: "TabId" };
export type AgentId = string & { readonly __brand: "AgentId" };

export type SessionRuntime =
  | { kind: "starting" }
  | {
      kind: "running";
      sessionId: SessionId;
      foreground: ForegroundProcess | null;
      autoTitle: string;
    }
  | { kind: "exited"; code: number | null };

export type Tab = {
  id: TabId;
  label: string;
  runtime: SessionRuntime;
};

export type TabSnapshot = {
  tabs: readonly Tab[];
  activeTabId: TabId | null;
};
