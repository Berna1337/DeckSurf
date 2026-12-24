# DeckSurf

A single-tab Steam Deck Gaming Mode browser prototype. The Quick Access panel controls a Steam BrowserView. Switching between browsing and picture-in-picture changes the bounds and requests a change in input handling on the same live view.

## Alpha 3 · fullscreen controls

Open a site, dismiss Quick Access and release the controls before navigating. Start playback, then press Y to shrink the live tab. Reopen DeckSurf and choose Expand browser to resume browsing.

| Steam Deck | Fullscreen action |
| --- | --- |
| D-pad left / right | Previous / next focusable item |
| A / B | Activate / browser back |
| Right stick up or down, D-pad up or down | Scroll in steps |
| L2 / R2 | Page up / down |
| L1 / R1 | Zoom out / in |
| X | Reset zoom |
| Y | Switch to PiP |
| Steam + X | Steam keyboard |

The panel also offers zoom and page buttons. Zoom uses Chromium shortcuts, so the resulting scale depends on the client and site. Focused players may interpret arrow keys as volume changes. Try L2 or R2 instead. Use touch or Steam + right trackpad for controls outside the page's tab order. Test in Steam Home or with your game paused first. Controller observation does not block the underlying game from receiving the same buttons.

The controller bridge uses the built-in controller at index 0. It stops on PiP, close and plugin unload. Input is suspended while the DeckSurf panel is mounted or a visible Steam menu or keyboard is detected. If controls fail, report the input status shown under Resume fullscreen, the Steam client build and which menu commands work.

## Fullscreen and layout

Opening a site requests fullscreen and dismisses Quick Access. If the menu stays open, press B. Use touch or a mouse to start playback. Reopen DeckSurf and choose **Picture in picture**. Choose **Expand browser** to interact again or **Resume fullscreen** to reapply the display bounds without navigating. The size under the hostname is the requested size, not confirmation that Steam displayed it.

Quick launch groups buttons in horizontal pairs. Down moves from Stremio to Twitch. Right moves from Stremio to YouTube.

## Install the alpha

1. Keep other PiP plugins disabled for the first test. Download the versioned DeckSurf ZIP to the Deck and leave it zipped.
2. In Decky settings, enable Developer Mode and use the developer option to install a plugin from a ZIP. Select the versioned ZIP, not the source archive.
3. Open DeckSurf from the Quick Access menu. Try example.org first. Close the menu to give the page the full display. Use touch or a mouse. Steam + X opens the Steam keyboard where available.
4. Reopen DeckSurf and select Picture in picture. Pick a corner and width, then dismiss the menu. Choose Expand browser to resume interaction. Close tab destroys the view.
5. For Stremio, use the quick launch button, start a browser-compatible video, then switch to PiP. Pressing the quick launch button again navigates to the home page.

To roll back, close the tab and uninstall DeckSurf in Decky. If Steam shows a render error, use its touchscreen option to disable DeckSurf and restart Steam.

## Privacy and limitations

Only open trusted pages. The panel accepts HTTPS launch addresses. Steam handles page redirects, browser storage, cookies, media capabilities and sign-in. There is no separate private profile or guaranteed session restoration. Avoid sensitive logins until the browser integration is verified. Bookmarks save the typed address or original launch address including any query string. Do not bookmark links containing access tokens. The Python service stores explicit bookmarks and layout in preferences.json. It does not record browsing history.

The alpha uses private Steam interfaces. Rendering above games, controller focus, Steam keyboard support, hardware decoding, DRM, Stremio codecs and cookie persistence need hardware validation. No streaming server is bundled. Volume adjusts only accessible audio and video elements at the moment of adjustment. Cross-origin players may ignore it. The displayed hostname identifies the launch URL, not a verified current origin. The panel uses Decky buttons with a touch fallback. The page uses keyboard navigation rather than an emulated pointer.

## Development

Use Node 24, npm and Python 3.11+. Run npm ci --ignore-scripts then npm run package. This type-checks and compiles the frontend, runs React DOM tests against a simulated Steam host, tests Python persistence and checks the ZIP. GitHub Actions repeats this process and uploads a build artifact when the repository is hosted. No release is published automatically.

The TypeScript entry point isolates view ownership in Session. The panel mounts independently. The Python backend only handles preferences. This is an independent implementation inspired by the BrowserView experiments in Raanh/DeckyPiP and rossimo/decky-pip. No upstream plugin bundle or vendored node_modules is shipped.

## Hardware acceptance checklist

Record SteamOS build, Steam client channel, Decky version and game. Test each step independently.

- Open and dismiss the panel three times without a Steam render error.
- Open example.org, then a public non-DRM test video. Verify audio and moving video above a running game.
- Switch between browse and PiP five times. Confirm playback time continues, the game receives controller input, and touch does not activate the page in PiP.
- Check every corner with the menu open and closed. Try page volume, keyboard input and Steam menu access.
- Compare frame times and power draw with and without video. Verify the decoder in system telemetry before claiming hardware acceleration.
- Repeat with Stremio Web. Record the stream format and any player error without sharing account details or signed URLs.
- Save a harmless bookmark, restart Decky and confirm it persists. Close the tab and verify audio stops. Unload the plugin and check that no overlay remains.
