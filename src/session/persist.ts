import {
  EMPTY_CHROME,
  isTabColor,
  type Label,
  type TabChrome,
  type TabColor,
  type TabId,
} from "./types";

const STORAGE_KEY = "static.chrome.v1";

export type PersistedTab = {
  id: TabId;
  chrome: TabChrome;
};

export type PersistedChrome = {
  nextNumber: number;
  tabs: readonly PersistedTab[];
};

const EMPTY_STATE: PersistedChrome = { nextNumber: 1, tabs: [] };

function parseLabel(value: unknown): Label | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== "string" || record.id.length === 0) return null;
  if (typeof record.text !== "string") return null;
  const text = record.text.trim();
  if (!text) return null;
  return { id: record.id, text };
}

function parseChrome(value: unknown): TabChrome {
  if (!value || typeof value !== "object") return { ...EMPTY_CHROME, labels: [] };
  const record = value as Record<string, unknown>;
  const title =
    typeof record.title === "string" && record.title.trim().length > 0
      ? record.title.trim()
      : null;
  const pinned = record.pinned === true;
  const color: TabColor | null = isTabColor(record.color) ? record.color : null;
  const labels: Label[] = [];
  if (Array.isArray(record.labels)) {
    const seen = new Set<string>();
    for (const item of record.labels) {
      const label = parseLabel(item);
      if (!label || seen.has(label.id)) continue;
      seen.add(label.id);
      labels.push(label);
    }
  }
  return { title, pinned, color, labels };
}

function parseTab(value: unknown): PersistedTab | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== "string" || record.id.length === 0) return null;
  return {
    id: record.id as TabId,
    chrome: parseChrome(record.chrome),
  };
}

function tabNumber(id: string): number | null {
  const match = /^tab_(\d+)$/.exec(id);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isInteger(value) && value > 0 ? value : null;
}

export function loadChrome(): PersistedChrome {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_STATE;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return EMPTY_STATE;
    const record = parsed as Record<string, unknown>;
    const tabs: PersistedTab[] = [];
    const seen = new Set<string>();
    if (Array.isArray(record.tabs)) {
      for (const item of record.tabs) {
        const tab = parseTab(item);
        if (!tab || seen.has(tab.id)) continue;
        seen.add(tab.id);
        tabs.push(tab);
      }
    }
    let nextNumber = 1;
    if (
      typeof record.nextNumber === "number" &&
      Number.isInteger(record.nextNumber) &&
      record.nextNumber > 0
    ) {
      nextNumber = record.nextNumber;
    }
    for (const tab of tabs) {
      const number = tabNumber(tab.id);
      if (number !== null && number >= nextNumber) nextNumber = number + 1;
    }
    return { nextNumber, tabs };
  } catch {
    return EMPTY_STATE;
  }
}

export function saveChrome(state: PersistedChrome): void {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        nextNumber: state.nextNumber,
        tabs: state.tabs.map((tab) => ({
          id: tab.id,
          chrome: {
            title: tab.chrome.title,
            pinned: tab.chrome.pinned,
            color: tab.chrome.color,
            labels: tab.chrome.labels.map((label) => ({
              id: label.id,
              text: label.text,
            })),
          },
        })),
      }),
    );
  } catch {
    // Persistence is best-effort; the live store remains the source of truth.
  }
}
