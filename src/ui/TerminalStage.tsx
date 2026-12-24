import { resumeBanner } from "../session/selectors";
import type { Tab, TabId } from "../session/types";
import { TerminalHost } from "../terminal/TerminalHost";
import { ResumeBanner } from "./ResumeBanner";

// Inactive hosts stay mounted so each xterm keeps its scrollback.
export function TerminalStage({
  tabs,
  activeTabId,
}: {
  tabs: readonly Tab[];
  activeTabId: TabId | null;
}) {
  return (
    <div className="terminal-stage">
      {tabs.length === 0 ? (
        <p className="terminal-empty">Ninguna sesión. Cmd+T abre una.</p>
      ) : (
        tabs.map((tab) => {
          const resume = resumeBanner(tab);
          return (
            <TerminalHost key={tab.id} tabId={tab.id} active={tab.id === activeTabId}>
              {resume ? <ResumeBanner tabId={tab.id} resume={resume} /> : null}
            </TerminalHost>
          );
        })
      )}
    </div>
  );
}
