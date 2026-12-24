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
const stremioCalls = [];
let startResult = "online";
let canZoom = true;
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
const browser = {
  SetWindowStackingOrder(level) {
    stacking.push(level);
  },
  SetFocus(value) {
    focus.push(value);
  },
  SetAcceptsInput(v) {
    assert.equal(this, browser);
    inputs.push(v);
  },
  SetBounds(...args) {
    bounds.push(args);
  },
  SetVisible(v) {
    visibility.push(v);
  },
  ExecuteJavascript(code) {
    scripts.push(code);
  },
};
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
    CreateBrowserView() {
      views++;
      return {
        GetBrowser: () => browser,
        LoadURL: (url) => {
          if (!url.startsWith("about:blank#decksurf-")) loads.push(url);
        },
        Destroy: () => destroyed++,
      };
    },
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
  DialogButton: (props) => React.createElement("button", props),
};
window.__DECKY_SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED_deckyLoaderAPIInit =
  {
    connect(version, name) {
      assert.equal(name, "DeckSurf");
      return {
        routerHook: {
          addGlobalComponent: (_, c) => (overlay = c),
          removeGlobalComponent: () => (overlay = null),
        },
        async call(method, prefs, ...args) {
          if (method === "stremio") {
            stremioCalls.push(args[0]);
            return { start: startResult, force: "requested", auto: "restored" }[
              args[0]
            ];
          }
          if (method === "player_audio") {
            if (args[0] !== null) player.level = args[0];
            if (args[1] !== null) player.muted = args[1];
            return player;
          }
          if (method === "bind_view") return canZoom;
          if (method === "release_view") return true;
          if (method === "scale_view") {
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
async function click(label) {
  const button = [...document.querySelectorAll("button")].find((b) =>
    b.textContent.startsWith(label),
  );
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
  await render();
  document.querySelector("button").focus();
  for (const [key, expected] of [
    ["ArrowDown", "Twitch"],
    ["ArrowRight", "Plex"],
    ["ArrowUp", "YouTube"],
    ["ArrowLeft", "Stremio"],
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
  assert.equal(dismissals, 0);
  assert.match(document.body.textContent, /Native/);
  assert.match(document.body.textContent, /Expand to fullscreen/);
  assert.deepEqual(requests, [[1, "DeckSurf.PiP"]]);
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
  await click("Expand to fullscreen");
  await settle();
  assert.deepEqual(bounds.at(-1), [0, 0, 920, 800]);
  assert.deepEqual(scales.at(-1), [920, 800, 100]);
  await click("75%");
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
  await click("Expand to fullscreen");
  await render(false);
  for (const height of [800, 500, 400]) {
    viewport.innerHeight = height;
    await act(async () => window.dispatchEvent(new window.Event("resize")));
    assert.deepEqual(bounds.at(-1), [0, 0, 1280, 800]);
  }
  await render();
  await click("Back to PiP");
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
    if (full) await click("Expand to fullscreen");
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
  await click("Bookmark");
  assert.deepEqual(writes.at(-1).bookmarks, ["https://example.org/"]);
  await click("Remove");
  assert.deepEqual(writes.at(-1).bookmarks, []);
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
test("Stremio controls are opt-in and keep the live view", async () => {
  await click("YouTube");
  assert.doesNotMatch(document.body.textContent, /Retry with transcoding/);
  await click("Close tab");
  await click("Stremio");
  const count = loads.length;
  assert.deepEqual(stremioCalls, []);
  await click("Start Stremio Service");
  await click("Retry with transcoding");
  assert.match(document.body.textContent, /Transcoding requested/);
  await click("Restore automatic playback");
  assert.deepEqual(stremioCalls, ["start", "force", "auto"]);
  assert.equal(loads.length, count);
  await click("Close tab");
});

import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
test("player flag stays on Stremio and preserves encoded routes", () => {
  const script = readFileSync("main.py", "utf8")
    .split('_STREMIO = r"""')[1]
    .split('"""')[0];
  const route = "#/player/a%3Fb%26c%2F?x=%2B&x=a%20b";
  const location = {
    hash: route,
    origin: "https://web.stremio.com.example.org",
    replace(hash) {
      this.hash = hash;
    },
  };
  const run = (force) =>
    runInNewContext(script.replace("FORCE_FLAG", String(force)), {
      location,
      URLSearchParams,
    });
  assert.equal(run(true), "player");
  assert.equal(location.hash, route);
  location.origin = "https://web.stremio.com";
  location.hash = "#/settings";
  assert.equal(run(true), "player");
  for (const hash of [route, "#/player/test"]) {
    location.hash = hash;
    assert.equal(run(true), "requested");
    assert.equal(
      location.hash,
      hash + (hash.includes("?") ? "&" : "?") + "forceTranscoding=1",
    );
    assert.equal(run(true), "unchanged");
    assert.equal(run(false), "restored");
    assert.equal(location.hash, hash);
  }
});
test("server startup failures are distinct from a missing package", async () => {
  await click("Stremio");
  startResult = "exit:1";
  await click("Start Stremio Service");
  assert.match(document.body.textContent, /server exited \(code 1\)/);
  startResult = "missing";
  await click("Start Stremio Service");
  assert.match(document.body.textContent, /cannot find com.stremio.Service/);
  startResult = "online";
  await click("Close tab");
});
test("missing Steam view reports failure and dismount cleans up", async () => {
  DFL.Router.WindowStore = {};
  await click("Stremio");
  assert.match(document.body.textContent, /BrowserView unavailable/);
  DFL.Router.WindowStore = store;
  await click("Stremio");
  await act(async () => root.unmount());
  app.onDismount();
  assert.equal(overlay, null);
  assert.equal(destroyed, views);
  assert.deepEqual(releases, requests);
  window.close();
});
