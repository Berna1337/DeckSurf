# DeckySurf

A Steam Deck Gaming Mode browser with four tabs, picture-in-picture and fullscreen.

## Alpha 14 · Upgrading from DeckSurf

DeckySurf is the new name for DeckSurf. Decky treats the two names as separate plugins.

1. Close your DeckSurf tabs so the game volume is restored.
2. Install the **DeckySurf** ZIP through Decky Developer settings.
3. Check your bookmarks and PiP layout in DeckySurf. On first launch, it copies valid settings from DeckSurf if available. It leaves the original settings intact and keeps any existing DeckySurf preferences.
4. Once you have checked the new plugin, uninstall the old **DeckSurf** entry in Decky.

## Tabs and manual fullscreen

- **Return to game** dismisses Quick Access and keeps your current display mode. **Fullscreen** and **Back to PiP** are the only controls that switch modes. To see the game without the browser, choose **Hide video**.
- **New tab** opens the site picker. Choose a shortcut or bookmark, or type an HTTPS address with **Steam + X**. **Cancel** returns to the current page. No browser view is created until you choose a site.
- Use the numbered site buttons to switch between up to four live tabs. Only the selected tab is visible and accepts input. The labels identify launch sites. Sites may pause playback when hidden. Each tab keeps its own history and zoom settings while open.
- **Close tab** closes the selected page and shows a neighboring tab. Closing the last one removes the overlay. Tabs are temporary and do not reopen after unloading DeckySurf.

The **Page** section contains navigation, zoom and **Open here**, which replaces the selected page. **Audio** controls the shared mix. **Layout** adjusts PiP position and width. Display mode and PiP layout are shared across tabs.

## Game and browser volume

1. Start a game and play something in DeckySurf. Open **Audio**, then **Choose game audio** and pick the game by name. If it is missing, let the game play sound and choose **Refresh audio**.
2. Use the independent sliders or the **Game − / +** and **Browser − / +** buttons for 10 percentage point steps. Try 40% game and 80% browser for dialogue. The controls work while video is hidden.
3. **Change game** lets you select another stream. If a game restarts or changes its audio output, you may need to select it again.

Game volume changes the selected SteamOS playback stream through pactl. It leaves master volume alone. The picker filters common Steam and chat streams, but check the displayed name before adjusting it. DeckySurf saves each stream’s original channel levels before the first adjustment. Closing the last tab or unloading the plugin restores those levels for matching live streams. Hiding the video or dismissing Quick Access keeps your mix. If the game exits first, the stream disappears and DeckySurf cannot restore it. One browser slider and mute button adjust accessible players across the open tabs, so you can control a video while reading a guide. If the mixer is unavailable, the browser controls remain usable.

## Stremio Web

The Stremio shortcut opens Stremio Web with the standard browser controls. DeckySurf no longer launches a streaming server or changes transcoding settings.

## Listening with the video hidden

The first controls are **Close tab**, **Hide video**, **Mute** and **Return to game**.

- **Hide video** hides the view and releases the overlay without pausing, muting or navigating the tab. Dismiss Quick Access to play. A site may pause playback when its page becomes hidden.
- **Show video** restores the same tab, mode, size and position.
- **Mute** and **Unmute** change the player mute flag. Volume stays at its current setting. If the slider is at zero, Unmute restores 50%.
- **Close tab** stops playback and destroys the tab, including while hidden.

## Installation and controls

1. Download the versioned DeckySurf ZIP from this repository’s **Releases** section. Install it through Decky Developer settings without unzipping.
2. Launch a site from Quick Access. PiP starts in **Auto fit**, which requests a page at least 640 CSS pixels wide where the 25% minimum allows. The width slider still controls the physical window.
3. Choose **Fullscreen** for sign-in and cookie dialogs. Touch the page as in PiP. With the panel open the page uses the remaining space. Dismiss Quick Access to fill the display. Reopen it for controls.
4. Use **Zoom −** or **Zoom +** in either mode, from 25% to 200%. Try 75% for Twitch. Select **100%** to restore normal rendering. Each mode remembers its own zoom until you close the tab.
5. Choose **Back to PiP** to see your game alongside the page. Switching modes does not reload the site. A site's own fullscreen button is separate from DeckySurf's window controls.

No custom controller bindings. The footer shows the overlay status and plugin version. Zoom unavailable means the local browser connection or scaling request failed. The page remains usable. Close the tab and reopen to retry.

To roll back, close the tab and uninstall DeckySurf in Decky. If Steam shows a render error, use its touchscreen option to disable DeckySurf and restart Steam.

## Privacy and limitations

Zoom uses the existing local Chromium debugging interface that Decky uses. The backend matches a unique blank page created for this view before it loads your site. It supports viewport scaling, player volume and mute controls on that session only. It drops the connection on close. The panel reads only player availability, volume and mute state from its open tabs. It does not enable remote debugging or open a network listener. The feature requires aiohttp in the Decky runtime and a compatible Steam browser. The scale label reflects Chromium accepting the request, not verification of the page layout.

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
- Enter fullscreen and choose Return to game. Verify fullscreen stays on until Back to PiP is pressed.
- Keep a video open, add three guide tabs, then switch between pages and check scroll position, zoom and shared audio. Close a guide and verify playback continues. Check game volume after the last tab closes.
- Check every corner with the menu open and closed. Try page volume, keyboard input and Steam menu access.
- Compare frame times and power draw with and without video. Verify the decoder in system telemetry before claiming hardware acceleration.
- Repeat with Stremio Web. Record the stream format and any player error without sharing account details or signed URLs.
- Save a harmless bookmark, restart Decky and confirm it persists. Close the video tab and verify its audio stops. Unload the plugin and check that no overlay remains.
