import { useEffect, useSyncExternalStore } from "react";
import { tabStore } from "../session/store";
import { SessionBar } from "../ui/SessionBar";
import { TerminalStage } from "../ui/TerminalStage";
import "./app.css";

let openedInitialTab = false;

export default function App() {
  const { tabs, activeTabId } = useSyncExternalStore(
    tabStore.subscribe,
    tabStore.getSnapshot,
  );

  useEffect(() => {
    if (openedInitialTab) return;
    openedInitialTab = true;
    void tabStore.createTab();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.metaKey || event.altKey || event.shiftKey || event.repeat) return;
      const key = event.key.toLowerCase();
      if (key === "t") {
        event.preventDefault();
        void tabStore.createTab();
      } else if (key === "w") {
        event.preventDefault();
        const id = tabStore.getSnapshot().activeTabId;
        if (id) void tabStore.closeTab(id);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  return (
    <main className="app">
      <SessionBar tabs={tabs} activeTabId={activeTabId} />
      <TerminalStage
        tabIds={tabs.map((tab) => tab.id)}
        activeTabId={activeTabId}
      />
    </main>
  );
}
