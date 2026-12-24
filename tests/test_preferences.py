import sys
import tempfile
import types
import unittest

sys.modules["decky"] = types.SimpleNamespace()
import main


class Preferences(unittest.IsolatedAsyncioTestCase):
    async def test_round_trip(self):
        with tempfile.TemporaryDirectory() as folder:
            main.decky.DECKY_PLUGIN_SETTINGS_DIR = folder
            plugin = main.Plugin()
            await plugin._main()
            await plugin.save_preferences({"bookmarks": ["https://example.org/"], "size": 37, "history": ["private"]})
            self.assertEqual(await plugin.read_preferences(), {"bookmarks": ["https://example.org/"], "size": 37, "corner": 0})
            plugin.path.write_text("invalid")
            self.assertEqual(await plugin.read_preferences(), main.clean({}))

    def test_bad_values(self):
        for value in ({"size": 80}, {"corner": -1}, {"bookmarks": ["file:///tmp"]},
                      {"bookmarks": ["https://user:pass@example.org"]}):
            with self.assertRaises(ValueError):
                main.clean(value)

    def test_viewport(self):
        for size in (25, 50, 75, 110, 150, 200):
            method, params = main.viewport(410, 231, size)
            self.assertEqual(method, "Emulation.setDeviceMetricsOverride")
            for key, pixels in (("width",410), ("height",231)):
                self.assertAlmostEqual(params[key]*params["scale"],pixels,delta=1)
        self.assertEqual(main.viewport(410,231,100),("Emulation.clearDeviceMetricsOverride",{}))
        for value in (0,-1,201,True,0.5):
            with self.assertRaises(ValueError):
                main.viewport(410,231,value)

    def test_only_own_blank_view(self):
        token="a"*32
        view=dict(type="page",url="about:blank#decksurf-"+token,id="target")
        self.assertEqual(main.owned_target([view],token),"target")
        self.assertIsNone(main.owned_target([view,view],token))
        self.assertIsNone(main.owned_target([dict(view,url="https://example.org")],token))
        self.assertIsNone(main.owned_target([dict(view,id="../other")],token))

class Stremio(unittest.IsolatedAsyncioTestCase):
    async def test_service_and_retry(self):
        from unittest.mock import AsyncMock, patch
        plugin = main.Plugin()
        with tempfile.TemporaryDirectory() as folder:
            main.decky.DECKY_PLUGIN_SETTINGS_DIR = folder
            await plugin._main()
            plugin.ws = True
            plugin.token = "tab"
            plugin._request = AsyncMock(return_value={"result": {"value": "restored"}})
            with patch("main.service_ready", return_value=False) as ready, \
                    patch("main.server_command", return_value=("flatpak", "run")), \
                    patch("main.asyncio.create_subprocess_exec") as launch, \
                    patch("main.os.geteuid", return_value=1000):
                self.assertEqual(await plugin.stremio("other", "start"), "unavailable")
                self.assertEqual(await plugin.stremio("tab", "force"), "offline")
                plugin._request.assert_not_called()
                self.assertEqual(await plugin.stremio("tab", "auto"), "restored")
                launch.assert_not_called()
                ready.side_effect = [False, True, True, True]
                self.assertEqual(await plugin.stremio("tab", "start"), "started")
                self.assertEqual(await plugin.stremio("tab", "start"), "online")
                launch.assert_awaited_once()
                self.assertEqual(launch.await_args.args, ("flatpak", "run"))
                plugin._request.return_value = {"result": {"value": "private page data"}}
                self.assertEqual(await plugin.stremio("tab", "force"), "unavailable")

    async def test_flatpak_selection(self):
        from unittest.mock import AsyncMock, Mock, patch
        missing = Mock(returncode=1, communicate=AsyncMock(return_value=(None, b"not installed")))
        found = Mock(returncode=0, communicate=AsyncMock(return_value=(None, b"")))
        with patch("main.asyncio.create_subprocess_exec", side_effect=[
                found, missing, found, missing, missing]):
            cmd = await main.server_command({})
            self.assertIn("--command=/app/share/stremio-service/stremio-runtime", cmd)
            self.assertEqual(cmd[-2:], ("com.stremio.Service", "/app/share/stremio-service/server.js"))
            cmd = await main.server_command({})
            self.assertEqual(cmd[-2:], ("com.stremio.Stremio", "/app/libexec/stremio/server.js"))
            self.assertIsNone(await main.server_command({}))

    async def test_start_failures(self):
        from unittest.mock import Mock, patch
        plugin = main.Plugin()
        with tempfile.TemporaryDirectory() as folder:
            main.decky.DECKY_PLUGIN_SETTINGS_DIR = folder
            await plugin._main()
            plugin.ws = True
            plugin.token = "tab"
            with patch("main.os.geteuid", return_value=1000), patch("main.service_ready", return_value=False), \
                    patch("main.server_command", side_effect=[None, OSError(), ("flatpak",)]), \
                    patch("main.asyncio.create_subprocess_exec", return_value=Mock(returncode=1)):
                for expected in ("missing", "flatpak", "exit:1"):
                    self.assertEqual(await plugin.stremio("tab", "start"), expected)
