import { useEffect, useState } from "react";
import { AgentLogo } from "../agents/AgentLogo";
import { agentLabel } from "../agents/catalog";
import { tabStore } from "../session/store";
import type { AgentResume, TabId } from "../session/types";

export function ResumeBanner({
  tabId,
  resume,
}: {
  tabId: TabId;
  resume: AgentResume;
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const label = agentLabel(resume.agent) ?? "AI CLI";
  const article = /^[aeiou]/i.test(label) ? "An" : "A";

  return (
    <div className="resume-banner" role="status">
      <AgentLogo agent={resume.agent} className="resume-banner-logo" />
      <div className="resume-banner-copy">
        <p>
          {article} {label} session was running in this tab.
        </p>
        <code title={resume.command}>{resume.command}</code>
      </div>
      <div className="resume-banner-actions">
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard
              .writeText(resume.command)
              .then(() => setCopied(true), () => {});
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
        <button
          type="button"
          className="resume-banner-primary"
          onClick={() => tabStore.resumeAgent(tabId)}
        >
          Resume
        </button>
        <button
          type="button"
          className="resume-banner-dismiss"
          aria-label="Dismiss"
          onClick={() => tabStore.dismissResume(tabId)}
        >
          ×
        </button>
      </div>
    </div>
  );
}
