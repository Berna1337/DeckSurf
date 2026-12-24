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
let loads = [],
  inputs = [],
  bounds = [],
  destroyed = 0,
  views = 0,
  overlay,
  writes = [],
  scripts = [];
let callback;
const keys = [],
  focus = [];
window.SteamClient = {
  Input: {
    RegisterForControllerStateChanges(fn) {
      callback = fn;
      return {
        unregister() {
          callback = undefined;
        },
      };
    },
    ControllerKeyboardSetKeyState(key, down) {
      keys.push([key, down]);
    },
  },
};
const browser = {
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
    assert.equal(v, true);
  },
  ExecuteJavascript(code) {
    scripts.push(code);
  },
};
const store = {
  GamepadUIMainWindowInstance: {
    CreateBrowserView() {
      views++;
      return {
        GetBrowser: () => browser,
        LoadURL: (url) => loads.push(url),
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
        async call(method, prefs) {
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
test("tiny plugin window opens fullscreen and reapplies bounds after Steam resets them", async () => {
  Object.assign(window, { innerWidth: 1, innerHeight: 1 });
  await click("Stremio");
  assert.equal(dismissals, 1);
  assert.deepEqual(bounds.at(-1), [0, 0, 1280, 800]);
  bounds.push([0, 0, 1, 1]);
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.deepEqual(bounds.at(-1), [0, 0, 1280, 800]);
  Object.assign(window, { innerWidth: 320, innerHeight: 720 });
  Object.defineProperty(window, "screen", {
    value: { width: 1920, height: 1080 },
    configurable: true,
  });
  await click("Resume fullscreen");
  assert.deepEqual(bounds.at(-1), [0, 0, 1920, 1080]);
  Object.assign(window.screen, { width: 1280, height: 800 });
  window.dispatchEvent(new window.Event("resize"));
});
test("single live browser survives PiP, menu closure and expansion", async () => {
  await render(false);
  assert.deepEqual(bounds.at(-1), [0, 0, 1280, 800]);
  await render();
  await click("Picture in picture");
  await render(false);
  assert.equal(inputs.at(-1), false);
  assert.deepEqual(bounds.at(-1), [858, 12, 410, 231]);
  await render();
  await click("Corner");
  await change("Width", "40");
  await change("Volume", "60");
  assert.match(scripts.at(-1), /volume=0.6/);
  assert.equal(writes.at(-1).size, 40);
  await click("Expand");
  assert.equal(inputs.at(-1), true);
  assert.deepEqual(loads, ["https://web.stremio.com/"]);
  assert.equal(views, 1);
  assert.equal(destroyed, 0);
  await click("Close tab");
  assert.equal(destroyed, 1);
});
test("rejects invalid URLs and stores only deliberate bookmarks", async () => {
  for (const raw of [
    "http://example.org",
    "file:///tmp/x",
    "javascript:alert(1)",
    "https://user:pass@example.org",
  ]) {
    await change("Web address", raw);
    await click("Open");
    assert.equal(loads.length, 1);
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
test("controller shortcuts are scoped to fullscreen and release modifiers", async () => {
  await click("YouTube");
  await render(false);
  const old = callback;
  const pad = (ulButtons, sRightStickY = 0) =>
    old([{ ulButtons, sRightStickY }]);
  pad(128);
  assert.deepEqual(keys, []);
  pad(0);
  pad(8);
  pad(8);
  pad(0);
  assert.deepEqual(keys, [
    [103, true],
    [45, true],
    [45, false],
    [103, false],
  ]);
  pad(4);
  pad(0);
  pad(64);
  pad(0);
  pad(512);
  pad(0);
  pad(1024);
  pad(0);
  pad(128);
  pad(0);
  pad(0, -20000);
  pad(0);
  pad(0, 20000);
  pad(0);
  pad(1);
  pad(0);
  pad(2);
  pad(0);
  assert.deepEqual(
    keys.filter((k) => k[1]).map((k) => k[0]),
    [103, 45, 103, 46, 103, 39, 43, 101, 43, 40, 81, 82, 78, 75],
  );
  const count = keys.length;
  DFL.getGamepadNavigationTrees = () => [
    {
      id: "virtual keyboard",
      m_Root: { m_element: { ownerDocument: { hidden: false } } },
    },
  ];
  pad(128);
  assert.equal(keys.length, count);
  delete DFL.getGamepadNavigationTrees;
  pad(0);
  const before = loads.length;
  await act(async () => pad(16));
  assert.equal(callback, undefined);
  assert.equal(focus.at(-1), false);
  assert.equal(inputs.at(-1), false);
  assert.equal(loads.length, before);
  pad(0);
  pad(128);
  assert.equal(keys.length, count);
  await render();
  await click("Expand");
  await render(false);
  assert.equal(focus.at(-1), true);
  await render();
  assert.equal(callback, undefined);
  await click("Page down");
  await render(false);
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.deepEqual(keys.slice(-2), [
    [78, true],
    [78, false],
  ]);
  await render();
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
  window.close();
});
