import { useEffect, useRef, type ReactNode } from "react";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { tabStore } from "../session/store";
import type { TabId } from "../session/types";
import { attachFit } from "./fit";

const encoder = new TextEncoder();

export function TerminalHost({
  tabId,
  active,
  children,
}: {
  tabId: TabId;
  active: boolean;
  children?: ReactNode;
}) {
  const screenRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitterRef = useRef<ReturnType<typeof attachFit> | null>(null);

  useEffect(() => {
    const screen = screenRef.current;
    if (!screen) return;

    const term = new Terminal({
      cursorBlink: true,
      fontFamily: "ui-monospace, SF Mono, Menlo, Monaco, Consolas, monospace",
      fontSize: 13,
      lineHeight: 1.15,
      scrollback: 10000,
      macOptionIsMeta: true,
      theme: {
        background: "#161718",
        foreground: "#e6e4df",
        cursor: "#e6e4df",
        cursorAccent: "#161718",
        selectionBackground: "#3c3f46",
        black: "#1c1c1c",
        red: "#e06c75",
        green: "#98c379",
        yellow: "#e5c07b",
        blue: "#61afef",
        magenta: "#c678dd",
        cyan: "#56b6c2",
        white: "#dcdfe4",
        brightBlack: "#5c6370",
        brightRed: "#e06c75",
        brightGreen: "#98c379",
        brightYellow: "#e5c07b",
        brightBlue: "#61afef",
        brightMagenta: "#c678dd",
        brightCyan: "#56b6c2",
        brightWhite: "#ffffff",
      },
    });
    term.open(screen);
    termRef.current = term;
    const fitter = attachFit(term);
    fitterRef.current = fitter;

    let cancelled = false;
    const onData = term.onData((data) => {
      tabStore.write(tabId, encoder.encode(data));
    });
    const onTitle = term.onTitleChange((title) => {
      if (!cancelled) tabStore.setOscTitle(tabId, title);
    });
    const stopOutput = tabStore.onOutput(tabId, (data) => {
      if (!cancelled) term.write(data);
    });
    const stopExit = tabStore.onExit(tabId, (code) => {
      if (cancelled) return;
      const suffix = code === null || code === 0 ? "" : ` (${code})`;
      term.write(`\r\n[proceso terminado${suffix}]\r\n`);
    });
    const stopError = tabStore.onSpawnError(tabId, (message) => {
      if (cancelled) return;
      term.write(`\r\n[no se pudo abrir la sesión: ${message}]\r\n`);
    });

    const publishSize = () => {
      if (cancelled) return;
      const fitted = fitter.fit();
      if (fitted) tabStore.resize(tabId, fitted);
    };
    publishSize();
    const observer = new ResizeObserver(() => {
      publishSize();
    });
    observer.observe(screen);

    return () => {
      cancelled = true;
      observer.disconnect();
      onData.dispose();
      onTitle.dispose();
      stopOutput();
      stopExit();
      stopError();
      term.dispose();
      termRef.current = null;
      fitterRef.current = null;
    };
  }, [tabId]);

  useEffect(() => {
    if (!active) return;
    const term = termRef.current;
    term?.focus();
    const fitted = fitterRef.current?.fit();
    if (fitted) tabStore.resize(tabId, fitted);
    if (term && term.rows > 0) term.refresh(0, term.rows - 1);
  }, [active, tabId]);

  return (
    <div
      className="terminal-host"
      data-active={active ? "true" : "false"}
      inert={!active}
      aria-hidden={!active}
      onMouseDown={() => termRef.current?.focus()}
    >
      {children}
      <div ref={screenRef} className="terminal-screen" />
    </div>
  );
}
