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


class Mixer(unittest.IsolatedAsyncioTestCase):
    async def test_only_selected_stream_and_reject_reused_index(self):
        from unittest.mock import patch
        import json
        plugin = main.Plugin()
        with tempfile.TemporaryDirectory() as folder:
            main.decky.DECKY_PLUGIN_SETTINGS_DIR = folder
            await plugin._main()
            plugin.mix_token = "tab"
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
        from unittest.mock import patch
        import json
        with tempfile.TemporaryDirectory() as folder:
            main.decky.DECKY_PLUGIN_SETTINGS_DIR = folder
            plugin = main.Plugin()
            await plugin._main()
            plugin.mix_token = "tab"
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
                await plugin.release_view("tab",False)
                await plugin.release_view("stale")
                self.assertEqual(writes,[])
                rows[2]["properties"]["object.serial"] = "new"
                self.assertTrue(await plugin.release_view("tab"))
                self.assertEqual(writes,[("set-sink-input-volume","4","65536","65536"),
                                         ("set-sink-input-volume","5","65536","32000")])
                self.assertEqual(await plugin.game_audio(keys[0],20,"tab"),{"error":"gone"})
                writes.clear()
                await plugin._unload()
                self.assertEqual(writes,[])
                plugin.mix_token = "next"
                await plugin.game_audio(keys[1],5,"next")
                await plugin._unload()
                self.assertEqual(writes[-1],("set-sink-input-volume","5","65536","32000"))
