import type { ForegroundProcess, SessionId } from "../ipc/protocol";

export type { ForegroundProcess };

export type TabId = string & { readonly __brand: "TabId" };
export type AgentId = string & { readonly __brand: "AgentId" };

export type TabColor = "slate" | "red" | "amber" | "green" | "blue" | "violet";

export type Label = { id: string; text: string };

export const TAB_COLORS: readonly TabColor[] = [
  "slate",
  "red",
  "amber",
  "green",
  "blue",
  "violet",
];

export type TabChrome = {
  title: string | null;
  pinned: boolean;
  color: TabColor | null;
  labels: readonly Label[];
};

export type AgentResume = {
  agent: AgentId;
  sessionId: string | null;
  command: string;
  cwd: string | null;
};

export type SessionRuntime =
  | { kind: "starting" }
  | {
      kind: "running";
      sessionId: SessionId;
      foreground: ForegroundProcess | null;
      autoTitle: string;
      oscTitle: string | null;
    }
  | { kind: "exited"; code: number | null };

export type Tab = {
  id: TabId;
  chrome: TabChrome;
  cwd: string | null;
  resume: AgentResume | null;
  runtime: SessionRuntime;
};

export type UiState = {
  activeTabId: TabId | null;
  editingTabId: TabId | null;
  sidebarCollapsed: boolean;
};

export type TabView = {
  id: TabId;
  displayTitle: string;
  agent: AgentId | null;
  pinned: boolean;
  color: TabColor | null;
  labels: readonly Label[];
  active: boolean;
  editing: boolean;
  exited: boolean;
  userTitle: string | null;
};

export type TabSnapshot = {
  tabs: readonly Tab[];
  ui: UiState;
};

export const EMPTY_CHROME: TabChrome = {
  title: null,
  pinned: false,
  color: null,
  labels: [],
};

export function isTabColor(value: unknown): value is TabColor {
  return (
    typeof value === "string" &&
    (TAB_COLORS as readonly string[]).includes(value)
  );
}
