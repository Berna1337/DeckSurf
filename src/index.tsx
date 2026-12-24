type ReactAPI = typeof import("react");
declare const SP_REACT: ReactAPI;
const React = SP_REACT;
const R = React;
type Preferences = { bookmarks: string[]; corner: number; size: number };
type Mode = "closed" | "pip";
type State = Preferences & {
  mode: Mode;
  address: string;
  volume: number;
  notice: string;
};
type Browser = {
  SetWindowStackingOrder?(order: number): void;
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
type Composition = {
  AddMinimumCompositionStateRequest(level: number, owner: string): void;
  RemoveMinimumCompositionStateRequest(level: number, owner: string): void;
};
type Host = {
  CreateBrowserView(key: string): View;
  BrowserWindow?: { innerWidth: number; innerHeight: number };
  CompositionStateStore?: Composition;
};
const owner = "DeckSurf.PiP";
const notification = 1; // Steam draws the UI but leaves game input with the game.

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

// SetBounds uses the main Steam window's logical pixels. The loader's window
// may be tiny and window.screen may describe a much larger desktop.
function area(host: Host | undefined, panel: boolean) {
  const viewport = host?.BrowserWindow;
  const valid =
    viewport && viewport.innerWidth >= 480 && viewport.innerHeight >= 270;
  const w = valid ? Math.floor(viewport.innerWidth) : 1280;
  const h = valid ? Math.floor(viewport.innerHeight) : 800;
  let left = 0,
    right = panel ? Math.min(360, Math.round(w * 0.42)) : 0,
    bottom = 0;
  try {
    for (const tree of DFL.getGamepadNavigationTrees?.() ?? []) {
      const doc = tree.m_Root?.m_element?.ownerDocument;
      const win = doc?.defaultView;
      if (!win || doc?.hidden) continue;
      if (
        tree.id === "QuickAccess-NA" &&
        win.innerWidth > 100 &&
        win.innerWidth < w * 0.6
      )
        right = win.innerWidth;
      if (
        tree.id === "MainNavMenuContainer" &&
        win.innerWidth > 100 &&
        win.innerWidth < w * 0.6
      )
        left = win.innerWidth;
      if (tree.id === "virtual keyboard")
        bottom = Math.min(300, Math.round(h * 0.45));
    }
  } catch {
    /* Menu trees can disappear during a transition. */
  }
  return { w, h, left, right, bottom };
}
function rectangle(
  state: State,
  space: ReturnType<typeof area>,
): [number, number, number, number] {
  const { w, h, left, right, bottom } = space;
  const room = Math.max(24, w - left - right);
  const width = Math.max(
    1,
    Math.min(
      Math.round((w * state.size) / 100),
      room - 24,
      Math.floor(((h - bottom - 24) * 16) / 9),
    ),
  );
  const height = Math.round((width * 9) / 16);
  return [
    left + (state.corner % 2 ? room - width - 12 : 12),
    state.corner >= 2 ? h - bottom - height - 12 : 12,
    width,
    height,
  ];
}

class Session {
  state: State = {
    mode: "closed",
    address: "",
    volume: 100,
    notice: "",
    bookmarks: [],
    corner: 0,
    size: 32,
  };
  private view?: View;
  private host?: Host;
  private lease?: Composition;
  private panelOpen = false;
  private watch?: number;
  private lastRect = "";
  private retries: number[] = [];
  get direct() {
    return !!this.lease;
  }
  get diagnostic() {
    const space = area(this.host, this.panelOpen);
    const [x, y, w, h] = rectangle(this.state, space);
    return (
      (this.lease
        ? "Native"
        : this.hasFallback
          ? "Fallback"
          : "No overlay API") +
      " · " +
      space.w +
      "×" +
      space.h +
      " · " +
      w +
      "×" +
      h +
      " @ " +
      x +
      "," +
      y
    );
  }
  panel(open: boolean) {
    this.panelOpen = open;
    this.refresh();
  }
  private acquire() {
    if (this.lease) return;
    const store = this.host?.CompositionStateStore;
    if (
      !store?.AddMinimumCompositionStateRequest ||
      !store.RemoveMinimumCompositionStateRequest
    )
      return;
    try {
      store.AddMinimumCompositionStateRequest(notification, owner);
      this.lease = store;
    } catch {
      /* Use the global composition component on older Steam clients. */
    }
  }
  private release() {
    const store = this.lease;
    this.lease = undefined;
    try {
      store?.RemoveMinimumCompositionStateRequest(notification, owner);
    } catch {
      /* Steam window was destroyed. */
    }
  }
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
  constructor(
    private api: Api,
    private hasFallback: boolean,
  ) {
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
    this.refresh();
  }
  private cancelRetries() {
    this.retries.forEach((id) => window.clearTimeout(id));
    this.retries = [];
  }
  refresh = () => {
    if (!this.view) return;
    this.cancelRetries();
    this.layout();
    if (this.view)
      this.retries = [120, 500, 1300].map((ms) =>
        window.setTimeout(this.layout, ms),
      );
  };
  private layout = () => {
    if (!this.view) return;
    try {
      const browser = this.view.GetBrowser();
      const bounds = rectangle(this.state, area(this.host, this.panelOpen));
      browser.SetBounds(...bounds);
      browser.SetVisible(true);
      this.lastRect = bounds.join(",");
      try {
        browser.SetWindowStackingOrder?.(1);
      } catch {}
      try {
        browser.SetFocus?.(false);
        browser.SetIgnoreInputEvents?.(!this.panelOpen);
        browser.SetIgnoreMouseEvents?.(!this.panelOpen);
        browser.SetAcceptsInput?.(this.panelOpen);
      } catch {
        /* Older clients expose only some input methods. */
      }
    } catch {
      this.close("Steam could not position the browser.");
    }
  };
  private monitor() {
    if (this.watch !== undefined) return;
    this.watch = window.setInterval(() => {
      if (!this.view) return;
      const bounds = rectangle(this.state, area(this.host, this.panelOpen));
      if (this.lastRect !== bounds.join(",")) {
        this.refresh();
        this.update({});
      }
    }, 350);
  }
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
      if (this.host && this.host !== host) this.close();
      this.host = host;
      this.acquire();
      this.view ??= host.CreateBrowserView("decksurf-main");
      this.view.LoadURL(url);
      this.update({ mode: "pip", address: url, notice: "", volume: 100 });
      this.refresh();
      if (this.view) this.monitor();
    } catch {
      this.close("Steam could not open this page.");
    }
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
    window.clearInterval(this.watch);
    this.watch = undefined;
    this.release();
    this.host = undefined;
    this.lastRect = "";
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
            <small>{s.diagnostic} · alpha 4</small>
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
            "Return to game",
            () => {
              DFL.Navigation?.CloseSideMenus?.();
            },
            true,
          )}
          <small>
            Use touch while this panel is open. Close the menu to play.
          </small>
          {[0, 2].map((start) => (
            <Group key={start} flow-children="horizontal" style={pair}>
              {[start, start + 1].map((c) => (
                <R.Fragment key={c}>
                  {button((state.corner === c ? "✓ " : "") + corners[c], () =>
                    s.save({ corner: c }),
                  )}
                </R.Fragment>
              ))}
            </Group>
          ))}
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
  const useComposition = compositionHook();
  const session = new Session(api, !!useComposition);
  function Surface() {
    useComposition?.(notification);
    return null;
  }
  function Overlay() {
    const state = R.useSyncExternalStore(session.subscribe, session.snapshot);
    return state.mode === "closed" || session.direct ? null : (
      <Boundary fallback={null}>
        <Surface />
      </Boundary>
    );
  }
  api.routerHook.addGlobalComponent("DeckSurfSurface", Overlay);
  window.addEventListener("resize", session.refresh);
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
      window.removeEventListener("resize", session.refresh);
      session.close();
      api.routerHook.removeGlobalComponent("DeckSurfSurface");
    },
  };
}
