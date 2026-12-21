import { FitAddon } from "@xterm/addon-fit";
import type { Terminal } from "@xterm/xterm";

export type TermSize = {
  cols: number;
  rows: number;
};

export function attachFit(term: Terminal) {
  const addon = new FitAddon();
  term.loadAddon(addon);
  return {
    fit(): TermSize | null {
      try {
        addon.fit();
      } catch {
        return null;
      }
      if (term.cols < 1 || term.rows < 1) return null;
      return { cols: term.cols, rows: term.rows };
    },
  };
}
