"""DeckSurf only persists explicitly bookmarked pages and layout preferences."""
import asyncio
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

    async def player_audio(self, token, level=None):
        if level is not None and (type(level) is not int or not 0 <= level <= 100):
            return None
        result = await self._request(token, "Runtime.evaluate", {
            "expression": _PLAYER.replace("LEVEL_VALUE", json.dumps(level)),
            "returnByValue": True,
        })
        data = (result or {}).get("result", {}).get("value")
        if not isinstance(data, dict):
            return None
        if data.get("found") is False:
            return {"found": False}
        if type(data.get("level")) is not int or not 0 <= data["level"] <= 100:
            return None
        return {"found": True, "level": data["level"],
                **{key: data.get(key) is True for key in ("muted", "paused", "aac", "ac3", "eac3")},
                "decoded": data.get("decoded") if type(data.get("decoded")) is bool else None}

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


# Only the fixed, bounded numeric volume is supplied by the UI. Never return page content.
_PLAYER = r"""
(() => {
  const level = LEVEL_VALUE;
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
  if (level !== null) {
    media.volume = level / 100;
    media.muted = level === 0;
  }
  const supports = codec => !!media.canPlayType('audio/mp4; codecs="' + codec + '"');
  return {
    found:true, muted:media.muted, paused:media.paused, level:Math.round(media.volume*100),
    decoded:typeof media.webkitAudioDecodedByteCount === 'number' ?
        media.webkitAudioDecodedByteCount > 0 : null,
    aac:supports("mp4a.40.2"), ac3:supports("ac-3"), eac3:supports("ec-3")
  };
})()
"""
