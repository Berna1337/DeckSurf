import asyncio
import json
from pathlib import Path
import sys
import tempfile
import types
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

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

    async def test_upgrade_preserves_old_settings_once(self):
        with tempfile.TemporaryDirectory() as root:
            legacy = Path(root) / "DeckSurf" / "preferences.json"
            legacy.parent.mkdir()
            prefs = {"bookmarks": ["https://example.org/"], "corner": 3, "size": 37}
            source = json.dumps({**prefs, "history": ["private"]})
            legacy.write_text(source)
            main.decky.DECKY_PLUGIN_SETTINGS_DIR = str(Path(root) / "DeckySurf")
            plugin = main.Plugin()
            await plugin._main()
            self.assertEqual(await plugin.read_preferences(), prefs)
            self.assertEqual(json.loads(plugin.path.read_text()), prefs)
            self.assertEqual(legacy.read_text(), source)
            await plugin.save_preferences({})
            await plugin._main()
            self.assertEqual(await plugin.read_preferences(), main.clean({}))

    async def test_invalid_legacy_settings_are_ignored(self):
        with tempfile.TemporaryDirectory() as root:
            legacy = Path(root) / "DeckSurf" / "preferences.json"
            legacy.parent.mkdir()
            main.decky.DECKY_PLUGIN_SETTINGS_DIR = str(Path(root) / "DeckySurf")
            for value in ("bad json", '{"bookmarks":["file:///not-allowed"]}'):
                legacy.write_text(value)
                plugin = main.Plugin()
                await plugin._main()
                self.assertFalse(plugin.path.exists())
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
        view=dict(type="page",url="about:blank#deckysurf-"+token,id="target")
        self.assertEqual(main.owned_target([view],token),"target")
        self.assertIsNone(main.owned_target([view,view],token))
        self.assertIsNone(main.owned_target([dict(view,url="https://example.org")],token))
        self.assertIsNone(main.owned_target([dict(view,id="../other")],token))


class Views(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        main.decky.DECKY_PLUGIN_SETTINGS_DIR = folder.name
        self.plugin = main.Plugin()
        await self.plugin._main()
        self.addAsyncCleanup(self.plugin._unload)

    async def test_independent_connections_and_limit(self):
        tokens = [c * 32 for c in "abcde"]
        targets = [dict(type="page", url="about:blank#deckysurf-" + t, id=f"tab{i}")
                   for i, t in enumerate(tokens)]
        sessions = []
        def session(**kwargs):
            client = MagicMock()
            client.get.return_value.__aenter__.return_value.json = AsyncMock(return_value=targets)
            client.close = AsyncMock()
            client.ws_connect = AsyncMock(return_value=AsyncMock())
            sessions.append(client)
            return client

        module = types.SimpleNamespace(ClientSession=session, ClientTimeout=MagicMock())
        with patch.dict(sys.modules, {"aiohttp": module}):
            self.assertTrue(all(await asyncio.gather(*(self.plugin.bind_view(t) for t in tokens[:4]))))
            self.assertFalse(await self.plugin.bind_view(tokens[4]))
            self.assertEqual(len(sessions), 4)
            for i, client in enumerate(sessions):
                self.assertTrue(client.ws_connect.await_args.args[0].endswith(f"/page/tab{i}"))
                client.close.assert_not_awaited()

            sockets = [client.ws_connect.return_value for client in sessions]
            sockets[0].receive_json.return_value = {"id": 1, "result": {}}
            audio = {"found": True, "muted": False, "level": 52}
            sockets[1].receive_json.return_value = {"id": 1, "result": {"result": {"value": audio}}}
            self.assertTrue(await self.plugin.scale_view(tokens[0], 300, 180, 75))
            self.assertEqual(await self.plugin.player_audio(tokens[1]), audio)
            self.assertEqual(sockets[0].send_json.await_args.args[0]["method"], "Emulation.setDeviceMetricsOverride")
            self.assertEqual(sockets[1].send_json.await_args.args[0]["method"], "Runtime.evaluate")

            sockets[2].receive_json.side_effect = OSError("closed")
            self.assertIsNone(await self.plugin.player_audio(tokens[2]))
            sessions[2].close.assert_awaited_once()
            self.assertTrue(await self.plugin.release_view(tokens[0]))
            sessions[0].close.assert_awaited_once()
            self.assertIsNone(await self.plugin.player_audio(tokens[0]))
            self.assertTrue(await self.plugin.bind_view(tokens[4]))
            sessions[1].close.assert_not_awaited()
            sessions[3].close.assert_not_awaited()
            await self.plugin._unload()
            for client in sessions:
                client.close.assert_awaited_once()
            self.assertFalse(await self.plugin.bind_view(tokens[0]))

    async def test_release_during_bind_does_not_resurrect_closed_view(self):
        token = "a" * 32
        entered, resume = asyncio.Event(), asyncio.Event()
        async def delay(**kwargs):
            entered.set()
            await resume.wait()
            return []
        client = MagicMock()
        client.get.return_value.__aenter__.return_value.json = delay
        client.close = AsyncMock()
        module = types.SimpleNamespace(ClientSession=MagicMock(return_value=client), ClientTimeout=MagicMock())
        with patch.dict(sys.modules, {"aiohttp": module}):
            binding = asyncio.create_task(self.plugin.bind_view(token))
            await asyncio.wait_for(entered.wait(), 1)
            closing = asyncio.create_task(self.plugin.release_view(token))
            await asyncio.sleep(0)
            resume.set()
            self.assertFalse(await binding)
            self.assertTrue(await closing)
            client.close.assert_awaited_once()
            self.assertIsNone(await self.plugin.player_audio(token))
            self.assertNotIn(token, self.plugin.views)


class Mixer(unittest.IsolatedAsyncioTestCase):
    async def test_only_selected_stream_and_reject_reused_index(self):
        import json
        plugin = main.Plugin()
        with tempfile.TemporaryDirectory() as folder:
            main.decky.DECKY_PLUGIN_SETTINGS_DIR = folder
            await plugin._main()
            plugin.views["tab"] = main._ViewConnection()
            def stream(index, name, role="game"):
                return dict(index=index, properties={"application.name": name, "media.role": role,
                              "object.serial": "99", "media.name": "private title"},
                            volume={"front-left": {"value": 32768}})
            rows = [stream(4,"Game"),stream(5,"steamwebhelper"),stream(6,"Chat","phone"),
                    stream(7,"Other"),stream(8,"Discord")]
            with patch("main.pactl",return_value=json.dumps(rows)) as command:
                streams = (await plugin.game_audio())["streams"]
                self.assertEqual([s["name"] for s in streams], ["Game · #4", "Other · #7"])
                self.assertEqual(streams[0]["level"], 50)
                self.assertNotIn("private title",str(streams))
                key = streams[0]["key"]
                self.assertEqual(await plugin.game_audio(key,35,"tab"), {"ok":True})
                command.assert_awaited_with("set-sink-input-volume","4","35%")
                command.reset_mock()
                for bad in (-1,101,False,"75"):
                    self.assertEqual(await plugin.game_audio(key,bad), {"error":"invalid"})
                command.assert_not_called()
                rows[0]["properties"]["object.serial"] = "100"
                command.return_value = json.dumps(rows)
                self.assertEqual(await plugin.game_audio(key,75,"tab"), {"error":"gone"})
                command.assert_awaited_once_with("-f","json","list","sink-inputs")
                command.side_effect = OSError()
                self.assertEqual(await plugin.game_audio(), {"error":"unavailable"})

    async def test_close_and_unload_restore_first_levels(self):
        import json
        with tempfile.TemporaryDirectory() as folder:
            main.decky.DECKY_PLUGIN_SETTINGS_DIR = folder
            plugin = main.Plugin()
            await plugin._main()
            plugin.views["tab"] = main._ViewConnection()
            rows = [dict(index=i, properties={"application.name":"Game", "object.serial":str(i)},
                         volume={"left":{"value":65536}, "right":{"value":right}})
                    for i, right in [(4,65536), (5,32000), (6,65536)]]
            writes = []
            async def mixer(*args):
                if args[0] == "-f":
                    return json.dumps(rows)
                writes.append(args)
            with patch("main.pactl", side_effect=mixer):
                keys = [s["key"] for s in (await plugin.game_audio())["streams"]]
                for key in keys:
                    await plugin.game_audio(key,40,"tab")
                rows[0]["volume"]["left"]["value"] = 26214
                await plugin.game_audio(keys[0],20,"tab")
                writes.clear()
                plugin.views["guide"] = main._ViewConnection()
                await plugin.release_view("tab",False)
                await plugin.release_view("stale")
                self.assertEqual(writes,[])
                rows[2]["properties"]["object.serial"] = "new"
                self.assertTrue(await plugin.release_view("tab"))
                self.assertEqual(writes, [])
                self.assertEqual(await plugin.game_audio(keys[0], 10, "tab"), {"error":"gone"})
                self.assertEqual(await plugin.game_audio(keys[0], 10, "guide"), {"ok":True})
                writes.clear()
                self.assertTrue(await plugin.release_view("guide"))
                self.assertEqual(writes,[("set-sink-input-volume","4","65536","65536"),
                                         ("set-sink-input-volume","5","65536","32000")])
                self.assertEqual(await plugin.game_audio(keys[0],20,"tab"),{"error":"gone"})
                writes.clear()
                await plugin._unload()
                self.assertEqual(writes,[])
                await plugin._main()
                plugin.views["next"] = main._ViewConnection()
                await plugin.game_audio(keys[1],5,"next")
                await plugin._unload()
                self.assertEqual(writes[-1],("set-sink-input-volume","5","65536","32000"))


class Updates(unittest.IsolatedAsyncioTestCase):
    def release(self, version, digest="a"*64):
        name = f"DeckySurf-{version}.zip"
        return {"tag_name": "v"+version, "assets": [{
            "name": name, "digest": "sha256:"+digest,
            "browser_download_url": f"https://github.com/Berna1337/DeckySurf/releases/download/v{version}/{name}"
        }]}

    def test_numeric_order_and_channels(self):
        releases = [self.release("0.1.0-alpha.9"), self.release("0.1.0-alpha.16"),
                    dict(self.release("1.0.0"), draft=True)]
        self.assertEqual(main.latest_package(releases, "0.1.0-alpha.8")[0], "0.1.0-alpha.16")
        self.assertIsNone(main.latest_package(releases, "0.1.0-alpha.16"))
        self.assertIsNone(main.latest_package(releases, "0.0.9"))
        releases.append(self.release("0.1.0"))
        self.assertEqual(main.latest_package(releases, "0.1.0-alpha.16")[0], "0.1.0")

    def test_reject_foreign_artifacts_and_missing_checksum(self):
        for key, value in (("browser_download_url","https://example.com/a.zip"), ("digest",None),
                           ("name","Other.zip")):
            release = self.release("0.1.0-alpha.17")
            release["assets"][0][key] = value
            with self.assertRaises(ValueError):
                main.latest_package([release], "0.1.0-alpha.16")

    async def test_stages_only_checked_release(self):
        import hashlib
        import io
        import os
        import zipfile
        version = "0.1.0-alpha.17"
        data = io.BytesIO()
        with zipfile.ZipFile(data,"w") as archive:
            for file, body in {"plugin.json":'{"name":"DeckySurf"}',
                               "package.json":json.dumps({"version":version}),
                               "main.py":"test","dist/index.js":"test"}.items():
                archive.writestr("DeckySurf/"+file,body)
        blob = data.getvalue()
        digest = hashlib.sha256(blob).hexdigest()
        with tempfile.TemporaryDirectory() as root, patch.dict(os.environ, {
            "DECKY_PLUGIN_DIR":root, "DECKY_PLUGIN_RUNTIME_DIR":root
        }), patch("main.github_bytes", new_callable=AsyncMock) as fetch:
            main.decky.DECKY_PLUGIN_SETTINGS_DIR = root
            Path(root,"package.json").write_text('{"version":"0.1.0-alpha.16"}')
            plugin = main.Plugin()
            await plugin._main()
            fetch.side_effect = [json.dumps([self.release(version,digest)]),blob+b"bad",blob]
            self.assertEqual(await plugin.check_update(),{"status":"available","version":version})
            self.assertEqual(await plugin.prepare_update("other"),{"status":"expired"})
            plugin.views["active"] = main._ViewConnection()
            self.assertEqual(await plugin.prepare_update(version),{"status":"busy"})
            await plugin.release_view("active")
            self.assertEqual(await plugin.prepare_update(version),{"status":"invalid"})
            target = Path(root,"DeckySurf-update.zip")
            self.assertFalse(target.exists())
            self.assertEqual(await plugin.prepare_update(version),{
                "status":"ready","artifact":"file://"+str(target),"digest":digest})
            self.assertEqual(target.read_bytes(),blob)
