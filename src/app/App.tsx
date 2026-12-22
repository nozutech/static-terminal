import { useEffect, useSyncExternalStore } from "react";
import { tabStore } from "../session/store";
import { Sidebar } from "../ui/Sidebar";
import { TerminalStage } from "../ui/TerminalStage";
import "./app.css";

let hydrated = false;

export default function App() {
  const { tabs, ui } = useSyncExternalStore(
    tabStore.subscribe,
    tabStore.getSnapshot,
  );

  useEffect(() => {
    if (hydrated) return;
    hydrated = true;
    tabStore.hydrate();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && tabStore.getSnapshot().ui.editingTabId) {
        event.preventDefault();
        tabStore.cancelEdit();
        return;
      }
      if (!event.metaKey || event.altKey || event.shiftKey || event.repeat) return;
      const key = event.key.toLowerCase();
      if (key === "t") {
        event.preventDefault();
        void tabStore.createTab();
      } else if (key === "w") {
        event.preventDefault();
        const id = tabStore.getSnapshot().ui.activeTabId;
        if (id) void tabStore.closeTab(id);
      } else if (key === "b") {
        event.preventDefault();
        const collapsed = tabStore.getSnapshot().ui.sidebarCollapsed;
        tabStore.setSidebarCollapsed(!collapsed);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  return (
    <main className="app">
      <Sidebar tabs={tabs} ui={ui} />
      <TerminalStage
        tabIds={tabs.map((tab) => tab.id)}
        activeTabId={ui.activeTabId}
      />
    </main>
  );
}
