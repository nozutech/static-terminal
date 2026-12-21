import type { SessionId } from "../ipc/protocol";

export type TabId = string & { readonly __brand: "TabId" };

export type ForegroundProcess = {
  pid: number;
  comm: string;
  argv0: string | null;
};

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
