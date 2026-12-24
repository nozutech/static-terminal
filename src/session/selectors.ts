import { resolveAgent } from "../agents/catalog";
import type { AgentId, AgentResume, Tab, TabView, UiState } from "./types";

export function tabAgent(tab: Tab): AgentId | null {
  if (tab.runtime.kind !== "running") return null;
  return resolveAgent(tab.runtime.foreground);
}

export function resumeBanner(tab: Tab): AgentResume | null {
  if (tab.runtime.kind === "exited" || tabAgent(tab)) return null;
  return tab.resume;
}

export function automaticTitle(tab: Tab): string {
  if (tab.runtime.kind === "running") {
    const osc = tab.runtime.oscTitle?.trim();
    if (osc) return osc;
    const processName = tab.runtime.autoTitle.trim();
    if (processName) return processName;
  }
  return "Terminal";
}

export function displayTitle(tab: Tab): string {
  const custom = tab.chrome.title?.trim();
  if (custom) return custom;
  return automaticTitle(tab);
}

export function orderedTabs(tabs: readonly Tab[]): Tab[] {
  const pinned: Tab[] = [];
  const rest: Tab[] = [];
  for (const tab of tabs) {
    if (tab.chrome.pinned) pinned.push(tab);
    else rest.push(tab);
  }
  return [...pinned, ...rest];
}

export function tabView(tab: Tab, ui: UiState): TabView {
  return {
    id: tab.id,
    displayTitle: displayTitle(tab),
    agent: tabAgent(tab),
    pinned: tab.chrome.pinned,
    color: tab.chrome.color,
    labels: tab.chrome.labels,
    active: ui.activeTabId === tab.id,
    editing: ui.editingTabId === tab.id,
    exited: tab.runtime.kind === "exited",
    userTitle: tab.chrome.title,
  };
}

export function tabViews(tabs: readonly Tab[], ui: UiState): TabView[] {
  return orderedTabs(tabs).map((tab) => tabView(tab, ui));
}
