"""DeckySurf only persists explicitly bookmarked pages and layout preferences."""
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


class _ViewConnection:
    """One owned browser target. A slow or broken tab never blocks its siblings."""

    def __init__(self):
        self.lock = asyncio.Lock()
        self.http = self.ws = None
        self.serial = 0
        self.closed = False

    async def _disconnect(self):
        if self.http:
            await self.http.close()
        self.http = self.ws = None

    async def close(self):
        self.closed = True
        async with self.lock:
            await self._disconnect()

    async def bind(self, token):
        async with self.lock:
            if self.closed:
                return False
            if self.ws is not None:
                return True
            try:
                # Decky ships aiohttp. Keep ordinary browsing usable without it.
                import aiohttp
                self.http = aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=1))
                for _ in range(12):
                    if self.closed:
                        break
                    async with self.http.get(f"http://{_CEF}/json", allow_redirects=False) as response:
                        target = owned_target(await response.json(content_type=None), token)
                    if target:
                        self.ws = await asyncio.wait_for(self.http.ws_connect(
                            f"ws://{_CEF}/devtools/page/" + target), 1)
                        return not self.closed
                    await asyncio.sleep(.075)
            except Exception:
                pass
            await self._disconnect()
            return False

    async def request(self, method, params):
        async with self.lock:
            if self.closed or not self.ws:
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


class Plugin:
    async def _main(self):
        folder = Path(decky.DECKY_PLUGIN_SETTINGS_DIR)
        folder.mkdir(parents=True, exist_ok=True)
        self.mix_lock = asyncio.Lock()
        self.views = {}
        self.unloading = False
        self.originals = {}
        self.path = folder / "preferences.json"
        if folder.name == "DeckySurf" and not self.path.exists():
            self._import_decksurf(folder.parent / "DeckSurf" / "preferences.json")

    def _import_decksurf(self, legacy):
        """Copy validated settings from our old plugin once, leaving the original intact."""
        try:
            if legacy.parent.is_symlink() or legacy.is_symlink() or not legacy.is_file():
                return
            prefs = clean(json.loads(legacy.read_text(encoding="utf-8")))
            with self.path.open("x", encoding="utf-8") as target:
                json.dump(prefs, target)
        except (OSError, ValueError, RecursionError):
            # A missing or unreadable legacy file must not block a fresh install.
            pass

    async def _unload(self):
        async with self.mix_lock:
            self.unloading = True
            views, self.views = self.views, {}
            await self._restore_game_audio()
        await asyncio.gather(*(view.close() for view in views.values()))

    async def bind_view(self, token):
        if not isinstance(token, str) or not re.fullmatch(r"[a-f0-9]{32}", token):
            return False
        async with self.mix_lock:
            if self.unloading:
                return False
            view = self.views.get(token)
            if view is None:
                if len(self.views) >= 4:
                    return False
                self.views[token] = view = _ViewConnection()
        return await view.bind(token)

    async def release_view(self, token, closing=True):
        if not isinstance(token, str):
            return False
        restored = True
        async with self.mix_lock:
            # A debugger timeout still leaves a live browser tab and mixer.
            view = self.views.pop(token, None) if closing else self.views.get(token)
            if view and not self.views:
                restored = await self._restore_game_audio()
        if view:
            await view.close()
        return restored

    async def _restore_game_audio(self):
        # Caller holds mix_lock so a delayed write cannot overwrite the reset.
        if not self.originals:
            return True
        try:
            live = {entry["key"]: (index, channels) for entry, index, channels in
                    game_streams(json.loads(await pactl("-f", "json", "list", "sink-inputs")))}
        except (OSError, ValueError, asyncio.TimeoutError):
            return False
        for key, original in list(self.originals.items()):
            if key in live:
                index, channels = live[key]
                if original.keys() != channels.keys():
                    continue
                try:
                    await pactl("set-sink-input-volume", str(index),
                                *(str(original[channel]) for channel in channels))
                except (OSError, asyncio.TimeoutError):
                    continue
            # A vanished stream must never be restored by index alone.
            del self.originals[key]
        return not self.originals

    async def scale_view(self, token, width, height, percent):
        method, params = viewport(width, height, percent)
        return await self._request(token, method, params) is not None

    async def game_audio(self, key=None, level=None, token=None):
        """Only change an explicitly selected, still matching playback stream."""
        if key is not None and (not isinstance(key, str) or type(level) is not int or not 0 <= level <= 100):
            return {"error": "invalid"}
        async with self.mix_lock:
            try:
                if key is not None and (not isinstance(token, str) or token not in self.views):
                    return {"error": "gone"}
                streams = game_streams(json.loads(await pactl("-f", "json", "list", "sink-inputs")))
                if key is None:
                    return {"streams": [entry for entry, _, _ in streams]}
                for entry, index, channels in streams:
                    if entry["key"] == key:
                        await pactl("set-sink-input-volume", str(index), f"{level}%")
                        self.originals.setdefault(key, channels)
                        return {"ok": True}
                return {"error": "gone"}
            except (OSError, ValueError, asyncio.TimeoutError):
                return {"error": "unavailable"}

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

    async def _request(self, token, method, params):
        view = self.views.get(token) if isinstance(token, str) else None
        return await view.request(method, params) if view else None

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
               and t.get("url") == "about:blank#deckysurf-" + token]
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

async def pactl(*args):
    runtime = f"/run/user/{os.geteuid()}"
    proc = await asyncio.create_subprocess_exec(
        "/usr/bin/pactl", *args, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL,
        env={"HOME": os.path.expanduser("~"), "XDG_RUNTIME_DIR": runtime,
             "PULSE_SERVER": f"unix:{runtime}/pulse/native", "LC_ALL": "C.UTF-8"})
    try:
        data, _ = await asyncio.wait_for(proc.communicate(), 2)
    except asyncio.TimeoutError:
        if proc.returncode is None:
            proc.kill()
        await proc.wait()
        raise
    if proc.returncode:
        raise OSError("Mixer unavailable")
    return data


def game_streams(rows):
    if not isinstance(rows, list):
        raise ValueError("Invalid mixer response")
    for row in rows:
        if not isinstance(row, dict):
            continue
        props, index, volume = row.get("properties"), row.get("index"), row.get("volume")
        if not isinstance(props, dict) or type(index) is not int or index < 0 or not isinstance(volume, dict):
            continue
        binary = str(props.get("application.process.binary") or "").split("/")[-1]
        name = str(props.get("application.name") or binary or "Audio")
        if props.get("media.role") in ("event", "notification", "phone", "communication"):
            continue
        if any(v.lower() in ("steam", "steamwebhelper", "steam webhelper", "steam client webhelper",
                             "discord", "discordcanary", "discordptb") for v in (binary, name)):
            continue
        values = [ch.get("value") for ch in volume.values() if isinstance(ch, dict)]
        if len(values) != len(volume) or not values or any(type(v) is not int or v < 0 for v in values):
            continue
        # PipeWire's serial differentiates recycled node IDs. Do not expose media titles.
        identity = [index, props.get("object.serial"), props.get("application.process.id"), binary, name]
        label = " ".join(name.split())[:48] + f" · #{index}"
        yield {"key": json.dumps(identity), "name": label, "level": round(max(values)*100/65536),
               "muted": row.get("mute") is True}, index, dict(zip(volume, values))
