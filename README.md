# DeckSurf

A single-tab picture-in-picture browser for Steam Deck Gaming Mode.

## Alpha 4 · PiP only

1. Download the versioned DeckSurf ZIP from [Releases](https://github.com/Berna1337/DeckSurf/releases). Leave it zipped.
2. Install the plugin ZIP through Decky Developer settings. Disable any other PiP plugins for the first test.
3. Open DeckSurf in Quick Access. Choose a site or enter an HTTPS address. The tab opens directly in PiP. Leave Quick Access open while using touch or a mouse to start playback. Steam + X opens the Steam keyboard where available.
4. Choose one of the four corners and adjust the width. The view moves clear of the menu. Choose **Return to game** or dismiss the menu with B. DeckSurf requests a non-interactive overlay without reloading the page.
5. Reopen the panel to adjust the same tab. Choosing a site again reloads its launch address. Close tab stops playback and releases the overlay.

The status line reports **Native** for a direct Steam notification layer request, **Fallback** for the older UI hook, or **No overlay API** when neither is available. The numbers show the Steam viewport, requested video dimensions and position. They do not confirm successful rendering. If the tab disappears after closing Quick Access, include this line and your Steam client version in the report.

Fullscreen and its controller shortcuts are disabled in this build. Existing bookmarks, width and corner preferences are retained.

To roll back, close the tab and uninstall DeckSurf in Decky. If Steam shows a render error, use its touchscreen option to disable DeckSurf and restart Steam.

## Privacy and limitations

Only open trusted pages. The panel accepts HTTPS launch addresses. Steam handles page redirects, browser storage, cookies, media capabilities and sign-in. There is no separate private profile or guaranteed session restoration. Avoid sensitive logins until the browser integration is verified. Bookmarks save the typed address or original launch address including any query string. Do not bookmark links containing access tokens. The Python service stores explicit bookmarks and layout in preferences.json. It does not record browsing history.

The alpha uses private Steam interfaces. Rendering above games, controller focus, Steam keyboard support, hardware decoding, DRM, Stremio codecs and cookie persistence need hardware validation. No streaming server is bundled. Volume adjusts only accessible audio and video elements at the moment of adjustment. Cross-origin players may ignore it. The displayed hostname identifies the launch URL, not a verified current origin. The panel uses Decky buttons with a touch fallback. Touch and mouse behavior depends on Steam.

## Development

Use Node 24, npm and Python 3.11+. Run npm ci --ignore-scripts then npm run package. This type-checks and compiles the frontend, runs React DOM tests against a simulated Steam host, tests Python persistence and checks the ZIP. GitHub Actions repeats this process and uploads a build artifact when the repository is hosted. Changes to the alpha version on main trigger prerelease packaging.

The TypeScript entry point isolates view ownership in Session. The panel mounts independently. The Python backend only handles preferences. This is an independent implementation inspired by the BrowserView experiments in Raanh/DeckyPiP and rossimo/decky-pip. No upstream plugin bundle or vendored node_modules is shipped.

## Hardware acceptance checklist

Record SteamOS build, Steam client channel, Decky version and game. Test each step independently.

- Open and dismiss the panel three times without a Steam render error.
- Open example.org, then a public non-DRM test video. Verify audio and moving video above a running game.
- Open and close Quick Access five times. Confirm playback time continues, the game receives controller input, and touch does not activate the page in PiP.
- Check every corner with the menu open and closed. Try page volume, keyboard input and Steam menu access.
- Compare frame times and power draw with and without video. Verify the decoder in system telemetry before claiming hardware acceleration.
- Repeat with Stremio Web. Record the stream format and any player error without sharing account details or signed URLs.
- Save a harmless bookmark, restart Decky and confirm it persists. Close the tab and verify audio stops. Unload the plugin and check that no overlay remains.
