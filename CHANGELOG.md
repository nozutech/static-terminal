# Changelog

## [0.1.0], 2026-12-23

### Added

- Static opens a login shell in a pseudoterminal and draws it with xterm.js.
- Static can keep several sessions open. Inactive terminals stay mounted, so each tab keeps its scrollback.
- Static reads the foreground process of each pseudoterminal. The tab shows a logo for Claude, Codex, OpenCode, Gemini, Cursor, GitHub Copilot, Aider, Goose, Qwen, Vibe, Ollama, DeepSeek, Z.ai, and Grok. Other processes use a generic terminal icon.
- Each sidebar tab has an editable title, a pin, a color, and labels. Pinned tabs stay at the top of the list.
- Static saves the title, pin, color, and labels of each tab in local storage. After a restart, Static restores those values and opens a new shell for each tab. Static does not save scrollback.
- If a tab has no custom title, Static uses the title the shell set on the terminal. If that title is empty, Static uses the foreground process name.
- Command+T opens a new tab. Command+W closes the active tab. Command+B shows or hides the sidebar.
- The sidebar can collapse. Collapsed tabs show as agent logos.
- A tab color fills the full width of the sidebar row and stays translucent.

## [0.1.1], 2026-12-23

### Added

- Static Terminal app icon, replacing the default Tauri icon.

## [0.1.2], 2026-12-24

### Added

- Static saves the working directory of each tab. After a restart, the new shell of each tab opens in that directory.
- If an AI command line program was running in a tab when Static quit, the restored tab shows a banner with the command that resumes that session. Copy puts the command on the clipboard. Resume runs it in that tab. The × button removes the banner. Static never starts a program on its own.
- The banner covers Claude, Codex, OpenCode, Gemini, Cursor, GitHub Copilot, Aider, Goose, Qwen, and Grok. When Static can read the session id, the command resumes that session. Otherwise it resumes the most recent one. Vibe, Ollama, DeepSeek, Z.ai, and SSH sessions get no banner.
