"""DeckSurf only persists explicitly bookmarked pages and layout preferences."""
import asyncio
import os
import re
import json
from pathlib import Path
from urllib.parse import urlsplit

import decky

_CEF = "127.0.0.1:8080"


def clean(data):
    if not isinstance(data, dict):
        raise ValueError("Invalid preferences")
    urls = data.get("bookmarks", [])
    if not isinstance(urls, list) or len(urls) > 24:
        raise ValueError("Invalid bookmark count")
    for url in urls:
        if not isinstance(url, str) or len(url) > 2048:
            raise ValueError("Invalid bookmark")
        parts = urlsplit(url)
        if parts.scheme != "https" or not parts.hostname or parts.username is not None:
            raise ValueError("HTTPS bookmarks only")
    corner = data.get("corner", 0)
    size = data.get("size", 32)
    if corner not in range(4) or size not in range(20, 46):
        raise ValueError("Invalid layout")
    return dict(bookmarks=list(dict.fromkeys(urls)), corner=corner, size=size)


class Plugin:
    async def _main(self):
        folder = Path(decky.DECKY_PLUGIN_SETTINGS_DIR)
        folder.mkdir(parents=True, exist_ok=True)
        self.lock = asyncio.Lock()
        self.http = self.ws = self.token = None
        self.service_lock = asyncio.Lock()
        self.service_process = None
        self.serial = 0
        self.path = folder / "preferences.json"

    async def _unload(self):
        async with self.lock:
            await self._disconnect()

    async def _disconnect(self):
        if self.http:
            await self.http.close()
        self.http = self.ws = self.token = None

    async def bind_view(self, token):
        if not isinstance(token, str) or not re.fullmatch(r"[a-f0-9]{32}", token):
            return False
        async with self.lock:
            await self._disconnect()
            try:
                # Decky ships aiohttp. Keep ordinary browsing usable without it.
                import aiohttp
                self.http = aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=1))
                for _ in range(12):
                    async with self.http.get(f"http://{_CEF}/json", allow_redirects=False) as response:
                        target = owned_target(await response.json(content_type=None), token)
                    if target:
                        self.ws = await asyncio.wait_for(self.http.ws_connect(
                            f"ws://{_CEF}/devtools/page/" + target), 1)
                        self.token = token
                        return True
                    await asyncio.sleep(.075)
            except Exception:
                pass
            await self._disconnect()
            return False

    async def release_view(self, token):
        async with self.lock:
            if self.token == token:
                await self._disconnect()

    async def scale_view(self, token, width, height, percent):
        method, params = viewport(width, height, percent)
        return await self._request(token, method, params) is not None

    async def player_audio(self, token, level=None, mute=None):
        if mute is not None and type(mute) is not bool:
            return None
        if level is not None and (type(level) is not int or not 0 <= level <= 100):
            return None
        result = await self._request(token, "Runtime.evaluate", {
            "expression": _PLAYER.replace("LEVEL_VALUE", json.dumps(level)).replace("MUTE_VALUE", json.dumps(mute)),
            "returnByValue": True,
        })
        data = (result or {}).get("result", {}).get("value")
        if not isinstance(data, dict):
            return None
        if data.get("found") is False:
            return {"found": False}
        if type(data.get("level")) is not int or not 0 <= data["level"] <= 100:
            return None
        return {"found": True, "level": data["level"], "muted": data.get("muted") is True}

    async def stremio(self, token, action):
        if not self.ws or token != self.token:
            return "unavailable"
        if action == "start":
            async with self.service_lock:
                if await service_ready():
                    return "online"
                if os.geteuid() == 0:
                    return "root"
                if self.service_process is None or self.service_process.returncode is not None:
                    env = flatpak_env()
                    try:
                        command = await server_command(env)
                        if not command:
                            return "missing"
                        if self.token != token:
                            return "unavailable"
                        self.service_process = await asyncio.create_subprocess_exec(
                            *command, env=env, cwd="/", start_new_session=True,
                            stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.DEVNULL,
                            stderr=asyncio.subprocess.DEVNULL)
                    except (OSError, asyncio.TimeoutError):
                        return "flatpak"
                deadline = asyncio.get_running_loop().time() + 10
                while asyncio.get_running_loop().time() < deadline:
                    await asyncio.sleep(.35)
                    if await service_ready():
                        return "started"
                    code = self.service_process.returncode
                    if code is not None:
                        return f"exit:{code}"
                return "waiting"
        if action not in ("force", "auto"):
            return "unavailable"
        if action == "force" and not await service_ready():
            return "offline"
        result = await self._request(token, "Runtime.evaluate", {
            "expression": _STREMIO.replace("FORCE_FLAG", json.dumps(action == "force")),
            "returnByValue": True,
        })
        status = (result or {}).get("result", {}).get("value")
        if status in ("player", "unchanged", "requested", "restored"):
            return status
        return "unavailable"

    async def _request(self, token, method, params):
        async with self.lock:
            if not self.ws or self.token != token:
                return None
            try:
                self.serial += 1
                await self.ws.send_json(dict(id=self.serial, method=method, params=params))
                for _ in range(16):
                    response = await asyncio.wait_for(self.ws.receive_json(), 1)
                    if response.get("id") == self.serial:
                        return response.get("result")
            except Exception:
                await self._disconnect()
            return None

    async def read_preferences(self):
        try:
            return clean(json.loads(self.path.read_text(encoding="utf-8")))
        except (ValueError, OSError):
            return clean({})

    async def save_preferences(self, data):
        temp = self.path.with_suffix(".tmp")
        temp.write_text(json.dumps(clean(data)), encoding="utf-8")
        temp.replace(self.path)
        return True


def viewport(width, height, percent):
    """Keep the physical surface unchanged and scale the virtual page into it."""
    if any(type(n) is not int for n in (width, height, percent)):
        raise ValueError("Integer dimensions required")
    if not (1 <= width <= 8192 and 1 <= height <= 8192 and 25 <= percent <= 200):
        raise ValueError("Invalid viewport")
    if percent == 100:
        return "Emulation.clearDeviceMetricsOverride", {}
    scale = percent / 100
    return "Emulation.setDeviceMetricsOverride", {
        "width": round(width / scale), "height": round(height / scale),
        "mobile": False, "deviceScaleFactor": 0, "scale": scale,
        "dontSetVisibleSize": True,
    }


def owned_target(tabs, token):
    # Never attach by domain, page title, list order or user-provided socket URL.
    matches = [t for t in tabs if t.get("type") == "page"
               and t.get("url") == "about:blank#decksurf-" + token]
    if len(matches) != 1:
        return None
    target = matches[0].get("id", "")
    return target if re.fullmatch(r"[a-zA-Z0-9_-]{1,80}", target) else None


# Only a bounded volume and a boolean mute flag can be supplied by the UI.
_PLAYER = r"""
(() => {
  const level = LEVEL_VALUE, mute = MUTE_VALUE;
  const players = [];
  function collect(root) {
    if (!root) return;
    players.push(...root.querySelectorAll('audio,video'));
    for (const frame of root.querySelectorAll('iframe')) {
      try { collect(frame.contentDocument); } catch {}
    }
  }
  collect(document);
  const playing = players.filter(m => !m.paused && !m.ended);
  const media = playing.find(m => m.webkitAudioDecodedByteCount > 0) ||
                playing[0] || players.find(m => m.readyState > 0) || players[0];
  if (!media) return {found:false};
  if (level !== null) media.volume = level / 100;
  if (mute !== null) media.muted = mute;
  return {found:true, muted:media.muted, level:Math.round(media.volume*100)};
})()
"""


def flatpak_env():
    # Decky may inherit the system service's runtime directory and bundled libraries.
    runtime = f"/run/user/{os.geteuid()}"
    return {
        "HOME": os.environ.get("DECKY_USER_HOME") or os.path.expanduser("~"),
        "USER": os.environ.get("DECKY_USER") or os.environ.get("USER", "deck"),
        "PATH": "/usr/bin:/bin",
        "XDG_RUNTIME_DIR": runtime,
        "DBUS_SESSION_BUS_ADDRESS": f"unix:path={runtime}/bus",
        "LANG": "C.UTF-8",
    }


# Discover installs can be per-user or system-wide. Let Flatpak resolve both.
# Run only the packaged server, avoiding desktop display and tray dependencies.
_SERVERS = (
    ("com.stremio.Service", "/app/share/stremio-service/stremio-runtime",
     "/app/share/stremio-service/server.js"),
    ("com.stremio.Stremio", "/app/bin/node", "/app/libexec/stremio/server.js"),
)


async def server_command(env):
    for app, runtime, script in _SERVERS:
        info = await asyncio.create_subprocess_exec(
            "/usr/bin/flatpak", "info", "--show-location", app,
            cwd="/", env=env, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE)
        try:
            _, error = await asyncio.wait_for(info.communicate(), 2)
        except asyncio.TimeoutError:
            if info.returncode is None:
                info.kill()
            await info.wait()
            raise
        if info.returncode == 0:
            return ("/usr/bin/flatpak", "run", "--command=" + runtime,
                    "--env=FFMPEG_BIN=/usr/bin/ffmpeg", "--env=FFPROBE_BIN=/usr/bin/ffprobe",
                    app, script)
        if b"not installed" not in error:
            raise OSError("Flatpak lookup failed")
    return None


async def service_ready():
    try:
        import aiohttp
        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=.8)) as client:
            async with client.get("http://127.0.0.1:11470/settings", allow_redirects=False) as response:
                if response.status != 200:
                    return False
                data = await response.json(content_type=None)
                return isinstance(data, dict) and isinstance(data.get("values"), dict) and ("baseUrl" in data or isinstance(data.get("options"), list))
    except Exception:
        return False


# Keep the potentially sensitive player path entirely inside the page.
_STREMIO = r"""
(() => {
  if (location.origin !== "https://web.stremio.com" || !location.hash.startsWith("#/player/"))
    return "player";
  const force = FORCE_FLAG;
  const hash = location.hash;
  const index = hash.indexOf("?");
  const path = index < 0 ? hash : hash.slice(0, index);
  const fields = index < 0 ? [] : hash.slice(index + 1).split("&");
  const kept = fields.filter(f => !new URLSearchParams(f).has("forceTranscoding"));
  if ((kept.length !== fields.length) === force) return "unchanged";
  if (force) kept.push("forceTranscoding=1");
  location.replace(path + (kept.length ? "?" + kept.join("&") : ""));
  return force ? "requested" : "restored";
})()
"""
