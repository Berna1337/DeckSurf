# DeckSurf

A single-tab picture-in-picture browser for Steam Deck Gaming Mode.

## Alpha 9 · Stremio audio fallback (experimental)

If one Real-Debrid source plays silently, try a stereo AAC track first. To try server conversion for the same source, follow these steps.

1. In Desktop Mode install [Stremio Service](https://flathub.org/en/apps/com.stremio.Service) from Discover. DeckSurf never installs it automatically.
2. In Gaming Mode open Stremio in DeckSurf and select **Start Stremio Service**. This checks port 11470, then starts the server inside the Stremio Service Flatpak without launching the desktop tray. If only the Stremio desktop Flatpak is installed, DeckSurf tries its bundled server instead. The paths inside those packages may change with updates. The service runs independently and may stay running after closing the tab.
3. Reload Stremio Web after starting the service. In Stremio Settings verify the streaming server is connected to `http://127.0.0.1:11470`. DeckSurf checks that endpoint but cannot tell which server Stremio has selected. Only use a server you trust because Stremio passes it the stream URL.
4. If the panel reports the server is still starting, press Start again to recheck. An exit code means the server process stopped. Report that code and the version shown in the panel.
5. Open the video, then select **Retry with transcoding**. This sets [Stremio Web's player option](https://github.com/Stremio/stremio-web/blob/master/src/routes/Player/Player.js) for the current video. **Restore automatic playback** removes it. Playback may restart. Conversion can increase battery use and depends on the server, source and browser codecs.

DeckSurf does not request Real-Debrid credentials or extract stream links. A successful request does not verify audible playback.

## Listening with the video hidden

The first controls are **Close tab**, **Hide video**, **Mute** and **Return to game**.

- **Hide video** hides the view and releases the overlay without pausing, muting or navigating the tab. Dismiss Quick Access to play. A site may pause playback when its page becomes hidden.
- **Show video** restores the same tab, mode, size and position.
- **Mute** and **Unmute** change the player mute flag. Volume stays at its current setting. If the slider is at zero, Unmute restores 50%.
- **Close tab** stops playback and destroys the tab, including while hidden.

## Installation and controls

1. Download the versioned DeckSurf ZIP from [Releases](https://github.com/Berna1337/DeckSurf/releases). Install it through Decky Developer settings without unzipping.
2. Launch a site from Quick Access. PiP starts in **Auto fit**, which requests a page at least 640 CSS pixels wide where the 25% minimum allows. The width slider still controls the physical window.
3. Choose **Expand to fullscreen** for sign-in and cookie dialogs. Touch the page as in PiP. With the panel open the page uses the remaining space. Dismiss Quick Access to fill the display. Reopen it for controls.
4. Use **Zoom −** or **Zoom +** in either mode, from 25% to 200%. Try 75% for Twitch. Select **100%** to restore normal rendering. Each mode remembers its own zoom until you close the tab.
5. Choose **Back to PiP** or **Return to game**. Switching modes does not reload the site. Return to game also dismisses Quick Access. A site's own fullscreen button is separate from DeckSurf's window controls.

No custom controller bindings. The panel reports Native, Fallback or No overlay API and requested coordinates. Zoom unavailable means the local browser connection or scaling request failed. The page remains usable. Close the tab and reopen to retry.

To roll back, close the tab and uninstall DeckSurf in Decky. If Steam shows a render error, use its touchscreen option to disable DeckSurf and restart Steam.

## Privacy and limitations

Zoom uses the existing local Chromium debugging interface that Decky uses. The backend matches a unique blank page created for this view before it loads your site. It supports viewport scaling and player volume, mute and the Stremio playback option on that session only. It drops the connection on close. The panel reads only player availability, volume, mute state and action status from the active page. It does not enable remote debugging or open a network listener. The feature requires aiohttp in the Decky runtime and a compatible Steam browser. The scale label reflects Chromium accepting the request, not verification of the page layout.

Only open trusted pages. The panel accepts HTTPS launch addresses. Steam handles page redirects, browser storage, cookies, media capabilities and sign-in. There is no separate private profile or guaranteed session restoration. Avoid sensitive logins until the browser integration is verified. Bookmarks save the typed address or original launch address including any query string. Do not bookmark links containing access tokens. The Python service stores explicit bookmarks and layout in preferences.json. It does not record browsing history.

The alpha uses private Steam interfaces. Rendering above games, controller focus, Steam keyboard support, hardware decoding, DRM, Stremio codecs and cookie persistence need hardware validation. No streaming server is bundled. Volume adjusts only accessible audio and video elements at the moment of adjustment. Cross-origin players may ignore it. The displayed hostname identifies the launch URL, not a verified current origin. The panel uses Decky buttons with a touch fallback. Touch and mouse behavior depends on Steam.

## Development

Use Node 24, npm and Python 3.11+. Run npm ci --ignore-scripts then npm run package. This type-checks and compiles the frontend, runs React DOM tests against a simulated Steam host, tests Python persistence and checks the ZIP. GitHub Actions repeats this process and uploads a build artifact when the repository is hosted. Changes to the alpha version on main trigger prerelease packaging.

The TypeScript entry point isolates view ownership in Session. The panel mounts independently. The Python backend handles preferences and viewport scaling. This is an independent implementation inspired by the BrowserView experiments in Raanh/DeckyPiP and rossimo/decky-pip. No upstream plugin bundle or vendored node_modules is shipped.

## Hardware acceptance checklist

Record SteamOS build, Steam client channel, Decky version and game. Test each step independently.

- Open and dismiss the panel three times without a Steam render error.
- Open example.org, then a public non-DRM test video. Verify audio and moving video above a running game.
- Open and close Quick Access five times. Confirm playback time continues, the game receives controller input, and touch does not activate the page in PiP.
- Check every corner with the menu open and closed. Try page volume, keyboard input and Steam menu access.
- Compare frame times and power draw with and without video. Verify the decoder in system telemetry before claiming hardware acceleration.
- Repeat with Stremio Web. Record the stream format and any player error without sharing account details or signed URLs.
- Save a harmless bookmark, restart Decky and confirm it persists. Close the tab and verify audio stops. Unload the plugin and check that no overlay remains.
