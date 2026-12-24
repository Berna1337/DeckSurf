let player = {
  found: true,
  level: 100,
  muted: true,
  paused: false,
  decoded: false,
  aac: true,
  ac3: false,
  eac3: false,
};
import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import React, { act } from "react";
const dom = new JSDOM('<div id="app"></div>', { url: "https://deck.test" });
const { window } = dom;
Object.assign(globalThis, {
  window,
  document: window.document,
  SP_REACT: React,
  IS_REACT_ACT_ENVIRONMENT: true,
});
Object.assign(window, { innerWidth: 1280, innerHeight: 800 });
const { createRoot } = await import("react-dom/client");
const { default: plugin } = await import("../dist/index.js");
let canZoom = true;
const gameWrites = [];
const closedTabs = [];
let gameStreams = [
  { name: "Game · #4", key: "game4", level: 80, muted: false },
];
const scales = [];
let loads = [],
  inputs = [],
  bounds = [],
  destroyed = 0,
  views = 0,
  overlay,
  writes = [],
  scripts = [];
const requests = [],
  releases = [],
  stacking = [];
const focus = [];
const viewport = { innerWidth: 1280, innerHeight: 800 };
const visibility = [];
const tabs = [];
const liveTabs = () => tabs.filter((tab) => !tab.destroyed);
const boundTab = (token) => tabs.find((tab) => tab.token === token);
let nextBind;
function deferNextBind() {
  let resolve;
  nextBind = new Promise((done) => {
    resolve = done;
  });
  return () => act(async () => resolve(true));
}
function assertActive(expected) {
  assert.ok(liveTabs().includes(expected));
  for (const tab of liveTabs()) {
    assert.equal(tab.visible, tab === expected, "visibility for " + tab.key);
    assert.equal(tab.input, tab === expected, "input for " + tab.key);
  }
}
function createView(key) {
  const tab = {
    key,
    player: liveTabs().length ? { ...player } : player,
    visible: false,
    input: false,
    loads: [],
    scales: [],
    destroyed: false,
  };
  tabs.push(tab);
  views++;
  const browser = {
    SetWindowStackingOrder(level) {
      stacking.push(level);
    },
    SetFocus(value) {
      tab.focused = value;
      focus.push(value);
    },
    SetAcceptsInput(v) {
      assert.equal(this, browser);
      tab.input = v;
      inputs.push(v);
    },
    SetBounds(...args) {
      tab.bounds = args;
      bounds.push(args);
    },
    SetVisible(v) {
      tab.visible = v;
      visibility.push(v);
    },
    ExecuteJavascript(code) {
      scripts.push(code);
    },
  };
  return {
    get m_refKeyboard() {
      return tab.keyboard;
    },
    GetBrowser: () => browser,
    LoadURL: (url) => {
      const prefix = "about:blank#deckysurf-";
      if (url.startsWith(prefix)) tab.token = url.slice(prefix.length);
      else {
        tab.loads.push(url);
        loads.push(url);
      }
    },
    Destroy: () => {
      tab.destroyed = true;
      destroyed++;
    },
  };
}
const store = {
  GamepadUIMainWindowInstance: {
    BrowserWindow: viewport,
    CompositionStateStore: {
      AddMinimumCompositionStateRequest(...args) {
        requests.push(args);
      },
      RemoveMinimumCompositionStateRequest(...args) {
        releases.push(args);
      },
    },
    CreateBrowserView: createView,
  },
};
let dismissals = 0;
globalThis.DFL = {
  Router: { WindowStore: store },
  Navigation: {
    CloseSideMenus() {
      dismissals++;
    },
  },
  Focusable: (props) => React.createElement("div", props),
  TextField: ({ label, ...props }) =>
    React.createElement(
      "label",
      null,
      label,
      React.createElement("input", props),
    ),
  DialogButton: (props) => React.createElement("button", props),
};
window.__DECKY_SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED_deckyLoaderAPIInit =
  {
    connect(version, name) {
      assert.equal(name, "DeckySurf");
      return {
        routerHook: {
          addGlobalComponent: (_, c) => (overlay = c),
          removeGlobalComponent: () => (overlay = null),
        },
        async call(method, prefs, ...args) {
          if (method === "game_audio") {
            if (prefs === undefined) return { streams: gameStreams };
            gameWrites.push([prefs, args[0]]);
            return { ok: true };
          }
          if (method === "player_audio") {
            const media = boundTab(prefs)?.player;
            if (!media?.found) return { found: false };
            if (args[0] !== null) media.level = args[0];
            if (args[1] !== null) media.muted = args[1];
            return { ...media };
          }
          if (method === "bind_view") {
            const result = nextBind ?? canZoom;
            nextBind = undefined;
            return result;
          }
          if (method === "release_view") {
            if (args[0]) closedTabs.push(prefs);
            return true;
          }
          if (method === "scale_view") {
            boundTab(prefs).scales.push(args);
            scales.push(args);
            return true;
          }
          if (method === "read_preferences")
            return { size: 32, corner: 1, bookmarks: [] };
          writes.push(prefs);
        },
      };
    },
  };
const root = createRoot(document.querySelector("#app"));
let app;
async function render(panel = true) {
  await act(async () =>
    root.render(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(overlay),
        panel ? app.content : null,
      ),
    ),
  );
}
function findButton(label) {
  return [...document.querySelectorAll("button")].find((b) =>
    b.textContent.startsWith(label),
  );
}
async function click(label) {
  const button = findButton(label);
  assert.ok(button, label);
  await act(async () => button.click());
}
async function change(label, value) {
  const field = document.querySelector('[aria-label="' + label + '"]');
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value",
    ).set.call(field, value);
    field.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
}
test("quick launch moves by row vertically and column horizontally", async () => {
  app = plugin();
  assert.equal(app.name, "DeckySurf");
  assert.equal(app.titleView.props.children, "DeckySurf");
  await render();
  assert.match(document.body.textContent, /DECKYSURF/);
  document.querySelector("button").focus();
  for (const [key, expected] of [
    ["ArrowDown", "YouTube"],
    ["ArrowRight", "Twitch"],
    ["ArrowUp", "Stremio"],
    ["ArrowLeft", "Google"],
  ]) {
    document.activeElement.dispatchEvent(
      new window.KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
      }),
    );
    assert.equal(document.activeElement.textContent, expected);
    assert.equal(
      document.activeElement.parentElement.getAttribute("flow-children"),
      "horizontal",
    );
  }
});
test("direct PiP survives panel dismissal without releasing the overlay", async () => {
  Object.assign(window, { innerWidth: 1, innerHeight: 1 });
  Object.defineProperty(window, "screen", {
    value: { width: 3840, height: 2160 },
  });
  await click("Stremio");
  assert.equal(loads.at(-1), "https://web.stremio.com/");
  assert.doesNotMatch(
    document.body.textContent,
    /Stremio Service|Retry with transcoding|Restore automatic playback/,
  );
  assert.equal(dismissals, 0);
  assert.match(document.body.textContent, /Native/);
  assert.match(document.body.textContent, /Fullscreen/);
  assert.deepEqual(requests, [[1, "DeckySurf.PiP"]]);
  assert.deepEqual(bounds.at(-1), [498, 12, 410, 231]);
  assert.equal(inputs.at(-1), true);
  await click("Return to game");
  assert.equal(dismissals, 1);
  await render(false);
  assert.deepEqual(bounds.at(-1), [858, 12, 410, 231]);
  assert.equal(inputs.at(-1), false);
  assert.equal(stacking.at(-1), 1);
  assert.equal(releases.length, 0);
  bounds.push([0, 0, 1, 1]);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 200));
  });
  assert.deepEqual(bounds.at(-1), [858, 12, 410, 231]);
  assert.equal(destroyed, 0);
  await render();
});
test("all four corners stay within Steam bounds with and without Quick Access", async () => {
  await click("Layout");
  for (const [w, h] of [
    [1280, 800],
    [960, 600],
    [640, 360],
    [1920, 1080],
  ]) {
    Object.assign(viewport, { innerWidth: w, innerHeight: h });
    await act(async () => window.dispatchEvent(new window.Event("resize")));
    for (const [i, name] of [
      "Top left",
      "Top right",
      "Bottom left",
      "Bottom right",
    ].entries()) {
      await click(name);
      for (const panel of [true, false]) {
        await render(panel);
        const [x, y, width, height] = bounds.at(-1);
        const right = panel ? Math.min(360, Math.round(w * 0.42)) : 0;
        assert.equal(x, i % 2 ? w - right - width - 12 : 12);
        assert.equal(y, i >= 2 ? h - height - 12 : 12);
        assert.ok(
          x >= 0 && y >= 0 && x + width <= w - right && y + height <= h,
        );
        assert.equal(inputs.at(-1), panel);
      }
      await render();
    }
  }
  assert.equal(requests.length, 1);
  assert.equal(views, 1);
  assert.equal(loads.length, 1);
  await change("Width", "40");
  await click("Audio");
  await change("Volume", "60");
  await act(async () => {
    await new Promise((r) => setTimeout(r, 150));
  });
  assert.equal(player.level, 60);
  assert.equal(player.muted, false);
  assert.equal(writes.at(-1).size, 40);
  await click("Close tab");
  assert.equal(destroyed, 1);
  assert.deepEqual(releases, requests);
});
test("fullscreen and PiP retain independent scales on one live page", async () => {
  Object.assign(viewport, { innerWidth: 1280, innerHeight: 800 });
  const settle = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
  await click("Twitch");
  await settle();
  const count = loads.length;
  assert.deepEqual(scales.at(-1), [512, 288, 80]);
  await click("Zoom −");
  await settle();
  assert.deepEqual(scales.at(-1), [512, 288, 70]);
  await click("Fullscreen");
  await settle();
  assert.deepEqual(bounds.at(-1), [0, 0, 920, 800]);
  assert.deepEqual(scales.at(-1), [920, 800, 100]);
  await click("75%");
  const previous = dismissals;
  await click("Return to game");
  assert.equal(dismissals, previous + 1);
  assert.equal(requests.at(-1)[0], 2);
  await render(false);
  await settle();
  assert.deepEqual(bounds.at(-1), [0, 0, 1280, 800]);
  assert.deepEqual(scales.at(-1), [1280, 800, 75]);
  assert.equal(inputs.at(-1), true);
  await render();
  await click("Zoom +");
  await settle();
  assert.deepEqual(scales.at(-1), [920, 800, 85]);
  await click("Back to PiP");
  await settle();
  assert.deepEqual(scales.at(-1), [512, 288, 70]);
  await click("Auto fit");
  await settle();
  assert.deepEqual(scales.at(-1), [512, 288, 80]);
  assert.equal(loads.length, count);
  await click("Close tab");
  assert.deepEqual(releases, requests);
});
test("fullscreen follows the live keyboard across sidebar dismissal and restores its height", async () => {
  const host = store.GamepadUIMainWindowInstance;
  let listener;
  const visibility = {
    Value: false,
    Subscribe(fn) {
      listener = fn;
      return {
        Unsubscribe() {
          listener = undefined;
        },
      };
    },
  };
  host.VirtualKeyboardManager = { IsShowingVirtualKeyboard: visibility };
  const show = async (value) =>
    act(async () => {
      visibility.Value = value;
      listener(value);
    });
  await click("Google");
  await click("Fullscreen");
  const tab = tabs.at(-1);
  tab.keyboard = {
    ShowVirtualKeyboard() {
      visibility.Value = true;
      listener(true);
    },
  };
  await click("Show keyboard");
  assert.deepEqual(tab.bounds, [0, 0, 920, 400]);
  const count = focus.length;
  let top = 420;
  const root = {
    ownerDocument: {
      hidden: false,
      defaultView: { innerHeight: 800, innerWidth: 1280 },
    },
    querySelector: (selector) =>
      selector === '[role="grid"]'
        ? {
            getBoundingClientRect: () => ({
              height: 380,
              top,
              bottom: top + 380,
            }),
          }
        : null,
  };
  DFL.getGamepadNavigationTrees = () => [
    { id: "virtual keyboard", m_Root: { m_element: root } },
  ];
  await render(false);
  await settle();
  assert.deepEqual(tab.bounds, [0, 0, 1280, 420]);
  assert.deepEqual(scales.at(-1), [1280, 420, 100]);
  viewport.innerHeight = 420;
  await show(false);
  assert.deepEqual(tab.bounds, [0, 0, 1280, 800]);
  await show(true);
  assert.deepEqual(tab.bounds, [0, 0, 1280, 420]);
  viewport.innerHeight = 800;
  top = 0;
  await act(async () => window.dispatchEvent(new window.Event("resize")));
  assert.deepEqual(tab.bounds, [0, 380, 1280, 420]);
  await show(false);
  assert.deepEqual(tab.bounds, [0, 0, 1280, 800]);
  assert.equal(focus.length, count);
  await render();
  await click("Back to PiP");
  const pip = tab.bounds;
  await show(true);
  assert.deepEqual(tab.bounds, pip);
  await click("Close tab");
  assert.equal(listener, undefined);
  delete host.VirtualKeyboardManager;
  delete DFL.getGamepadNavigationTrees;
});
test("stale keyboard tree never reserves a bottom strip", async () => {
  DFL.getGamepadNavigationTrees = () => [
    {
      id: "virtual keyboard",
      m_Root: {
        m_element: {
          ownerDocument: { hidden: false, defaultView: { innerHeight: 300 } },
        },
      },
    },
  ];
  await click("Stremio");
  await click("Fullscreen");
  await render(false);
  for (const height of [800, 500, 400]) {
    viewport.innerHeight = height;
    await act(async () => window.dispatchEvent(new window.Event("resize")));
    assert.deepEqual(bounds.at(-1), [0, 0, 1280, 800]);
  }
  await render();
  await click("Back to PiP");
  await click("Layout");
  for (const position of ["Bottom left", "Bottom right"]) {
    await click(position);
    await render(false);
    const [, y, , height] = bounds.at(-1);
    assert.equal(y + height, 788);
    await render();
  }
  viewport.innerHeight = 800;
  delete DFL.getGamepadNavigationTrees;
  await click("Close tab");
});
test("top controls toggle mute independently of volume", async () => {
  player = { found: true, level: 37, muted: false };
  await click("Stremio");
  assert.doesNotMatch(document.body.textContent, /Check audio/);
  assert.equal(document.querySelector("button").textContent, "Close tab");
  await click("Mute");
  assert.equal(player.muted, true);
  assert.equal(player.level, 37);
  await click("Unmute");
  assert.equal(player.muted, false);
  assert.equal(player.level, 37);
  await click("Close tab");
});
test("hidden video stays hidden through resize and menu dismissal, then restores the same view", async () => {
  await click("YouTube");
  const count = loads.length,
    original = views;
  for (const full of [false, true]) {
    if (full) await click("Fullscreen");
    const layer = full ? 2 : 1;
    const saved = bounds.at(-1);
    await click("Hide video");
    assert.equal(visibility.at(-1), false);
    assert.equal(inputs.at(-1), false);
    assert.equal(releases.at(-1)[0], layer);
    assert.equal(player.muted, false);
    await click("Mute");
    assert.equal(player.muted, true);
    await click("Return to game");
    await render(false);
    window.dispatchEvent(new window.Event("resize"));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 400));
    });
    await render();
    assert.equal(visibility.at(-1), false);
    await click("Unmute");
    await click("Show video");
    assert.equal(visibility.at(-1), true);
    assert.deepEqual(bounds.at(-1), saved);
    assert.equal(requests.at(-1)[0], layer);
    assert.equal(views, original);
    assert.equal(loads.length, count);
  }
  await click("Hide video");
  await click("Close tab");
  assert.equal(destroyed, views);
  assert.deepEqual(releases, requests);
});
test("no zoom service still loads the site and reports unavailable", async () => {
  canZoom = false;
  await click("YouTube");
  assert.match(document.body.textContent, /Zoom unavailable/);
  assert.equal(loads.at(-1), "https://www.youtube.com/");
  await click("Close tab");
  canZoom = true;
});
test("native address field keeps a draft across Quick Access and supports Open and Enter", async () => {
  const field = () => document.querySelector('[aria-label="Web address"]');
  assert.equal(field().parentElement.textContent, "Web address");
  findButton("YouTube").focus();
  document.activeElement.dispatchEvent(
    new window.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
  );
  assert.equal(document.activeElement, field());
  await change("Web address", "guide.example.org/path?q=1");
  await render(false);
  await render();
  assert.equal(field().value, "guide.example.org/path?q=1");
  await click("Open");
  assert.equal(loads.at(-1), "https://guide.example.org/path?q=1");
  const original = tabs.at(-1);
  await click("Open here");
  assert.equal(field().value, "");
  await change("Web address", "other.example.org");
  await act(async () =>
    field().dispatchEvent(
      new window.KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  assert.equal(tabs.at(-1), original);
  assert.equal(original.loads.at(-1), "https://other.example.org/");
  await click("New tab");
  await change("Web address", "unfinished");
  await click("Cancel");
  await click("New tab");
  assert.equal(field().value, "");
  await click("Cancel");
  await click("Close tab");
});
test("address entry falls back when Steam lacks the native field", async () => {
  const textField = DFL.TextField;
  delete DFL.TextField;
  await render(false);
  await render();
  await change("Web address", "example.net");
  await click("Open");
  assert.equal(loads.at(-1), "https://example.net/");
  DFL.TextField = textField;
  await click("Close tab");
});
test("rejects invalid URLs and stores only deliberate bookmarks", async () => {
  const count = loads.length;
  for (const raw of [
    "http://example.org",
    "file:///tmp/x",
    "javascript:alert(1)",
    "https://user:pass@example.org",
  ]) {
    await change("Web address", raw);
    await click("Open");
    assert.equal(loads.length, count);
  }
  await change("Web address", "example.org");
  await click("Open");
  assert.equal(loads.at(-1), "https://example.org/");
  assert.deepEqual(writes.at(-1).bookmarks, []);
  await click("Open here");
  await change("Web address", "example.org");
  await click("Bookmark");
  assert.deepEqual(writes.at(-1).bookmarks, ["https://example.org/"]);
  await click("Remove");
  assert.deepEqual(writes.at(-1).bookmarks, []);
  await click("Cancel");
  await click("Close tab");
});
test("missing composition API is visible and does not prevent navigation", async () => {
  const host = store.GamepadUIMainWindowInstance;
  const original = host.CompositionStateStore;
  delete host.CompositionStateStore;
  await click("YouTube");
  assert.match(document.body.textContent, /No overlay API/);
  await click("Close tab");
  host.CompositionStateStore = original;
});
test("game and browser levels stay independent, including while hidden", async () => {
  await click("YouTube");
  await click("Audio");
  await click("Choose game audio");
  await click("Game · #4");
  assert.deepEqual(gameWrites, []);
  const closes = closedTabs.length;
  const before = player.level;
  await click("Game −");
  await click("Game −");
  await act(async () => new Promise((r) => setTimeout(r, 160)));
  assert.deepEqual(gameWrites, [["game4", 60]]);
  assert.equal(player.level, before);
  await click("Hide video");
  await change("Volume", "45");
  await click("Browser +");
  await act(async () => new Promise((r) => setTimeout(r, 160)));
  assert.equal(player.level, 55);
  assert.equal(gameWrites.length, 1);
  await change("Game volume", "33");
  await act(async () => new Promise((r) => setTimeout(r, 160)));
  assert.deepEqual(gameWrites.at(-1), ["game4", 33]);
  await render(false);
  gameStreams = [];
  await render(true);
  assert.match(document.body.textContent, /Start game audio/);
  assert.equal(document.querySelector('[aria-label="Game volume"]'), null);
  assert.equal(closedTabs.length, closes);
  await click("Close tab");
  assert.equal(closedTabs.length, closes + 1);
});
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 175));
  });
test("four distinct tabs preserve zoom and pages with a single interactive view", async () => {
  const count = closedTabs.length;
  await click("YouTube");
  await click("Fullscreen");
  await click("75%");
  await settle();
  const first = tabs.at(-1);
  assertActive(first);
  assert.equal(first.scales.at(-1)[2], 75);
  await click("New tab");
  await click("Cancel");
  assertActive(first);
  assert.equal(liveTabs().length, 1);
  await click("New tab");
  await change("Web address", "file:///etc/hosts");
  await click("Open");
  assert.equal(liveTabs().length, 1);
  await change("Web address", "guide.example.org");
  await click("Open");
  const guide = tabs.at(-1);
  assertActive(guide);
  await click("Zoom +");
  await settle();
  assert.equal(guide.scales.at(-1)[2], 110);
  assert.deepEqual(guide.bounds, [0, 0, 920, 800]);
  for (const name of ["Twitch", "Google"]) {
    await click("New tab");
    await click(name);
    assertActive(tabs.at(-1));
  }
  assert.equal(loads.at(-1), "https://www.google.com/");
  const all = liveTabs();
  assert.equal(all.length, 4);
  assert.equal(new Set(all.map((tab) => tab.key)).size, 4);
  assert.equal(new Set(all.map((tab) => tab.token)).size, 4);
  assert.ok(!findButton("New tab"));
  const loadsBefore = loads.length;
  await click("1 · ");
  await settle();
  assertActive(first);
  assert.equal(first.scales.at(-1)[2], 75);
  assert.match(document.body.textContent, /Page zoom · 75%/);
  await click("2 · ");
  await settle();
  assertActive(guide);
  assert.equal(guide.scales.at(-1)[2], 110);
  assert.match(document.body.textContent, /110%/);
  assert.equal(loads.length, loadsBefore);
  assert.equal(closedTabs.length, count);
  await click("Open here");
  await click("Stremio");
  assert.deepEqual(guide.loads, [
    "https://guide.example.org/",
    "https://web.stremio.com/",
  ]);
  assert.equal(liveTabs().length, 4);
  await click("Close tab");
  assert.equal(guide.destroyed, true);
  assert.equal(liveTabs().length, 3);
  assert.ok(findButton("New tab"));
  assert.equal(closedTabs.at(-1), guide.token);
  const neighbor = liveTabs().find((tab) => tab.visible);
  assert.ok(neighbor === first || neighbor === all[2]);
  assertActive(neighbor);
  for (let i = 0; i < 3; i++) await click("Close tab");
  assert.equal(liveTabs().length, 0);
  assert.equal(closedTabs.length, count + 4);
  assert.deepEqual(releases, requests);
});
test("guide leaves game mix intact and shares controls with hidden media", async () => {
  gameStreams = [{ name: "Game · #4", key: "game4", level: 80, muted: false }];
  player = { found: true, level: 65, muted: false };
  await click("YouTube");
  const video = tabs.at(-1);
  await click("Audio");
  await click("Choose game audio");
  await click("Game · #4");
  await change("Game volume", "36");
  await settle();
  const writesBefore = gameWrites.length;
  const closes = closedTabs.length;
  await click("New tab");
  await change("Web address", "guide.example.org");
  await click("Open");
  const guide = tabs.at(-1);
  guide.player = { found: false };
  assertActive(guide);
  assert.equal(
    document.querySelector('[aria-label="Game volume"]').value,
    "36",
  );
  await change("Volume", "40");
  await settle();
  assert.equal(video.player.level, 40);
  await click("Mute");
  assert.equal(video.player.muted, true);
  await click("Unmute");
  assert.equal(video.player.muted, false);
  guide.player = { found: true, level: 70, muted: false };
  await click("Mute");
  assert.equal(guide.player.muted, true);
  assert.equal(video.player.muted, true);
  await click("Unmute");
  assert.equal(closedTabs.length, closes);
  await click("Close tab");
  assertActive(video);
  assert.equal(closedTabs.length, closes + 1);
  assert.equal(closedTabs.at(-1), guide.token);
  assert.equal(
    document.querySelector('[aria-label="Game volume"]').value,
    "36",
  );
  assert.equal(gameWrites.length, writesBefore);
  await click("Close tab");
  assert.equal(closedTabs.at(-1), video.token);
});
test("controller focus follows the launcher and tab rows without changing the mode", async () => {
  function arrow(key, label) {
    document.activeElement.dispatchEvent(
      new window.KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
      }),
    );
    assert.equal(document.activeElement, findButton(label));
  }
  await click("Twitch");
  assert.equal(document.activeElement, findButton("Return to game"));
  arrow("ArrowDown", "New tab");
  await click("New tab");
  assert.equal(document.activeElement, findButton("Google"));
  arrow("ArrowDown", "YouTube");
  await click("YouTube");
  arrow("ArrowDown", "New tab");
  arrow("ArrowDown", "2 · YouTube");
  arrow("ArrowLeft", "1 · Twitch");
  await click("1 · Twitch");
  arrow("ArrowDown", "Page");
  arrow("ArrowRight", "Audio");
  arrow("ArrowRight", "Layout");
  await click("Close tab");
  await click("Close tab");
});
test("a failed new view leaves the current page and its playback intact", async () => {
  await click("Twitch");
  const original = tabs.at(-1);
  const host = store.GamepadUIMainWindowInstance;
  const previous = host.CreateBrowserView;
  const closes = closedTabs.length;
  await click("New tab");
  host.CreateBrowserView = () => {
    throw new Error("view creation failed");
  };
  try {
    await click("YouTube");
    assert.match(document.body.textContent, /could not open/i);
    assert.equal(closedTabs.length, closes);
    assert.equal(liveTabs().length, 1);
    assertActive(original);
  } finally {
    host.CreateBrowserView = previous;
  }
  await click("Cancel");
  await click("Close tab");
});
test("a late browser connection loads only its own tab and never revives a closed view", async () => {
  const ready = deferNextBind();
  await click("Twitch");
  const slow = tabs.at(-1);
  await click("New tab");
  await click("YouTube");
  const current = tabs.at(-1);
  await ready();
  assertActive(current);
  assert.deepEqual(slow.loads, ["https://www.twitch.tv/"]);
  assert.deepEqual(current.loads, ["https://www.youtube.com/"]);
  const closedReady = deferNextBind();
  await click("New tab");
  await click("Google");
  const closed = tabs.at(-1);
  await click("Close tab");
  await closedReady();
  assert.equal(closed.destroyed, true);
  assert.deepEqual(closed.loads, []);
  assertActive(current);
  await click("Close tab");
  assertActive(slow);
  await click("Close tab");
});
test("keyboard can be requested repeatedly without a resize or retry clearing browser focus", async () => {
  assert.doesNotMatch(document.body.textContent, /Check for updates/);
  await click("Google");
  const tab = tabs.at(-1);
  let opens = 0;
  tab.keyboard = {
    ShowVirtualKeyboard() {
      opens++;
    },
  };
  await click("Show keyboard");
  assert.equal(tab.focused, true);
  const count = focus.length;
  for (const height of [420, 800, 420, 800]) {
    viewport.innerHeight = height;
    await act(async () => window.dispatchEvent(new window.Event("resize")));
  }
  await settle();
  assert.equal(focus.length, count);
  await click("Show keyboard");
  await click("Fullscreen");
  await render(false);
  assert.equal(tab.focused, true);
  await render();
  await click("Show keyboard");
  assert.equal(opens, 3);
  await click("Back to PiP");
  await render(false);
  assert.equal(tab.focused, false);
  assert.equal(tab.input, false);
  await render();
  await click("Show keyboard");
  await click("New tab");
  await click("Twitch");
  assert.equal(tab.focused, false);
  let other = 0;
  tabs.at(-1).keyboard = {
    ShowVirtualKeyboard() {
      other++;
    },
  };
  await click("Show keyboard");
  assert.equal(other, 1);
  assert.equal(opens, 4);
  assert.equal(tabs.at(-1).focused, true);
  await click("Hide video");
  assert.equal(tabs.at(-1).focused, false);
  assert.ok(!findButton("Show keyboard"));
  await click("Show video");
  assert.equal(tabs.at(-1).input, true);
  delete tabs.at(-1).keyboard;
  await click("Show keyboard");
  assert.match(document.body.textContent, /STEAM \+ X/);
  await click("Close tab");
  await click("Close tab");
});
test("missing Steam view reports failure and dismount cleans up", async () => {
  DFL.Router.WindowStore = {};
  await click("Stremio");
  assert.match(document.body.textContent, /BrowserView unavailable/);
  DFL.Router.WindowStore = store;
  await click("Stremio");
  await click("New tab");
  await click("Google");
  await click("New tab");
  await click("Twitch");
  const tokens = liveTabs().map((tab) => tab.token);
  const count = closedTabs.length;
  await act(async () => root.unmount());
  app.onDismount();
  assert.equal(overlay, null);
  assert.deepEqual(closedTabs.slice(count).sort(), tokens.sort());
  assert.equal(liveTabs().length, 0);
  assert.equal(destroyed, views);
  assert.deepEqual(releases, requests);
  window.close();
});
