import { useEffect, useRef, useState } from "react";
import { tabStore } from "../session/store";
import type { TabId } from "../session/types";

export function TabTitle({
  tabId,
  title,
  userTitle,
  editing,
}: {
  tabId: TabId;
  title: string;
  userTitle: string | null;
  editing: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const skipCommit = useRef(false);
  const [draft, setDraft] = useState(userTitle ?? "");

  useEffect(() => {
    if (!editing) return;
    skipCommit.current = false;
    setDraft(userTitle ?? "");
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, [editing, userTitle]);

  if (!editing) {
    return <span className="tab-title">{title}</span>;
  }

  const commit = () => {
    if (skipCommit.current) return;
    tabStore.setTitle(tabId, draft);
  };

  return (
    <input
      ref={inputRef}
      className="tab-title-input"
      value={draft}
      placeholder={title}
      aria-label="Título de la pestaña"
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") {
          event.preventDefault();
          commit();
        } else if (event.key === "Escape") {
          event.preventDefault();
          skipCommit.current = true;
          tabStore.cancelEdit();
        }
      }}
    />
  );
}
