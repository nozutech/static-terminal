import { tabViews } from "../session/selectors";
import { tabStore } from "../session/store";
import type { Tab, UiState } from "../session/types";
import { AgentLogo } from "../agents/AgentLogo";
import { TabRow } from "./TabRow";

export function Sidebar({
  tabs,
  ui,
}: {
  tabs: readonly Tab[];
  ui: UiState;
}) {
  const views = tabViews(tabs, ui);

  if (ui.sidebarCollapsed) {
    return (
      <aside className="sidebar sidebar-collapsed" aria-label="Pestañas">
        <button
          type="button"
          className="sidebar-toggle"
          aria-label="Mostrar barra lateral"
          onClick={() => tabStore.setSidebarCollapsed(false)}
        >
          »
        </button>
        <div className="sidebar-collapsed-list" role="tablist" aria-label="Sesiones">
          {views.map((view) => (
            <button
              key={view.id}
              type="button"
              role="tab"
              aria-selected={view.active}
              className="sidebar-collapsed-tab"
              data-active={view.active ? "true" : "false"}
              data-color={view.color ?? "none"}
              title={view.displayTitle}
              onClick={() => tabStore.activate(view.id)}
            >
              <AgentLogo agent={view.agent} />
            </button>
          ))}
        </div>
        <button
          type="button"
          className="sidebar-new"
          aria-label="Nueva sesión"
          onClick={() => void tabStore.createTab()}
        >
          +
        </button>
      </aside>
    );
  }

  return (
    <aside
      className="sidebar"
      aria-label="Pestañas"
      onMouseDown={(event) => {
        const target = event.target as HTMLElement;
        if (target.closest("input, textarea, button, .tab-menu, .tab-row")) return;
        event.preventDefault();
      }}
    >
      <div className="sidebar-head">
        <span className="sidebar-brand">Static</span>
        <div className="sidebar-head-actions">
          <button
            type="button"
            className="sidebar-new"
            aria-label="Nueva sesión"
            onClick={() => void tabStore.createTab()}
          >
            +
          </button>
          <button
            type="button"
            className="sidebar-toggle"
            aria-label="Ocultar barra lateral"
            onClick={() => tabStore.setSidebarCollapsed(true)}
          >
            «
          </button>
        </div>
      </div>
      <div className="sidebar-list" role="tablist" aria-label="Sesiones">
        {views.map((view) => (
          <TabRow key={view.id} view={view} />
        ))}
      </div>
    </aside>
  );
}
