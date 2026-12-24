type ReactAPI = typeof import("react");
declare const SP_REACT: ReactAPI;
const React = SP_REACT;
const R = React;
type Preferences = { bookmarks: string[]; corner: number; size: number };
type Mode = "closed" | "pip" | "fullscreen";
type Stream = { key: string; name: string; level: number; muted: boolean };
type MixResult = { streams?: Stream[]; ok?: boolean; error?: string };
const tabLimit = 4;
const sections = ["Page", "Audio", "Layout"] as const;
type State = Preferences & {
  section: (typeof sections)[number];
  draft: string;
  launcher?: "new" | "replace";
  mode: Mode;
  pipZoom: number;
  fullZoom: number;
  zoomStatus: "Connecting" | "Applying" | "Ready" | "Unavailable";
  address: string;
  streams: Stream[] | null;
  game?: Stream;
  mixStatus: string;
  volume: number;
  muted: boolean;
  hidden: boolean;
  notice: string;
};
type AudioReport =
  | { found: false }
  | {
      found: true;
      level: number;
      muted: boolean;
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
type KeyboardRef = { ShowVirtualKeyboard(): void };
type KeyboardManager = {
  KeyboardLocation?: string;
  IsShowingVirtualKeyboard?: {
    Subscribe?(listener: (visible: boolean) => void): { Unsubscribe(): void };
    Value: boolean;
  };
};
type View = {
  m_refKeyboard?: KeyboardRef;
  m_VirtualKeyboardManager?: KeyboardManager;
  GetBrowser(): Browser;
  LoadURL(url: string): void;
  Destroy(): void;
};
type Tab = {
  token: string;
  view: View;
  address: string;
  binding: boolean;
  connected: boolean;
  pipZoom: number;
  fullZoom: number;
};
type Composition = {
  AddMinimumCompositionStateRequest(level: number, owner: string): void;
  RemoveMinimumCompositionStateRequest(level: number, owner: string): void;
};
type Host = {
  VirtualKeyboardManager?: KeyboardManager;
  CreateBrowserView(key: string): View;
  BrowserWindow?: { innerWidth: number; innerHeight: number };
  CompositionStateStore?: Composition;
};
const owner = "DeckySurf.PiP";
const notification = 1; // Steam draws the UI but leaves game input with the game.

type Api = {
  routerHook: {
    addGlobalComponent(key: string, component: () => React.ReactNode): void;
    removeGlobalComponent(key: string): void;
  };
  call(
    method: "player_audio",
    token: string,
    level: number | null,
    mute: boolean | null,
  ): Promise<AudioReport | null>;
  call(
    method: "game_audio",
    key?: string,
    level?: number,
    token?: string,
  ): Promise<MixResult>;
  call(method: "read_preferences"): Promise<Preferences>;
  call(method: string, ...args: unknown[]): Promise<boolean>;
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
  TextField?: React.ComponentType<
    React.InputHTMLAttributes<HTMLInputElement> & { label: string }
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
  ["Google", "https://www.google.com/"],
  ["Stremio", "https://web.stremio.com/"],
  ["YouTube", "https://www.youtube.com/"],
  ["Twitch", "https://www.twitch.tv/"],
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
function area(
  host: Host | undefined,
  panel: boolean,
  keyboard?: KeyboardManager,
) {
  const viewport = host?.BrowserWindow;
  const valid =
    viewport && viewport.innerWidth >= 480 && viewport.innerHeight >= 270;
  const w = valid ? Math.floor(viewport.innerWidth) : 1280;
  // Steam can publish a keyboard-reduced height even after the keyboard has closed.
  const rawHeight = valid ? Math.floor(viewport.innerHeight) : 800;
  const h =
    w === 1280 && rawHeight < 720 && window.screen?.height !== 720
      ? 800
      : w === 1280 && rawHeight < 720
        ? 720
        : rawHeight;
  // A mounted keyboard tree and a short viewport can both outlive dismissal.
  // Reserve space only while Steam reports that the keyboard is showing.
  const typing = keyboard?.IsShowingVirtualKeyboard?.Value === true;
  let inset = typing ? Math.ceil(h / 2) : 0;
  let above = typing && /top|upper/.test(keyboard?.KeyboardLocation ?? "");
  let left = 0,
    right = panel ? Math.min(360, Math.round(w * 0.42)) : 0;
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
      if (typing && tree.id === "virtual keyboard") {
        const root = tree.m_Root?.m_element;
        // The navigation root can cover the entire screen, including the backdrop.
        const grid = root?.querySelector?.('[role="grid"]') ?? root;
        const rect = grid?.getBoundingClientRect?.();
        if (rect && rect.height >= h * 0.2 && rect.height <= h * 0.75) {
          inset = Math.ceil(rect.height);
          if (win.innerHeight === h && rect.top >= 0 && rect.bottom <= h) {
            above = rect.top < h - rect.bottom;
            inset = Math.ceil(above ? rect.bottom : h - rect.top);
          }
        } else if (win.innerHeight >= h * 0.25 && win.innerHeight <= h * 0.7) {
          inset = Math.ceil(win.innerHeight);
        }
      }
    }
  } catch {
    /* Menu trees can disappear during a transition. */
  }
  return { w, h, left, right, inset, above };
}
function rectangle(
  state: State,
  space: ReturnType<typeof area>,
): [number, number, number, number] {
  const { w, h, left, right } = space;
  const room = Math.max(24, w - left - right);
  if (state.mode === "fullscreen")
    return [left, space.above ? space.inset : 0, room, h - space.inset];
  const width = Math.max(
    1,
    Math.min(
      Math.round((w * state.size) / 100),
      room - 24,
      Math.floor(((h - 24) * 16) / 9),
    ),
  );
  const height = Math.round((width * 9) / 16);
  return [
    left + (state.corner % 2 ? room - width - 12 : 12),
    state.corner >= 2 ? h - height - 12 : 12,
    width,
    height,
  ];
}

class Session {
  state: State = {
    mode: "closed",
    draft: "",
    section: "Page",
    pipZoom: 0,
    fullZoom: 100,
    zoomStatus: "Connecting",
    address: "",
    streams: null,
    mixStatus: "",
    volume: 100,
    muted: false,
    hidden: false,
    notice: "",
    bookmarks: [],
    corner: 0,
    size: 32,
  };
  private tabs: Tab[] = [];
  private current?: Tab;
  private get view() {
    return this.current?.view;
  }
  private get token() {
    return this.current?.token ?? "";
  }
  get pages() {
    return this.tabs.map((tab) => {
      const host = new URL(tab.address).hostname;
      return {
        id: tab.token,
        name: host.replace(/^www\./, ""),
        label:
          sites.find(([, url]) => new URL(url).hostname === host)?.[0] ??
          host.replace(/^www\./, ""),
        selected: tab === this.current,
      };
    });
  }
  private audioSeq = 0;
  private audioTimer?: number;
  private scaleKey = "";
  private sequence = 0;
  private sizeTimer?: number;
  private layer = notification;
  get zoom() {
    if (this.state.mode === "fullscreen") return this.state.fullZoom;
    const width = this.bounds()[2];
    return (
      this.state.pipZoom ||
      Math.min(100, Math.max(25, Math.floor((width / 640) * 100)))
    );
  }
  setZoom(percent: number) {
    const value = Math.max(25, Math.min(200, percent));
    this.update(
      this.state.mode === "fullscreen"
        ? { fullZoom: value }
        : { pipZoom: percent === 0 ? 0 : value },
    );
    this.scaleKey = "";
    this.applyScale();
  }
  private applyScale() {
    if (!this.current?.connected) return;
    const [, , width, height] = this.bounds();
    const percent = this.zoom;
    const key = [width, height, percent].join(":");
    if (this.scaleKey === key) return;
    this.scaleKey = key;
    const seq = ++this.sequence;
    const token = this.token;
    window.clearTimeout(this.sizeTimer);
    this.update({ zoomStatus: "Applying" });
    this.sizeTimer = window.setTimeout(async () => {
      let ok = false;
      try {
        ok = await this.api.call("scale_view", token, width, height, percent);
      } catch {}
      if (seq === this.sequence && token === this.token)
        this.update({ zoomStatus: ok ? "Ready" : "Unavailable" });
    }, 65);
  }
  private async bind(tab: Tab) {
    const { view, token } = tab;
    let timer: number | undefined;
    let ok = false;
    try {
      view.LoadURL("about:blank#deckysurf-" + token);
      ok = await Promise.race([
        this.api.call("bind_view", token),
        new Promise<false>((resolve) => {
          timer = window.setTimeout(() => resolve(false), 2400);
        }),
      ]);
    } catch {
    } finally {
      window.clearTimeout(timer);
    }
    if (!this.tabs.includes(tab)) return;
    tab.binding = false;
    tab.connected = ok;
    if (!ok) {
      void this.api.call("release_view", token, false).catch(() => {});
      if (this.current === tab) this.update({ zoomStatus: "Unavailable" });
    }
    try {
      // A quick switch can happen while the DevTools connection is pending.
      view.LoadURL(tab.address);
      if (this.current === tab && !this.state.hidden) {
        this.inputEnabled = undefined;
        this.refresh();
      } else this.park(tab);
    } catch {
      this.closeTab(tab, "Steam could not load this page.");
    }
  }
  // Resizing for the on-screen keyboard must not release the text field's focus.
  private inputEnabled?: boolean;
  private setInput(browser: Browser, enabled: boolean) {
    if (!enabled) {
      try {
        browser.SetFocus?.(false);
      } catch {}
    }
    try {
      browser.SetIgnoreInputEvents?.(!enabled);
    } catch {}
    try {
      browser.SetIgnoreMouseEvents?.(!enabled);
    } catch {}
    try {
      browser.SetAcceptsInput?.(enabled);
    } catch {}
  }
  private park(tab: Tab) {
    const browser = tab.view.GetBrowser();
    browser.SetVisible(false);
    this.setInput(browser, false);
    if (tab === this.current) this.inputEnabled = undefined;
  }
  private keyboardTimer?: number;
  private canType(tab: Tab) {
    return (
      this.current === tab &&
      !this.state.hidden &&
      !this.state.launcher &&
      (this.panelOpen || this.state.mode === "fullscreen")
    );
  }
  // Steam can dismiss its keyboard without moving the caret. Another click
  // on the same field then need not produce a new browser focus event.
  showKeyboard() {
    const tab = this.current;
    if (!tab || !this.canType(tab)) return;
    window.clearTimeout(this.keyboardTimer);
    const manager =
      tab.view.m_VirtualKeyboardManager ?? this.host?.VirtualKeyboardManager;
    const ref = tab.view.m_refKeyboard;
    if (!ref?.ShowVirtualKeyboard) {
      this.update({
        notice:
          "This Steam version has no browser keyboard control. Try STEAM + X.",
      });
      return;
    }
    try {
      tab.view.GetBrowser().SetFocus?.(true);
    } catch {}
    try {
      ref.ShowVirtualKeyboard();
      this.update({ notice: "" });
      this.keyboardTimer = window.setTimeout(() => {
        if (
          this.canType(tab) &&
          manager?.IsShowingVirtualKeyboard?.Value === false
        )
          this.update({
            notice:
              "Steam kept the browser keyboard closed. Select a text field and retry.",
          });
      }, 180);
    } catch {
      this.update({ notice: "Steam could not open the browser keyboard." });
    }
  }
  toggleHidden() {
    if (!this.current) return;
    const hidden = !this.state.hidden;
    this.cancelRetries();
    if (hidden) {
      try {
        this.park(this.current);
      } catch {
        this.update({ notice: "Steam could not hide the video." });
        return;
      }
      this.release();
    } else {
      this.acquire();
    }
    this.update({ hidden, notice: "" });
    if (!hidden) this.refresh();
  }
  switchMode(mode: "pip" | "fullscreen") {
    if (!this.view || this.state.hidden || this.state.mode === mode) return;
    this.release();
    this.layer = mode === "fullscreen" ? 2 : notification;
    this.acquire();
    this.update({ mode });
    this.refresh();
  }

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
    return this.lease
      ? "Native"
      : this.hasFallback
        ? "Fallback"
        : this.state.hidden
          ? "Hidden"
          : "No overlay API";
  }
  panel(open: boolean) {
    this.panelOpen = open;
    if (open && this.state.game && this.mixTimer === undefined)
      void this.mixer(false);
    if (
      open &&
      this.tabs.some((t) => t.connected) &&
      this.audioTimer === undefined
    )
      void this.audio();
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
      store.AddMinimumCompositionStateRequest(this.layer, owner);
      this.lease = store;
    } catch {
      /* Use the global composition component on older Steam clients. */
    }
  }
  private release() {
    const store = this.lease;
    this.lease = undefined;
    try {
      store?.RemoveMinimumCompositionStateRequest(this.layer, owner);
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
    if (!this.view || this.state.hidden) return;
    this.cancelRetries();
    this.layout();
    if (this.view)
      this.retries = [120, 500, 1300].map((ms) =>
        window.setTimeout(this.layout, ms),
      );
  };
  private layout = () => {
    if (!this.view || this.state.hidden) return;
    try {
      const browser = this.view.GetBrowser();
      const bounds = this.bounds();
      browser.SetBounds(...bounds);
      browser.SetVisible(true);
      this.lastRect = bounds.join(",");
      this.applyScale();
      try {
        browser.SetWindowStackingOrder?.(1);
      } catch {}
      const interactive = this.panelOpen || this.state.mode === "fullscreen";
      if (this.inputEnabled !== interactive) {
        this.setInput(browser, interactive);
        this.inputEnabled = interactive;
      }
    } catch {
      if (this.current)
        this.closeTab(this.current, "Steam could not position the browser.");
    }
  };
  private get keyboard() {
    return (
      this.view?.m_VirtualKeyboardManager ?? this.host?.VirtualKeyboardManager
    );
  }
  private bounds() {
    return rectangle(
      this.state,
      area(
        this.host,
        this.panelOpen,
        this.state.mode === "fullscreen" ? this.keyboard : undefined,
      ),
    );
  }
  private keyboardSubscription?: { Unsubscribe(): void };
  private monitor() {
    if (this.watch !== undefined) return;
    this.watch = window.setInterval(() => {
      if (!this.view || this.state.hidden) return;
      const bounds = this.bounds();
      if (this.lastRect !== bounds.join(",")) {
        this.refresh();
        this.update({});
      }
    }, 350);
  }
  private clearLayout() {
    try {
      this.keyboardSubscription?.Unsubscribe();
    } catch {}
    this.keyboardSubscription = undefined;
    window.clearTimeout(this.keyboardTimer);
    this.cancelRetries();
    this.sequence++;
    window.clearTimeout(this.sizeTimer);
    this.scaleKey = "";
    this.lastRect = "";
  }
  private activate(tab: Tab, notice = "", hidden = false) {
    this.clearLayout();
    this.current = tab;
    // Keep observing while the side panel is unmounted. The layout monitor
    // also catches late measurements and clients without subscriptions.
    try {
      this.keyboardSubscription =
        this.keyboard?.IsShowingVirtualKeyboard?.Subscribe?.(() => {
          if (this.current === tab && this.state.mode === "fullscreen")
            this.refresh();
        });
    } catch {}
    this.inputEnabled = undefined;
    if (!hidden) this.acquire();
    this.update({
      mode: this.state.mode === "closed" ? "pip" : this.state.mode,
      address: tab.address,
      hidden,
      launcher: undefined,
      draft: "",
      notice,
      pipZoom: tab.pipZoom,
      fullZoom: tab.fullZoom,
      zoomStatus: tab.binding
        ? "Connecting"
        : tab.connected
          ? "Applying"
          : "Unavailable",
    });
    this.refresh();
    if (this.current) this.monitor();
  }
  private parkCurrent() {
    const tab = this.current;
    if (!tab) return;
    tab.pipZoom = this.state.pipZoom;
    tab.fullZoom = this.state.fullZoom;
    this.park(tab);
  }
  select(token: string) {
    const next = this.tabs.find((tab) => tab.token === token);
    if (!next || next === this.current) return;
    try {
      this.parkCurrent();
    } catch {
      this.update({ notice: "Steam could not switch tabs." });
      return;
    }
    this.activate(next);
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
    const host = DFL.Router?.WindowStore?.GamepadUIMainWindowInstance;
    if (!host?.CreateBrowserView)
      return this.update({
        notice: "Steam BrowserView unavailable on this build.",
      });
    if (this.host && this.host !== host) this.closeAll();
    if (this.current && this.state.launcher !== "new") {
      const tab = this.current;
      try {
        if (!tab.binding) tab.view.LoadURL(url);
        tab.address = url;
        this.acquire();
        this.update({
          address: url,
          launcher: undefined,
          draft: "",
          hidden: false,
          notice: "",
        });
        this.refresh();
      } catch {
        this.update({ notice: "Steam could not open this page." });
      }
      return;
    }
    if (this.tabs.length >= tabLimit)
      return this.update({
        notice: "Four tabs are open. Close a tab to add another.",
      });
    let view: View | undefined;
    let tab: Tab;
    try {
      const bytes = window.crypto.getRandomValues(new Uint8Array(16));
      const token = Array.from(bytes, (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");
      view = host.CreateBrowserView("deckysurf-" + token);
      tab = {
        token,
        view,
        address: url,
        binding: true,
        connected: false,
        pipZoom: 0,
        fullZoom: 100,
      };
      this.parkCurrent();
    } catch {
      try {
        view?.Destroy();
      } catch {}
      this.refresh();
      return this.update({ notice: "Steam could not open another tab." });
    }
    this.host = host;
    this.tabs.push(tab);
    this.activate(tab);
    if (this.tabs.includes(tab)) void this.bind(tab);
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
  private mixTimer?: number;
  private mixSeq = 0;
  async mixer(pick = true) {
    if (this.mixTimer !== undefined) {
      await new Promise((resolve) => window.setTimeout(resolve, 130));
      if (!this.view || this.mixTimer !== undefined) return;
    }
    const seq = ++this.mixSeq;
    const key = this.state.game?.key;
    this.update({ mixStatus: "Reading game audio…", streams: null });
    const result: MixResult = await this.api
      .call("game_audio")
      .catch(() => ({ error: "unavailable" }));
    if (seq !== this.mixSeq) return;
    if (!result?.streams)
      return this.update({
        game: undefined,
        mixStatus: "SteamOS mixer unavailable. Browser volume still works.",
      });
    const game = result.streams.find((x) => x.key === key);
    this.update({
      game,
      streams: pick || !game ? result.streams : null,
      mixStatus: !result.streams.length
        ? "Start game audio, then refresh."
        : key && !game
          ? "Game stream changed. Select it again."
          : "",
    });
  }
  gameVolume(value: number) {
    const game = this.state.game;
    if (!game) return;
    const level = Math.min(100, Math.max(0, Math.round(value)));
    const seq = ++this.mixSeq;
    window.clearTimeout(this.mixTimer);
    this.update({ game: { ...game, level }, mixStatus: "" });
    this.mixTimer = window.setTimeout(async () => {
      this.mixTimer = undefined;
      const result: MixResult = await this.api
        .call("game_audio", game.key, level, this.token)
        .catch(() => ({ error: "unavailable" }));
      if (seq === this.mixSeq && !result?.ok)
        this.update({
          game: undefined,
          streams: null,
          mixStatus:
            result?.error === "gone"
              ? "Game stream changed. Select it again."
              : "Could not set game volume. Refresh the mixer.",
        });
    }, 120);
  }
  dismissMixer() {
    this.mixSeq++;
    window.clearTimeout(this.mixTimer);
    this.mixTimer = undefined;
    this.update({ streams: null, mixStatus: "", game: undefined });
  }
  volume(value: number) {
    const level = Math.min(100, Math.max(0, Math.round(value)));
    this.update({ volume: level });
    window.clearTimeout(this.audioTimer);
    this.audioSeq++;
    const targets = this.tabs.slice();
    this.audioTimer = window.setTimeout(
      () => void this.audio(level, level === 0, targets),
      100,
    );
  }
  toggleMute() {
    const muted = !this.state.muted;
    const level = this.audioTimer !== undefined ? this.state.volume : null;
    void this.audio(!muted && this.state.volume === 0 ? 50 : level, muted);
  }
  async audio(
    level: number | null = null,
    mute: boolean | null = null,
    targets = this.tabs.slice(),
  ) {
    window.clearTimeout(this.audioTimer);
    this.audioTimer = undefined;
    const seq = ++this.audioSeq;
    const reading = level === null && mute === null;
    // Keep controls useful while reading a guide over a background video.
    const reports = await Promise.all(
      targets.map(async (tab) => {
        if (!this.tabs.includes(tab)) return null;
        let report: AudioReport | null = null;
        if (tab.connected) {
          try {
            report = await this.api.call(
              "player_audio",
              tab.token,
              level,
              mute,
            );
          } catch {}
        }
        if (seq !== this.audioSeq || !this.tabs.includes(tab)) return null;
        if (report || reading) return report;
        try {
          const b = tab.view.GetBrowser();
          const run = b.ExecuteJavascript ?? b.RunJavascript;
          if (run) {
            const setLevel =
              level === null ? "" : "m.volume=" + level / 100 + ";";
            run.call(
              b,
              'document.querySelectorAll("video,audio").forEach(m=>{if(!m.paused){' +
                setLevel +
                "m.muted=" +
                Boolean(mute) +
                "}})",
            );
            return "fallback" as const;
          }
        } catch {}
        return null;
      }),
    );
    if (seq !== this.audioSeq || !this.current) return;
    const report = reports.find(
      (r): r is Extract<AudioReport, { found: true }> =>
        !!r && r !== "fallback" && r.found,
    );
    if (report) {
      this.update({
        volume: report.level,
        muted: report.muted || report.level === 0,
        ...(reading ? {} : { notice: "" }),
      });
    } else if (!reading) {
      if (reports.includes("fallback"))
        this.update({
          muted: Boolean(mute),
          volume: level ?? this.state.volume,
          notice: "Player state unavailable. Use the site controls if needed.",
        });
      else
        this.update({
          notice: reports.some(Boolean)
            ? "Start playback before adjusting the audio."
            : "Use the player’s own audio controls.",
        });
    }
  }
  close() {
    if (this.current) this.closeTab(this.current);
  }
  closeAll() {
    // Drop inactive views first so teardown never flashes a background tab.
    for (const tab of [...this.tabs])
      if (tab !== this.current) this.closeTab(tab);
    this.close();
  }
  private closeTab(tab: Tab, notice = "") {
    const index = this.tabs.indexOf(tab);
    if (index < 0) return;
    this.tabs.splice(index, 1);
    void this.api
      .call("release_view", tab.token, true)
      .catch(() => false)
      .then((ok) => {
        if (ok === false && !this.current && !this.state.notice)
          this.update({
            notice: "Could not restore game volume. Check the SteamOS mixer.",
          });
      });
    try {
      tab.view.Destroy();
    } catch {
      notice = "Steam could not close the view. Restart Steam.";
    }
    if (tab !== this.current) {
      this.update({ notice });
      return;
    }
    if (this.tabs.length) {
      this.activate(
        this.tabs[Math.min(index, this.tabs.length - 1)],
        notice,
        this.state.hidden,
      );
      return;
    }
    this.current = undefined;
    this.clearLayout();
    this.dismissMixer();
    this.audioSeq++;
    window.clearTimeout(this.audioTimer);
    this.audioTimer = undefined;
    window.clearInterval(this.watch);
    this.watch = undefined;
    this.release();
    this.layer = notification;
    this.host = undefined;
    this.update({
      mode: "closed",
      section: "Page",
      launcher: undefined,
      draft: "",
      hidden: false,
      muted: false,
      volume: 100,
      address: "",
      notice,
      zoomStatus: "Connecting",
      pipZoom: 0,
      fullZoom: 100,
    });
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
  const { draft } = state;
  const TextField = native && DFL.TextField;
  const Group = (native && DFL.Focusable) || "div";
  const active = state.mode !== "closed";
  const pages = s.pages;
  const number = pages.findIndex((p) => p.selected) + 1;
  const launching = !active || !!state.launcher;
  const banner = R.useRef<HTMLDivElement>(null);
  const wasLaunching = R.useRef(launching);
  // Opening the launcher replaces the focused row. Keep the next D-pad press
  // inside the panel and away from Close tab when returning to a live page.
  R.useLayoutEffect(() => {
    if (wasLaunching.current === launching) return;
    wasLaunching.current = launching;
    const root = banner.current?.parentElement;
    if (!root) return;
    const doc = root.ownerDocument;
    if (doc.activeElement !== doc.body && !root.contains(doc.activeElement))
      return;
    const buttons = Array.from(
      root.querySelectorAll<HTMLElement>("button,[role=button]"),
    );
    const target = launching ? sites[0][0] : "Return to game";
    buttons.find((b) => b.textContent?.trim() === target)?.focus();
  }, [launching]);
  const button = (
    label: string,
    action: () => void,
    primary = false,
    compact = false,
  ) => {
    const DeckButton = native && DFL.DialogButton;
    const common: React.CSSProperties = {
      width: "100%",
      minWidth: 0,
      minHeight: compact ? 34 : 38,
      padding: "6px 4px",
      overflow: "hidden",
      whiteSpace: "nowrap",
      textOverflow: "ellipsis",
      fontSize: compact ? 13 : 14,
      lineHeight: "20px",
      ...(primary
        ? { boxShadow: "inset 0 -3px #66eed0", fontWeight: 700 }
        : {}),
    };
    return DeckButton ? (
      <DeckButton style={common} onClick={action}>
        {label}
      </DeckButton>
    ) : (
      <button
        style={{
          font: "inherit",
          fontWeight: 600,
          background: primary ? "#66eed0" : "#233b50",
          color: primary ? "#052b35" : "white",
          border: 0,
          borderRadius: 6,
          ...common,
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
  // Keep the draft across Quick Access remounts, out of saved preferences.
  const addressProps: React.InputHTMLAttributes<HTMLInputElement> = {
    "aria-label": "Web address",
    placeholder: "example.com",
    value: draft,
    onChange: (e) => s.update({ draft: e.target.value, notice: "" }),
    onKeyDown: (e) => {
      const field = e.target as HTMLInputElement;
      if (
        field.tagName !== "INPUT" ||
        e.key !== "Enter" ||
        e.nativeEvent.isComposing ||
        e.repeat ||
        !field.value.trim()
      )
        return;
      e.preventDefault();
      s.open(field.value);
    },
  };
  function bookmark() {
    try {
      const url = address(
        draft || (state.launcher === "replace" ? state.address : ""),
      );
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
  function launch(mode: "new" | "replace") {
    s.update({ draft: "", launcher: mode, notice: "" });
  }
  const header =
    state.launcher === "new"
      ? "New tab"
      : state.launcher === "replace"
        ? "Replace tab " + number
        : active
          ? pages[number - 1]?.name
          : "Where to?";
  const modeName = state.hidden
    ? "Hidden"
    : state.mode === "pip"
      ? "PiP"
      : "Fullscreen";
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
        ref={banner}
        style={{
          background: "linear-gradient(120deg,#0d4253,#102538)",
          padding: "10px 12px",
          borderRadius: 9,
          minWidth: 0,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 4,
          }}
        >
          <strong
            style={{ color: "#70efd5", letterSpacing: 1.6, fontSize: 11 }}
          >
            DECKYSURF
          </strong>
          <small>
            {active
              ? pages.length > 1
                ? modeName + "  ·  Tab " + number + " of " + pages.length
                : modeName
              : "Gaming Mode"}
          </small>
        </div>
        <div
          style={{
            marginTop: 4,
            fontSize: 18,
            fontWeight: 600,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {header}
        </div>
      </div>
      {state.notice && (
        <div role="status" style={{ color: "#ffdc99" }}>
          {state.notice}
        </div>
      )}
      {launching ? (
        <>
          {active && (
            <>
              {button("Cancel", () => {
                s.update({ launcher: undefined, draft: "", notice: "" });
              })}
              <small>
                {state.launcher === "new"
                  ? "Your current page stays open."
                  : "This will replace " + pages[number - 1]?.name + "."}
              </small>
            </>
          )}
          <strong>Quick launch</strong>
          {[0, 2].map((start) => (
            <Group key={start} flow-children="horizontal" style={pair}>
              {sites.slice(start, start + 2).map(([label, url]) => (
                <R.Fragment key={label}>
                  {button(label, () => s.open(url), label === sites[0][0])}
                </R.Fragment>
              ))}
            </Group>
          ))}
          <div style={{ minWidth: 0 }}>
            {TextField ? (
              <TextField label="Web address" {...addressProps} />
            ) : (
              <input
                {...addressProps}
                style={{
                  padding: 10,
                  borderRadius: 6,
                  width: "100%",
                  boxSizing: "border-box",
                }}
              />
            )}
          </div>
          <small>Select the address, type a website, then choose Open.</small>
          <Group flow-children="horizontal" style={pair}>
            {button("Open", () => s.open(draft))}
            {button("Bookmark", bookmark)}
          </Group>
          <small>Bookmarks stay on this Deck. Avoid private links.</small>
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
        </>
      ) : (
        <>
          <Group flow-children="horizontal" style={pair}>
            {button("Close tab", () => s.close())}
            {button(state.hidden ? "Show video" : "Hide video", () =>
              s.toggleHidden(),
            )}
          </Group>
          <Group flow-children="horizontal" style={pair}>
            {button(state.muted ? "Unmute" : "Mute", () => s.toggleMute())}
            {button(
              "Return to game",
              () => DFL.Navigation?.CloseSideMenus?.(),
              true,
            )}
          </Group>
          {(!state.hidden || pages.length < tabLimit) && (
            <Group
              flow-children="horizontal"
              style={
                !state.hidden && pages.length < tabLimit
                  ? pair
                  : { display: "grid" }
              }
            >
              {!state.hidden &&
                button(
                  state.mode === "pip" ? "Fullscreen" : "Back to PiP",
                  () =>
                    s.switchMode(state.mode === "pip" ? "fullscreen" : "pip"),
                  false,
                  true,
                )}
              {pages.length < tabLimit &&
                button("New tab", () => launch("new"))}
            </Group>
          )}
          {state.mode === "fullscreen" && !state.hidden && (
            <small>Return to game keeps fullscreen on.</small>
          )}
          {pages.length > 1 && (
            <>
              <small style={{ color: "#a9c5d5" }}>
                {pages.length === tabLimit
                  ? "Tabs · close one to add another"
                  : "Switch tab"}
              </small>
              {[0, 2]
                .filter((start) => start < pages.length)
                .map((start) => (
                  <Group key={start} flow-children="horizontal" style={pair}>
                    {pages.slice(start, start + 2).map((page, n) => (
                      <R.Fragment key={page.id}>
                        {button(
                          start + n + 1 + " · " + page.label,
                          () => s.select(page.id),
                          page.selected,
                          true,
                        )}
                      </R.Fragment>
                    ))}
                  </Group>
                ))}
            </>
          )}
          {state.hidden && <small>Show video to return to the page.</small>}
          <Group
            flow-children="horizontal"
            style={{
              ...pair,
              gridTemplateColumns: "repeat(3,minmax(0,1fr))",
              marginTop: 5,
            }}
          >
            {sections.map((section) => (
              <R.Fragment key={section}>
                {button(
                  section,
                  () => s.update({ section, notice: "" }),
                  state.section === section,
                  true,
                )}
              </R.Fragment>
            ))}
          </Group>
          {state.section === "Page" && (
            <>
              {!state.hidden &&
                button("Show keyboard", () => void s.showKeyboard())}
              <Group flow-children="horizontal" style={pair}>
                {button("Back", () => s.navigate("GoBack"))}
                {button("Forward", () => s.navigate("GoForward"))}
              </Group>
              <Group flow-children="horizontal" style={pair}>
                {button("Reload", () => s.navigate("Reload"))}
                {button("Open here", () => launch("replace"))}
              </Group>
              {!state.hidden && (
                <>
                  <strong>
                    {state.zoomStatus === "Unavailable"
                      ? "Zoom unavailable on this tab"
                      : state.zoomStatus === "Connecting"
                        ? "Connecting zoom…"
                        : "Page zoom · " +
                          s.zoom +
                          "%" +
                          (state.zoomStatus === "Applying" ? " …" : "")}
                  </strong>
                  {state.zoomStatus !== "Unavailable" && (
                    <>
                      <Group flow-children="horizontal" style={pair}>
                        {button("Zoom −", () => s.setZoom(s.zoom - 10))}
                        {button("Zoom +", () => s.setZoom(s.zoom + 10))}
                      </Group>
                      <Group flow-children="horizontal" style={pair}>
                        {button("100%", () => s.setZoom(100))}
                        {button(state.mode === "pip" ? "Auto fit" : "75%", () =>
                          s.setZoom(state.mode === "pip" ? 0 : 75),
                        )}
                      </Group>
                    </>
                  )}
                </>
              )}
            </>
          )}
          {state.section === "Audio" && (
            <>
              <label>
                Browser volume · {state.volume}%
                <input
                  aria-label="Volume"
                  style={{
                    width: "100%",
                    margin: "6px 0",
                    accentColor: "#66eed0",
                  }}
                  type="range"
                  min="0"
                  max="100"
                  value={state.volume}
                  onChange={(e) => s.volume(+e.target.value)}
                />
              </label>
              <Group flow-children="horizontal" style={pair}>
                {button("Browser −", () => s.volume(state.volume - 10))}
                {button("Browser +", () => s.volume(state.volume + 10))}
              </Group>
              {state.streams ? (
                <>
                  <strong>Choose your game’s audio</strong>
                  {state.streams.map((stream) => (
                    <R.Fragment key={stream.key}>
                      {button(stream.name, () =>
                        s.update({
                          game: stream,
                          streams: null,
                          mixStatus: "",
                        }),
                      )}
                    </R.Fragment>
                  ))}
                  <Group flow-children="horizontal" style={pair}>
                    {button("Refresh audio", () => void s.mixer())}
                    {button("Cancel", () =>
                      s.update({ streams: null, mixStatus: "" }),
                    )}
                  </Group>
                </>
              ) : state.game ? (
                <>
                  <label>
                    Game volume · {state.game.level}%{" "}
                    {state.game.muted ? "(muted)" : ""}
                    <input
                      aria-label="Game volume"
                      style={{
                        width: "100%",
                        margin: "6px 0",
                        accentColor: "#66eed0",
                      }}
                      type="range"
                      min="0"
                      max="100"
                      value={Math.min(100, state.game.level)}
                      onChange={(e) => s.gameVolume(+e.target.value)}
                    />
                  </label>
                  <Group flow-children="horizontal" style={pair}>
                    {button("Game −", () =>
                      s.gameVolume(state.game!.level - 10),
                    )}
                    {button("Game +", () =>
                      s.gameVolume(state.game!.level + 10),
                    )}
                  </Group>
                  {button(
                    "Change game · " + state.game.name,
                    () => void s.mixer(),
                  )}
                  <small>Closing the last tab restores game volume.</small>
                </>
              ) : (
                button("Choose game audio", () => void s.mixer())
              )}
              {state.mixStatus && (
                <small role="status">{state.mixStatus}</small>
              )}

              {pages.length > 1 && (
                <small>
                  Browser volume and mute apply to players across all tabs.
                </small>
              )}
            </>
          )}
          {state.section === "Layout" && (
            <>
              {state.mode === "fullscreen" && (
                <small>Choose Back to PiP to adjust size and position.</small>
              )}
              {state.mode === "pip" &&
                [0, 2].map((start) => (
                  <Group key={start} flow-children="horizontal" style={pair}>
                    {[start, start + 1].map((c) => (
                      <R.Fragment key={c}>
                        {button(
                          (state.corner === c ? "✓ " : "") + corners[c],
                          () => s.save({ corner: c }),
                        )}
                      </R.Fragment>
                    ))}
                  </Group>
                ))}
              {state.mode === "pip" && (
                <>
                  <label>
                    Width · {state.size}%
                    <input
                      aria-label="Width"
                      style={{
                        width: "100%",
                        margin: "6px 0",
                        accentColor: "#66eed0",
                      }}
                      type="range"
                      min="20"
                      max="45"
                      value={state.size}
                      onChange={(e) => s.save({ size: +e.target.value })}
                    />
                  </label>
                </>
              )}
            </>
          )}
        </>
      )}
      <small style={{ color: "#9eb5c4", fontSize: 11 }}>
        {active ? s.diagnostic + " · " : ""}alpha 20
      </small>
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

export default function DeckySurf() {
  const bridge =
    window.__DECKY_SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED_deckyLoaderAPIInit;
  const api = bridge.connect(2, "DeckySurf");
  const useComposition = compositionHook();
  const session = new Session(api, !!useComposition);
  function Surface({ level }: { level: number }) {
    useComposition?.(level);
    return null;
  }
  function Overlay() {
    const state = R.useSyncExternalStore(session.subscribe, session.snapshot);
    return state.mode === "closed" || state.hidden || session.direct ? null : (
      <Boundary fallback={null}>
        <Surface level={state.mode === "fullscreen" ? 2 : notification} />
      </Boundary>
    );
  }
  api.routerHook.addGlobalComponent("DeckySurfSurface", Overlay);
  window.addEventListener("resize", session.refresh);
  return {
    name: "DeckySurf",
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
    titleView: <strong>DeckySurf</strong>,
    content: (
      <Boundary
        fallback={<div>DeckySurf panel unavailable. Reload the plugin.</div>}
      >
        <Boundary fallback={<Panel session={session} />}>
          <Panel session={session} native />
        </Boundary>
      </Boundary>
    ),
    onDismount() {
      window.removeEventListener("resize", session.refresh);
      session.closeAll();
      api.routerHook.removeGlobalComponent("DeckySurfSurface");
    },
  };
}
