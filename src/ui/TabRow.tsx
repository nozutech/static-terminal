import { useEffect, useState } from "react";
import { AgentLogo } from "../agents/AgentLogo";
import { tabStore } from "../session/store";
import { TAB_COLORS, type Label, type TabView } from "../session/types";
import { LabelChips } from "./LabelChips";
import { TabTitle } from "./TabTitle";

export function TabRow({ view }: { view: TabView }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [labelDraft, setLabelDraft] = useState("");

  useEffect(() => {
    if (!view.active) setMenuOpen(false);
  }, [view.active]);

  const addLabel = () => {
    const text = labelDraft.trim();
    if (!text) return;
    const next: Label[] = [
      ...view.labels,
      { id: crypto.randomUUID(), text },
    ];
    tabStore.setLabels(view.id, next);
    setLabelDraft("");
  };

  return (
    <div
      className="tab-row"
      data-active={view.active ? "true" : "false"}
      data-exited={view.exited ? "true" : "false"}
      data-pinned={view.pinned ? "true" : "false"}
      data-color={view.color ?? "none"}
    >
      <div
        role="tab"
        tabIndex={0}
        aria-selected={view.active}
        className="tab-row-main"
        onClick={() => tabStore.activate(view.id)}
        onDoubleClick={() => tabStore.beginEdit(view.id)}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            tabStore.activate(view.id);
          }
        }}
      >
        <AgentLogo agent={view.agent} />
        <span className="tab-row-copy">
          <span className="tab-row-heading">
            {view.pinned ? (
              <span className="tab-pin-mark" title="Fijada" aria-hidden="true">
                ▴
              </span>
            ) : null}
            <TabTitle
              tabId={view.id}
              title={view.displayTitle}
              userTitle={view.userTitle}
              editing={view.editing}
            />
          </span>
          <LabelChips
            labels={view.labels}
            onRemove={(labelId) =>
              tabStore.setLabels(
                view.id,
                view.labels.filter((label) => label.id !== labelId),
              )
            }
          />
        </span>
      </div>
      <div className="tab-row-actions">
        <button
          type="button"
          className="tab-row-menu-btn"
          aria-label={`Opciones de ${view.displayTitle}`}
          aria-expanded={menuOpen}
          onClick={(event) => {
            event.stopPropagation();
            tabStore.activate(view.id);
            setMenuOpen((open) => !open);
          }}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <circle cx="3.5" cy="8" r="1.25" />
            <circle cx="8" cy="8" r="1.25" />
            <circle cx="12.5" cy="8" r="1.25" />
          </svg>
        </button>
        <button
          type="button"
          className="tab-row-close"
          aria-label={`Cerrar ${view.displayTitle}`}
          onClick={() => void tabStore.closeTab(view.id)}
        >
          ×
        </button>
      </div>
      {menuOpen ? (
        <div
          className="tab-menu"
          onMouseDown={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              tabStore.beginEdit(view.id);
              setMenuOpen(false);
            }}
          >
            Renombrar
          </button>
          <button
            type="button"
            onClick={() => tabStore.setPinned(view.id, !view.pinned)}
          >
            {view.pinned ? "Quitar pin" : "Fijar"}
          </button>
          <div className="tab-menu-colors" role="group" aria-label="Color">
            <button
              type="button"
              className="tab-swatch"
              data-color="none"
              aria-label="Sin color"
              aria-pressed={view.color === null}
              onClick={() => tabStore.setColor(view.id, null)}
            />
            {TAB_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                className="tab-swatch"
                data-color={color}
                aria-label={`Color ${color}`}
                aria-pressed={view.color === color}
                onClick={() => tabStore.setColor(view.id, color)}
              />
            ))}
          </div>
          <form
            className="tab-menu-label"
            onSubmit={(event) => {
              event.preventDefault();
              addLabel();
            }}
          >
            <input
              value={labelDraft}
              placeholder="Nueva etiqueta"
              aria-label="Nueva etiqueta"
              onChange={(event) => setLabelDraft(event.target.value)}
            />
            <button type="submit">Añadir</button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
