import { useEffect, useRef } from "react";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { enqueueSession, sessionClient } from "../ipc/client";
import type { SessionId } from "../ipc/protocol";
import { attachFit } from "./fit";

const encoder = new TextEncoder();

function errorText(error: unknown): string {
  if (typeof error === "string" && error.length > 0) return error;
  if (error instanceof Error && error.message) return error.message;
  return "error desconocido";
}

export function TerminalHost() {
  const screenRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);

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
    term.focus();
    termRef.current = term;

    const fitter = attachFit(term);
    const initial = fitter.fit() ?? { cols: 80, rows: 24 };
    let latest = initial;
    let cancelled = false;
    let sessionId: SessionId | null = null;
    let stopOutput: (() => void) | null = null;
    let stopExit: (() => void) | null = null;
    const pendingInput: Uint8Array[] = [];

    const onData = term.onData((data) => {
      const bytes = encoder.encode(data);
      const id = sessionId;
      if (!id) {
        pendingInput.push(bytes);
        return;
      }
      void sessionClient.write(id, bytes).catch(() => {});
    });
    const onResize = term.onResize(({ cols, rows }) => {
      if (cols < 1 || rows < 1) return;
      latest = { cols, rows };
      const id = sessionId;
      if (!id) return;
      void sessionClient.resize(id, latest).catch(() => {});
    });
    const observer = new ResizeObserver(() => {
      if (cancelled) return;
      fitter.fit();
    });
    observer.observe(screen);

    void enqueueSession(async () => {
      try {
        const id = await sessionClient.spawn({
          cols: initial.cols,
          rows: initial.rows,
        });
        if (cancelled) {
          await sessionClient.close(id);
          return;
        }
        sessionId = id;
        for (const chunk of pendingInput) {
          void sessionClient.write(id, chunk).catch(() => {});
        }
        pendingInput.length = 0;
        stopOutput = sessionClient.onOutput(id, (data) => {
          if (!cancelled) term.write(data);
        });
        stopExit = sessionClient.onExit(id, (code) => {
          if (cancelled) return;
          const suffix = code === null || code === 0 ? "" : ` (${code})`;
          term.write(`\r\n[proceso terminado${suffix}]\r\n`);
        });
        if (latest.cols !== initial.cols || latest.rows !== initial.rows) {
          void sessionClient.resize(id, latest).catch(() => {});
        }
      } catch (error) {
        if (!cancelled) {
          term.write(
            `\r\n[no se pudo abrir la sesión: ${errorText(error)}]\r\n`,
          );
        }
      }
    });

    return () => {
      cancelled = true;
      observer.disconnect();
      onData.dispose();
      onResize.dispose();
      stopOutput?.();
      stopExit?.();
      term.dispose();
      termRef.current = null;
      if (sessionId) {
        const id = sessionId;
        sessionId = null;
        void enqueueSession(() => sessionClient.close(id)).catch(() => {});
      }
    };
  }, []);

  return (
    <div
      className="terminal-host"
      onMouseDown={() => termRef.current?.focus()}
    >
      <div ref={screenRef} className="terminal-screen" />
    </div>
  );
}
