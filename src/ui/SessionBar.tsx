import { AgentLogo } from "../agents/AgentLogo";
import { tabAgent } from "../session/selectors";
import { tabStore } from "../session/store";
import type { Tab, TabId } from "../session/types";

export function SessionBar({
  tabs,
  activeTabId,
}: {
  tabs: readonly Tab[];
  activeTabId: TabId | null;
}) {
  return (
    <div
      className="session-bar"
      role="tablist"
      aria-label="Sesiones"
      onMouseDown={(event) => event.preventDefault()}
    >
      {tabs.map((tab) => {
        const active = tab.id === activeTabId;
        const exited = tab.runtime.kind === "exited";
        return (
          <div
            key={tab.id}
            className="session-tab"
            data-active={active ? "true" : "false"}
            data-exited={exited ? "true" : "false"}
          >
            <button
              type="button"
              role="tab"
              aria-selected={active}
              className="session-tab-label"
              onClick={() => tabStore.activate(tab.id)}
            >
              <AgentLogo agent={tabAgent(tab)} />
              <span className="session-tab-title">{tab.label}</span>
            </button>
            <button
              type="button"
              className="session-tab-close"
              aria-label={`Cerrar ${tab.label}`}
              onClick={() => void tabStore.closeTab(tab.id)}
            >
              ×
            </button>
          </div>
        );
      })}
      <button
        type="button"
        className="session-new"
        aria-label="Nueva sesión"
        onClick={() => void tabStore.createTab()}
      >
        +
      </button>
    </div>
  );
}
