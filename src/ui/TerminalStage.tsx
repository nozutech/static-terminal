import type { TabId } from "../session/types";
import { TerminalHost } from "../terminal/TerminalHost";

// Inactive hosts stay mounted so each xterm keeps its scrollback.
export function TerminalStage({
  tabIds,
  activeTabId,
}: {
  tabIds: readonly TabId[];
  activeTabId: TabId | null;
}) {
  return (
    <div className="terminal-stage">
      {tabIds.length === 0 ? (
        <p className="terminal-empty">Ninguna sesión. Cmd+T abre una.</p>
      ) : (
        tabIds.map((id) => (
          <TerminalHost key={id} tabId={id} active={id === activeTabId} />
        ))
      )}
    </div>
  );
}
