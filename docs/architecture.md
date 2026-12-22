# Arquitectura inicial de Static

Static (`static-terminal`) es una app de terminal para macOS. El frontend usa xterm.js; el backend Tauri abre un PTY por sesión. La barra lateral muestra pestañas con el logo del agente activo (Claude, Codex, etc.), título editable, pines, colores y etiquetas.

Este documento fija la forma inicial: dueños de estado, carpetas, tipos y contratos. La implementación llega después.

## Estado actual

Los cuatro pasos del MVP están implementados: PTY + xterm, varias sesiones, detección de proceso con logo, y chrome de pestaña (título, pin, color, etiquetas) con persistencia.

## Sistemas y dueños

| Sistema | Hoy | Dueño |
|---|---|---|
| Ventana Tauri + IPC | comandos `session_*` y eventos | `src-tauri` comandos y eventos |
| PTY, shell, bytes, resize, exit | `SessionRegistry` | Rust `session` + `pty` |
| Proceso en primer plano del PTY | `ProcessWatch` | Rust `process` |
| xterm.js, scrollback, fit | un host por pestaña | `TerminalHost` por pestaña |
| Título, pin, color, etiquetas, orden | store + `persist.ts` | store TypeScript + persistencia |
| Foco, edición inline, sidebar | `UiState` en el store | estado de UI |
| Logo del agente | catálogo + assets | catálogo TypeScript a partir del proceso |

Una pestaña son dos hechos distintos: la **sesión viva** (PTY) y la **ficha de sidebar** (título, pin, color, etiquetas). Cada hecho tiene un solo escritor.

## Forma elegida: runtime de sesión vs chrome de pestaña

Rust registra sesiones. TypeScript tiene un `TabStore` que es el único escritor del chrome y el único cliente IPC. `TerminalHost` es el único dueño de cada instancia xterm. La UI recibe un `TabView` derivado.

Se descartó una forma centrada en React en la que `App` guardaría `tabs[]` con PTY id, proceso, título y pin juntos, cada fila montaría xterm, llamaría `invoke("pty_spawn")` y haría poll de `get_foreground_process`. En esa forma el ciclo de vida de la sesión queda partido entre el unmount de React y `pty_close`, la detección de proceso vive en `useEffect`, y el chrome y el runtime se serializan en el mismo array.

Criterio de la forma elegida: cada pieza de estado tiene un escritor, hay un solo camino para spawn/write/resize/close, y la sidebar no necesita conocer el file descriptor ni `tcgetpgrp`.

## Separación

```
teclado/ratón
    → TerminalHost
    → TabStore.write
    → SessionClient
    → Rust PTY
    → Channel de bytes
    → TerminalHost.write (xterm)

Rust ProcessWatch (poll del PTY)
    → evento session://foreground
    → TabStore.runtime
    → resolveAgent()
    → Sidebar (logo)

editar título / pin / color / etiquetas
    → TabStore.chrome
    → persist
    → Sidebar
```

Reglas:

1. **PTY.** Solo `SessionRegistry` en Rust abre, escribe, redimensiona y cierra. El frontend nunca ve el fd.
2. **Proceso activo.** Solo `ProcessWatch` lee el foreground del PTY. Emite `{ pid, comm, argv0 }`. No decide logos.
3. **Agente.** El catálogo TypeScript mapea proceso → `AgentId`. Añadir Claude o Codex es catálogo + asset, sin tocar el PTY.
4. **Chrome.** Título editable, pines, colores y etiquetas viven en el store TypeScript y se persisten. Rust no los conoce.
5. **UI.** Foco, pestaña en edición y sidebar colapsada son efímeros. Se derivan vistas.
6. **Título mostrado.** Si hay título de usuario, ese. Si no, el automático (OSC de xterm o nombre del proceso). Un selector.

Los hosts de xterm permanecen montados (ocultos si no están activos) para conservar el scrollback.

## Carpetas

```
src-tauri/src/
  lib.rs                 # builder, registra comandos
  main.rs
  ipc/
    mod.rs
    commands.rs          # spawn/write/resize/close
    events.rs            # output, exit, foreground
  session/
    mod.rs
    id.rs
    registry.rs          # SessionId → SessionRuntime
    runtime.rs           # un PTY + su watcher
  pty/
    mod.rs
    spawn.rs
    io.rs
  process/
    mod.rs
    foreground.rs        # tcgetpgrp + lookup del proceso
    watch.rs             # poll y emisión al cambiar

src/
  main.tsx
  app/App.tsx
  ipc/
    protocol.ts          # parseo de payloads Tauri
    client.ts            # único import de @tauri-apps/api
  session/
    types.ts
    store.ts             # TabStore
    persist.ts           # chrome en disco
    selectors.ts         # título visible, agente, orden pinned
  terminal/
    TerminalHost.tsx
    fit.ts
  agents/
    catalog.ts
    logos/
  ui/
    Sidebar.tsx
    TabRow.tsx
    TabTitle.tsx
    LabelChips.tsx
    TerminalStage.tsx    # hosts montados; muestra el activo
```

`ipc/client.ts` es la única puerta al backend. Los componentes de `ui/` no importan `invoke` ni xterm.

`SessionBar` de los pasos 2 y 3 queda sustituida por `Sidebar`.

## Tipos principales

Identificadores distintos: un `TabId` sobrevive al reinicio; un `SessionId` es la PTY viva.

```ts
type TabId = string & { readonly __brand: "TabId" };
type SessionId = string & { readonly __brand: "SessionId" };
type AgentId = string & { readonly __brand: "AgentId" };

type TabColor = "slate" | "red" | "amber" | "green" | "blue" | "violet";
type Label = { id: string; text: string };

type TabChrome = {
  title: string | null; // null = usar automático
  pinned: boolean;
  color: TabColor | null;
  labels: readonly Label[];
};

type ForegroundProcess = {
  pid: number;
  comm: string;
  argv0: string | null;
};

type SessionRuntime =
  | { kind: "starting" }
  | {
      kind: "running";
      sessionId: SessionId;
      foreground: ForegroundProcess | null;
      autoTitle: string;
      oscTitle: string | null;
    }
  | { kind: "exited"; code: number | null };

type Tab = {
  id: TabId;
  chrome: TabChrome;
  runtime: SessionRuntime;
};

type TabView = {
  id: TabId;
  displayTitle: string;
  agent: AgentId | null; // derivado del foreground
  pinned: boolean;
  color: TabColor | null;
  labels: readonly Label[];
  active: boolean;
};

type UiState = {
  activeTabId: TabId | null;
  editingTabId: TabId | null;
  sidebarCollapsed: boolean;
};
```

`SessionRuntime` es una unión discriminada: una pestaña no puede estar `running` y `exited` a la vez, ni tener `sessionId` en `starting`.

Rust, espejo del runtime (sin chrome):

```rust
pub struct SessionId(String);

pub struct SpawnRequest {
    pub cwd: Option<PathBuf>,
    pub cols: u16,
    pub rows: u16,
}

pub struct ForegroundProcess {
    pub pid: u32,
    pub comm: String,
    pub argv0: Option<String>,
}

impl SessionRegistry {
    pub fn spawn(&self, req: SpawnRequest) -> Result<SessionId, SessionError>;
    pub fn write(&self, id: &SessionId, data: &[u8]) -> Result<(), SessionError>;
    pub fn resize(&self, id: &SessionId, cols: u16, rows: u16) -> Result<(), SessionError>;
    pub fn close(&self, id: &SessionId) -> Result<(), SessionError>;
}

impl ProcessWatch {
    pub fn snapshot(pty: &PtySession) -> Option<ForegroundProcess>;
}
```

## Contratos

**IPC (comandos):** `session_spawn`, `session_write`, `session_resize`, `session_close`.

**IPC (salida):** canal Tauri de bytes por sesión para el PTY; eventos `session://exit` y `session://foreground` cuando cambia el snapshot.

**Cliente TypeScript** (único consumidor del IPC):

```ts
type SessionClient = {
  spawn(req: { cwd?: string; cols: number; rows: number }): Promise<SessionId>;
  write(id: SessionId, data: Uint8Array): Promise<void>;
  resize(id: SessionId, size: { cols: number; rows: number }): Promise<void>;
  close(id: SessionId): Promise<void>;
  onOutput(id: SessionId, cb: (data: Uint8Array) => void): Unlisten;
  onExit(id: SessionId, cb: (code: number | null) => void): Unlisten;
  onForeground(
    id: SessionId,
    cb: (proc: ForegroundProcess | null) => void,
  ): Unlisten;
};
```

**TabStore** (único escritor de chrome y de la lista):

```ts
type TabStore = {
  tabs: readonly Tab[];
  ui: UiState;
  createTab(): Promise<TabId>;
  closeTab(id: TabId): Promise<void>;
  activate(id: TabId): void;
  setTitle(id: TabId, title: string | null): void;
  setPinned(id: TabId, pinned: boolean): void;
  setColor(id: TabId, color: TabColor | null): void;
  setLabels(id: TabId, labels: readonly Label[]): void;
};
```

La sidebar ordena: pines primero, luego el resto, ambos en el orden del store. `TabRow` pinta logo (`agent`), título (`displayTitle`), color y etiquetas. El clic activa; el doble clic o un control entra en `editingTabId`.

**Catálogo de agentes:**

```ts
type AgentSpec = {
  id: AgentId;
  label: string;
  comm: readonly string[];
  argv0: readonly string[];
};

function resolveAgent(proc: ForegroundProcess | null): AgentId | null;
```

Un proceso desconocido usa el icono genérico de terminal.

## Persistencia y concurrencia

Tres almacenes, tres escritores:

- Memoria Rust: PTYs y watchers.
- Disco (`persist.ts`): chrome por `TabId`.
- Memoria React: `UiState` y las instancias xterm.

Al arrancar se restaura el chrome y se hace spawn de una sesión nueva por pestaña. El scrollback no se persiste en v1.

El watcher solo publica snapshots; el store es quien los aplica a `Tab.runtime`. Nadie más escribe ese campo.

## Orden de implementación

1. PTY + xterm en una sola sesión, sin sidebar.
2. `SessionRegistry` + varias sesiones + `TerminalStage`.
3. `ProcessWatch` + catálogo + logo.
4. Chrome: título, pin, color, etiquetas + persistencia.

El primer corte es el paso 1: una PTY, un `TerminalHost`, sin store de pestañas.
