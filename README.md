# DeckySurf

Browse a guide, watch a video or listen to a podcast while playing in Steam Deck Gaming Mode. Keep up to four tabs open and switch between fullscreen and picture-in-picture (PiP).

## Get started

1. Download the **DeckySurf ZIP** from [GitHub Releases](https://github.com/Berna1337/DeckySurf/releases) and install it through Decky’s Developer settings without unzipping it.
2. Press **…** to open Quick Access, then select **Decky → DeckySurf**.
3. Choose **Google**, **Stremio**, **YouTube** or **Twitch**, or enter an HTTPS address.
4. Choose **Fullscreen** to browse. When you’re ready to play, choose **Back to PiP**, then **Return to game**.

**Return to game** only closes Quick Access. If you’re in fullscreen, the browser stays fullscreen.

## Updates

Close all tabs and select **Check for updates** at the bottom of the home panel. Choose **Update to** followed by the version number, then confirm in Decky. Alpha builds include newer alpha releases.

DeckySurf contacts [GitHub Releases](https://github.com/Berna1337/DeckySurf/releases) on request. It checks the ZIP against GitHub’s SHA-256 digest and verifies the plugin name and version before opening Decky’s installer. If your Decky version lacks the installer interface, use the manual ZIP installation above.

## Steam Deck controls

Hold **STEAM** and move your thumb across the **right trackpad** to point at links and player controls. Keep holding **STEAM** while you click.

| Action | Control |
| --- | --- |
| Move the pointer | STEAM + right trackpad |
| Left-click | STEAM + R2 or press the right trackpad while holding STEAM |
| Right-click | STEAM + L2 |
| Scroll a page | Swipe up or down on the touchscreen |
| Type | Select a text field, then press STEAM + X |
| Navigate the DeckySurf panel | D-pad to move, A to select |
| Zoom | Page → Zoom − or Zoom + |

In **PiP**, keep the DeckySurf panel open to interact with the page. Closing Quick Access sends input back to the game. In **fullscreen**, you can close Quick Access and keep browsing.

## Tabs and layout

- **New tab** opens a shortcut, bookmark or address in a separate tab. Use the numbered buttons to switch tabs without reloading.
- **Page → Open here** replaces the current page. Each tab remembers its own zoom for fullscreen and PiP.
- **Layout** lets you choose the PiP corner and width. All tabs share the same position and display mode.

## Audio

Open **Audio → Choose game audio** while the game is playing sound. Select the game by name. If it’s missing, choose **Refresh audio**.

Adjust the game and browser separately. Browser volume and mute apply across tabs, so you can control a video while reading a guide. **Hide video** keeps your mix and lets you listen while playing. Some sites pause when hidden.

Closing the last tab or unloading DeckySurf restores the original volume of game streams that are still running.

## Privacy and limitations

DeckySurf stores bookmarks and layout settings locally. Tab labels show the launch site, which may differ from the current page after navigation. Bookmarks can include private query parameters, so avoid saving signed links.

Steam handles cookies, sign-in and media playback. Codec support, DRM, controller input and background playback can vary by site and Steam client version. Zoom and player controls use Decky’s existing local Chromium connection for DeckySurf tabs. The game mixer uses `pactl` and leaves master volume alone.

<details>
<summary>Development</summary>

Use Node 24, npm and Python 3.11+. Run npm ci --ignore-scripts then npm run package. This type-checks and compiles the frontend, runs React DOM tests against a simulated Steam host, tests Python persistence and checks the ZIP. GitHub Actions repeats this process and uploads a build artifact when the repository is hosted. Changes to the alpha version on main trigger prerelease packaging.

The TypeScript entry point isolates view ownership in Session. The panel mounts independently. The Python backend handles preferences and viewport scaling. This is an independent implementation inspired by the BrowserView experiments in Raanh/DeckyPiP and rossimo/decky-pip. No upstream plugin bundle or vendored node_modules is shipped.

</details>
