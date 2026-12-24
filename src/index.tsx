type ReactAPI = typeof import("react");
declare const SP_REACT: ReactAPI;
const React = SP_REACT;
const R = React;
type Preferences = { bookmarks: string[]; corner: number; size: number };
type Mode = "closed" | "browse" | "pip";
type State = Preferences & {
  mode: Mode;
  address: string;
  volume: number;
  notice: string;
};
type Browser = {
  SetFocus?(focused: boolean): void;

  SetVisible(v: boolean): void;
  SetBounds(x: number, y: number, w: number, h: number): void;
  SetIgnoreInputEvents?(ignore: boolean): void;
  SetIgnoreMouseEvents?(ignore: boolean): void;
  SetAcceptsInput?(enabled: boolean): void;
  GoBack?(): void;
  GoForward?(): void;
  Reload?(): void;
  ExecuteJavascript?(code: string): void;
  RunJavascript?(code: string): void;
};
type View = {
  GetBrowser(): Browser;
  LoadURL(url: string): void;
  Destroy(): void;
};
type Host = { CreateBrowserView(key: string): View };
type Api = {
  routerHook: {
    addGlobalComponent(key: string, component: () => React.ReactNode): void;
    removeGlobalComponent(key: string): void;
  };
  call(method: string, ...args: unknown[]): Promise<Preferences>;
};
declare const DFL: {
  getGamepadNavigationTrees?(): Array<{
    id: string;
    m_Root?: { m_element?: HTMLElement };
  }>;
  Router?: { WindowStore?: { GamepadUIMainWindowInstance?: Host } };
  findModuleChild?(fn: (m: unknown) => unknown): unknown;
  Navigation?: { CloseSideMenus?(): void };
  Focusable?: React.ComponentType<
    React.HTMLAttributes<HTMLDivElement> & { "flow-children"?: string }
  >;
  DialogButton?: React.ComponentType<{
    onClick: () => void;
    children: React.ReactNode;
    style: React.CSSProperties;
  }>;
};
declare global {
  interface Window {
    SteamClient?: { Input?: SteamInput };
    __DECKY_SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED_deckyLoaderAPIInit: {
      connect(v: number, name: string): Api;
    };
  }
}
const sites = [
  ["Stremio", "https://web.stremio.com/"],
  ["YouTube", "https://www.youtube.com/"],
  ["Twitch", "https://www.twitch.tv/"],
  ["Plex", "https://app.plex.tv/"],
];
const corners = ["Top left", "Top right", "Bottom left", "Bottom right"];
function address(raw: string) {
  const value = raw.trim();
  if (!value || value.length > 2048 || /[\s\\]/.test(value)) throw Error();
  const url = new URL(value.includes("://") ? value : "https://" + value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    !url.hostname ||
    url.href.length > 2048
  )
    throw Error();
  return url.href;
}

// The plugin may run in Steam's tiny background window, not the game viewport.
function rectangle(state: State): [number, number, number, number] {
  const screen = window.screen;
  const valid =
    screen?.width >= 640 &&
    screen?.height >= 360 &&
    screen.width >= screen.height;
  const [w, h] = valid ? [screen.width, screen.height] : [1280, 800];
  if (state.mode === "browse") return [0, 0, w, h];
  const width = Math.max(
    1,
    Math.min(
      Math.round((w * state.size) / 100),
      w - 24,
      Math.floor(((h - 24) * 16) / 9),
    ),
  );
  const height = Math.round((width * 9) / 16);
  return [
    state.corner % 2 ? w - width - 12 : 12,
    state.corner >= 2 ? h - height - 12 : 12,
    width,
    height,
  ];
}

// This is the only owner of the view. Panel unmounts must never tear down playback.
type Pad = {
  ulButtons: number;
  ulUpperButtons?: number;
  sRightStickY?: number;
  unControllerIndex?: number;
};
type SteamInput = {
  RegisterForControllerStateChanges?(fn: (changes: Pad[]) => void): {
    unregister: () => void;
  };
  ControllerKeyboardSetKeyState?(key: number, down: boolean): void;
};
type Command =
  | "next"
  | "previous"
  | "enter"
  | "up"
  | "down"
  | "pageUp"
  | "pageDown"
  | "smaller"
  | "larger"
  | "reset"
  | "back"
  | "pip";
// Steam's EHIDKeyboardKey numbering differs from USB HID for modifier keys.
const strokes: Record<Exclude<Command, "back" | "pip">, number[]> = {
  next: [43],
  previous: [101, 43],
  enter: [40],
  up: [82],
  down: [81],
  pageUp: [75],
  pageDown: [78],
  smaller: [103, 45],
  larger: [103, 46],
  reset: [103, 39],
};
const bindings: [number, Command][] = [
  [4, "pip"],
  [5, "back"],
  [3, "smaller"],
  [2, "larger"],
  [6, "reset"],
  [7, "enter"],
  [9, "next"],
  [10, "previous"],
  [8, "up"],
  [11, "down"],
  [1, "pageUp"],
  [0, "pageDown"],
];
function steamMenu() {
  try {
    return (
      DFL.getGamepadNavigationTrees?.().some((tree) => {
        if (
          ![
            "QuickAccess-NA",
            "MainNavMenuContainer",
            "virtual keyboard",
          ].includes(tree.id)
        )
          return false;
        const doc = tree.m_Root?.m_element?.ownerDocument;
        return doc && !doc.hidden;
      }) ?? false
    );
  } catch {
    return true;
  }
}
class Controls {
  private subscription?: { unregister: () => void };

  private held = 0;
  private armed = false;
  private repeating?: Command;
  private last = 0;
  private quietUntil = 0;
  private generation = 0;
  private get input() {
    return window.SteamClient?.Input;
  }
  get available() {
    return (
      !!this.input?.RegisterForControllerStateChanges &&
      !!this.input.ControllerKeyboardSetKeyState
    );
  }
  constructor(private action: (command: Command) => void) {}
  stop() {
    this.generation++;

    this.repeating = undefined;
    this.armed = false;
    this.held = 0;
    try {
      this.subscription?.unregister();
    } catch {
      /* ignore stale client handles */
    }
    this.subscription = undefined;
  }
  start() {
    this.stop();
    const generation = this.generation;
    try {
      this.subscription = this.input?.RegisterForControllerStateChanges?.(
        (changes) => {
          if (generation !== this.generation) return;
          const sample = changes.find((p) => (p.unControllerIndex ?? 0) === 0);
          if (!sample) return;
          const now = Date.now();
          const bits = sample.ulButtons;
          if (bits & (1 << 13) || (sample.ulUpperButtons ?? 0) & (1 << 18))
            this.quietUntil = now + 500;
          if (now < this.quietUntil || steamMenu()) {
            this.armed = false;
            this.repeating = undefined;
            this.held = 0;
            return;
          }
          const stick = sample.sRightStickY ?? 0;
          const direction =
            stick > 11000 ? "up" : stick < -11000 ? "down" : undefined;
          // Require a neutral frame so the launch button cannot activate a link.
          if (!this.armed) {
            this.armed = !(bits & 0xfff) && !direction;
            return;
          }
          const pressed = bits & ~this.held;
          this.held = bits;
          const key = bindings.find(([bit]) => pressed & (1 << bit))?.[1];
          const scroll =
            direction ?? (bits & 256 ? "up" : bits & 2048 ? "down" : undefined);
          if (key) {
            this.repeating = scroll;
            this.last = now + 230;
            this.action(key);
          } else if (
            scroll &&
            (this.repeating !== scroll || now - this.last >= 85)
          ) {
            this.repeating = scroll;
            this.last = now;
            this.action(scroll);
          } else if (!scroll) this.repeating = undefined;
        },
      );
    } catch {
      /* The panel also provides direct actions. */
    }
  }
  send(keys: number[]) {
    const input = this.input;
    if (!input?.ControllerKeyboardSetKeyState) throw Error();
    const held: number[] = [];
    try {
      for (const key of keys) {
        held.push(key);
        input.ControllerKeyboardSetKeyState(key, true);
      }
    } finally {
      for (const key of held.reverse()) {
        try {
          input.ControllerKeyboardSetKeyState(key, false);
        } catch {
          /* release remaining modifiers */
        }
      }
    }
  }
}

class Session {
  state: State = {
    mode: "closed",
    address: "",
    volume: 100,
    notice: "",
    bookmarks: [],
    corner: 1,
    size: 32,
  };
  private view?: View;
  private controls = new Controls((command) => this.command(command));
  private pending?: number;
  private panelOpen = false;
  get controllerStatus() {
    try {
      if (this.controls.available && this.view?.GetBrowser().SetFocus)
        return "Steam input detected";
    } catch {}
    return "Limited Steam input";
  }
  panel(value: boolean) {
    this.panelOpen = value;
    this.controls.stop();
    if (value) {
      window.clearTimeout(this.pending);
      this.cancelRetries();
      try {
        this.view?.GetBrowser().SetFocus?.(false);
      } catch {}
    } else if (this.state.mode === "browse") this.activate();
  }
  private activate() {
    if (!this.view || this.state.mode !== "browse" || this.panelOpen) return;
    if (!steamMenu())
      try {
        this.view.GetBrowser().SetFocus?.(true);
      } catch {}
    this.controls.start();
  }
  fromMenu(command: Command) {
    this.present();
    const attempt = (remaining: number) => {
      if ((this.panelOpen || steamMenu()) && remaining > 0) {
        this.pending = window.setTimeout(() => attempt(remaining - 1), 100);
        return;
      }
      this.command(command);
    };
    this.pending = window.setTimeout(() => attempt(8), 250);
  }
  private command(command: Command) {
    if (
      !this.view ||
      this.state.mode !== "browse" ||
      this.panelOpen ||
      steamMenu()
    )
      return;
    if (command === "pip") return this.toggle();
    if (command === "back") return this.navigate("GoBack");
    const browser = this.view.GetBrowser();
    try {
      if (!browser.SetFocus) throw Error();
      browser.SetFocus(true);
      this.controls.send(strokes[command]);
    } catch {
      const run = browser.ExecuteJavascript ?? browser.RunJavascript;
      if (run) {
        const code: Record<string, string> = {
          smaller:
            "document.documentElement.style.zoom=String(Math.max(.5,(Number(document.documentElement.style.zoom)||1)-.1))",
          larger:
            "document.documentElement.style.zoom=String(Math.min(2,(Number(document.documentElement.style.zoom)||1)+.1))",
          reset: 'document.documentElement.style.zoom="1"',
          up: "window.scrollBy(0,-70)",
          down: "window.scrollBy(0,70)",
          pageUp: "window.scrollBy(0,-innerHeight*.8)",
          pageDown: "window.scrollBy(0,innerHeight*.8)",
          enter: "document.activeElement?.click()",
        };
        try {
          if (code[command]) {
            run.call(browser, code[command]);
            return;
          }
        } catch {}
      }
      this.update({
        notice:
          "Browser keyboard control unavailable. Try Steam + right trackpad.",
      });
    }
  }
  private retries: number[] = [];
  private revision = 0;
  private writes = Promise.resolve();
  private listeners = new Set<() => void>();
  snapshot = () => this.state;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  update(delta: Partial<State>) {
    this.state = { ...this.state, ...delta };
    this.listeners.forEach((fn) => fn());
  }
  constructor(private api: Api) {
    api
      .call("read_preferences")
      .then((p) => {
        if (!this.revision)
          this.update({
            corner: p.corner,
            size: p.size,
            bookmarks: p.bookmarks.map(address),
          });
      })
      .catch(() => this.update({ notice: "Could not load preferences." }));
  }
  save(delta: Partial<Preferences>) {
    this.revision++;
    this.update(delta);
    const { corner, size, bookmarks } = this.state;
    this.writes = this.writes
      .then(async () => {
        await this.api.call("save_preferences", { corner, size, bookmarks });
      })
      .catch(() => this.update({ notice: "Preferences could not be saved." }));
    this.layout();
  }
  private cancelRetries() {
    this.retries.forEach((id) => window.clearTimeout(id));
    this.retries = [];
  }
  present() {
    if (!this.view) return;
    this.cancelRetries();
    window.clearTimeout(this.pending);
    this.controls.stop();
    if (this.state.mode === "pip") {
      try {
        this.view.GetBrowser().SetFocus?.(false);
      } catch {}
    }
    try {
      DFL.Navigation?.CloseSideMenus?.();
    } catch {
      /* B also dismisses Quick Access. */
    }
    this.layout();
    if (!this.panelOpen) this.activate();
    // Steam can reset the initial bounds while the native view and menu transition settle.
    if (this.view)
      this.retries = [100, 400, 1200].map((ms) =>
        window.setTimeout(this.layout, ms),
      );
  }
  layout = () => {
    if (!this.view) return;
    try {
      const b = this.view.GetBrowser(),
        pip = this.state.mode === "pip";
      b.SetVisible(true);
      b.SetBounds(...rectangle(this.state));
      b.SetIgnoreInputEvents?.(pip);
      b.SetIgnoreMouseEvents?.(pip);
      b.SetAcceptsInput?.(!pip);
      if (pip && !b.SetIgnoreInputEvents && !b.SetAcceptsInput)
        this.update({
          notice:
            "Steam does not expose full input control. Touch may still reach PiP.",
        });
    } catch {
      this.close("Steam could not position the browser.");
    }
  };
  open(raw: string) {
    let url: string;
    try {
      url = address(raw);
    } catch {
      this.update({
        notice: "Enter a valid HTTPS address without credentials.",
      });
      return;
    }
    try {
      const host = DFL.Router?.WindowStore?.GamepadUIMainWindowInstance;
      if (!host?.CreateBrowserView)
        return this.update({
          notice: "Steam BrowserView unavailable on this build.",
        });
      this.view ??= host.CreateBrowserView("decksurf-main");
      this.view.LoadURL(url);
      this.update({ mode: "browse", address: url, notice: "", volume: 100 });
      this.present();
    } catch {
      this.close("Steam could not open this page.");
    }
  }
  toggle() {
    if (!this.view) return;
    this.update({
      mode: this.state.mode === "pip" ? "browse" : "pip",
      notice: "",
    });
    this.present();
  }
  navigate(key: "GoBack" | "GoForward" | "Reload") {
    const b = this.view?.GetBrowser();
    try {
      if (!b?.[key]) throw Error();
      b[key]();
    } catch {
      this.update({ notice: "Navigation unavailable on this Steam build." });
    }
  }
  volume(value: number) {
    const b = this.view?.GetBrowser();
    const level = Math.min(100, Math.max(0, Math.round(value)));
    try {
      const run = b?.ExecuteJavascript ?? b?.RunJavascript;
      if (!run) throw Error();
      run.call(
        b,
        'document.querySelectorAll("video,audio").forEach(m=>{m.volume=' +
          level / 100 +
          "})",
      );
      this.update({
        volume: level,
        notice: "Applied to accessible media on this page.",
      });
    } catch {
      this.update({ notice: "Use the website’s player volume." });
    }
  }
  close(notice = "") {
    this.cancelRetries();
    window.clearTimeout(this.pending);
    this.controls.stop();
    const old = this.view;
    this.view = undefined;
    try {
      old?.Destroy();
    } catch {
      notice = "Steam could not close the view. Restart Steam.";
    }
    this.update({ mode: "closed", address: "", notice });
  }
}

class Boundary extends R.Component<
  { children: React.ReactNode; fallback: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

// Keyboard fallback for native buttons. Steam handles controller focus via Group.
function moveFocus(event: React.KeyboardEvent<HTMLDivElement>) {
  if (event.defaultPrevented || !event.key.startsWith("Arrow")) return;
  const target = event.target as HTMLElement;
  const rows = Array.from(event.currentTarget.children)
    .map((child) =>
      child.matches("button,input")
        ? [child as HTMLElement]
        : Array.from(child.querySelectorAll<HTMLElement>("button,input")),
    )
    .filter((row) => row.length);
  const y = rows.findIndex((row) => row.includes(target));
  if (y < 0) return;
  const x = rows[y].indexOf(target);
  const dy = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
  if (!dy && target.tagName === "INPUT") return;
  const row = rows[y + dy];
  const next = dy
    ? row?.[Math.min(x, (row?.length ?? 0) - 1)]
    : rows[y][x + (event.key === "ArrowRight" ? 1 : -1)];
  if (!next) return;
  event.preventDefault();
  event.stopPropagation();
  next.focus();
}

function Panel({
  session: s,
  native = false,
}: {
  session: Session;
  native?: boolean;
}) {
  const state = R.useSyncExternalStore(s.subscribe, s.snapshot);
  R.useEffect(() => {
    s.panel(true);
    return () => s.panel(false);
  }, [s]);
  const [draft, setDraft] = R.useState("");
  const Group = (native && DFL.Focusable) || "div";
  const active = state.mode !== "closed";
  const button = (label: string, action: () => void, primary = false) => {
    const DeckButton = native && DFL.DialogButton;
    return DeckButton ? (
      <DeckButton
        style={{
          width: "100%",
          minWidth: 0,
          overflowWrap: "anywhere",
          padding: "7px 4px",
        }}
        onClick={action}
      >
        {label}
      </DeckButton>
    ) : (
      <button
        style={{
          font: "inherit",
          fontWeight: 600,
          background: primary ? "#66eed0" : "#233b50",
          color: primary ? "#052b35" : "white",
          minHeight: 38,
          border: 0,
          borderRadius: 6,
          padding: "8px 10px",
          overflowWrap: "anywhere",
        }}
        onClick={action}
      >
        {label}
      </button>
    );
  };
  const pair: React.CSSProperties = {
    display: "grid",
    gridTemplateColumns: "repeat(2,minmax(0,1fr))",
    gap: 6,
  };
  function bookmark() {
    try {
      const url = address(draft || state.address);
      if (state.bookmarks.includes(url))
        return s.update({ notice: "Already saved." });
      if (state.bookmarks.length >= 24)
        return s.update({ notice: "Remove a bookmark first." });
      s.save({ bookmarks: [...state.bookmarks, url] });
      s.update({ notice: "Bookmark saved on this Deck." });
    } catch {
      s.update({ notice: "Enter a valid HTTPS address to bookmark." });
    }
  }
  return (
    <Group
      flow-children="vertical"
      onKeyDown={moveFocus}
      style={{
        display: "grid",
        gap: 8,
        padding: 12,
        color: "#f3f9ff",
        fontSize: 14,
      }}
    >
      <div
        style={{
          background: "linear-gradient(120deg,#0d4253,#102538)",
          padding: 14,
          borderRadius: 9,
        }}
      >
        <strong style={{ color: "#70efd5", letterSpacing: 2, fontSize: 11 }}>
          DECKSURF　/　{state.mode.toUpperCase()}
        </strong>
        <div style={{ marginTop: 5, fontSize: 19, fontWeight: 600 }}>
          {active ? new URL(state.address).hostname : "Where to?"}
        </div>
        <small>
          {active ? "Launch address · one live tab" : "Gaming Mode browser"}
        </small>
        {active && (
          <div>
            <small>
              Requested {rectangle(state).slice(2).join(" × ")} · alpha 3
            </small>
          </div>
        )}
      </div>
      {state.notice && (
        <div role="status" style={{ color: "#ffdc99" }}>
          {state.notice}
        </div>
      )}
      {active && (
        <>
          {button(
            state.mode === "pip" ? "Expand browser" : "Picture in picture",
            () => s.toggle(),
            true,
          )}
          {state.mode === "browse" &&
            button("Resume fullscreen", () => s.present())}
          {state.mode === "browse" && (
            <>
              <small>
                {s.controllerStatus} · D-pad ← → links · A select · B back · ↑ ↓
                or right stick scroll · L2/R2 page · L1/R1 zoom · X reset · Y
                PiP
              </small>
              <Group flow-children="horizontal" style={pair}>
                {button("Zoom −", () => s.fromMenu("smaller"))}
                {button("Zoom +", () => s.fromMenu("larger"))}
              </Group>
              <Group flow-children="horizontal" style={pair}>
                {button("Page up", () => s.fromMenu("pageUp"))}
                {button("Page down", () => s.fromMenu("pageDown"))}
              </Group>
              {button("Reset zoom", () => s.fromMenu("reset"))}
            </>
          )}
          <Group flow-children="horizontal" style={pair}>
            {button("Back", () => s.navigate("GoBack"))}
            {button("Forward", () => s.navigate("GoForward"))}
          </Group>
          <Group flow-children="horizontal" style={pair}>
            {button("Reload", () => s.navigate("Reload"))}
            {button("Close tab", () => s.close())}
          </Group>
          {state.mode === "pip" && (
            <>
              {button("Corner · " + corners[state.corner], () =>
                s.save({ corner: (state.corner + 1) % 4 }),
              )}
              <label>
                Width · {state.size}%
                <input
                  aria-label="Width"
                  style={{ width: "100%" }}
                  type="range"
                  min="20"
                  max="45"
                  value={state.size}
                  onChange={(e) => s.save({ size: +e.target.value })}
                />
              </label>
            </>
          )}
          <label>
            Page volume · {state.volume}%
            <input
              aria-label="Volume"
              style={{ width: "100%" }}
              type="range"
              min="0"
              max="100"
              value={state.volume}
              onChange={(e) => s.volume(+e.target.value)}
            />
          </label>
        </>
      )}
      <strong>Quick launch</strong>
      {[0, 2].map((start) => (
        <Group key={start} flow-children="horizontal" style={pair}>
          {sites.slice(start, start + 2).map(([label, url]) => (
            <R.Fragment key={label}>
              {button(label, () => s.open(url), label === "Stremio")}
            </R.Fragment>
          ))}
        </Group>
      ))}
      <input
        aria-label="Web address"
        style={{ padding: 10, borderRadius: 6, minWidth: 0 }}
        placeholder="example.com"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") s.open(draft);
        }}
      />
      <small>
        Steam + X for typing. Opening a page replaces the current tab.
      </small>
      <Group flow-children="horizontal" style={pair}>
        {button("Open", () => s.open(draft))}
        {button("Bookmark", bookmark)}
      </Group>
      <small>
        Bookmarks save the typed or launch address locally. Avoid private links.
      </small>
      {state.bookmarks.map((url) => (
        <Group
          flow-children="horizontal"
          key={url}
          style={{ ...pair, gridTemplateColumns: "minmax(0,1fr) auto" }}
        >
          {button(url.slice(8), () => s.open(url))}
          {button("Remove", () =>
            s.save({ bookmarks: state.bookmarks.filter((u) => u !== url) }),
          )}
        </Group>
      ))}
    </Group>
  );
}

// Steam's composition hook is private and can move between client builds.
function compositionHook() {
  try {
    const hook = DFL.findModuleChild?.((module) => {
      if (!module || typeof module !== "object") return;
      return Object.values(module).find(
        (fn) =>
          typeof fn === "function" &&
          ["Add", "Change", "Remove"].every((verb) =>
            String(fn).includes(verb + "MinimumCompositionStateRequest"),
          ) &&
          !String(fn).includes("m_mapCompositionStateRequests"),
      );
    });
    if (typeof hook === "function") return hook as (level: number) => void;
  } catch {
    /* The browser may still work in the Steam UI. */
  }
}

export default function DeckSurf() {
  const bridge =
    window.__DECKY_SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED_deckyLoaderAPIInit;
  const api = bridge.connect(2, "DeckSurf");
  const session = new Session(api);
  const useComposition = compositionHook();
  function Surface({ pip }: { pip: boolean }) {
    useComposition?.(pip ? 1 : 2);
    return null;
  }
  function Overlay() {
    const state = R.useSyncExternalStore(session.subscribe, session.snapshot);
    return state.mode === "closed" ? null : (
      <Boundary fallback={null}>
        <Surface pip={state.mode === "pip"} />
      </Boundary>
    );
  }
  api.routerHook.addGlobalComponent("DeckSurfSurface", Overlay);
  window.addEventListener("resize", session.layout);
  return {
    name: "DeckSurf",
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        width="1em"
        height="1em"
      >
        <rect x="2" y="4" width="20" height="16" rx="3" />
        <path d="M3 9h18M6 6.5h2" />
        <rect x="12" y="12" width="7" height="5" rx="1" fill="currentColor" />
      </svg>
    ),
    titleView: <strong>DeckSurf</strong>,
    content: (
      <Boundary
        fallback={<div>DeckSurf panel unavailable. Reload the plugin.</div>}
      >
        <Boundary fallback={<Panel session={session} />}>
          <Panel session={session} native />
        </Boundary>
      </Boundary>
    ),
    onDismount() {
      window.removeEventListener("resize", session.layout);
      session.close();
      api.routerHook.removeGlobalComponent("DeckSurfSurface");
    },
  };
}
