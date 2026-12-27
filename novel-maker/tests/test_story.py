import os
import tempfile
import unittest
from backend.paths import SCHEMA
from pathlib import Path

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

from rewrite import fetch_context, parse_context


class StoryTest(unittest.IsolatedAsyncioTestCase):
    async def test_story(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "source").mkdir()
            (root / "source/example.md").write_text("澪は港にいる。")
            params = StdioServerParameters(command="python", args=["server.py"],
                                           env={"STORY_ROOT": tmp, "PATH": os.environ["PATH"]})
            async with stdio_client(params) as streams, ClientSession(*streams) as client:
                await client.initialize()
                fact = dict(subject="澪", kind="人物", predicate="現在地", value="港")
                seed = dict(revision=-1, summary="夜勤", facts=[fact])
                self.assertFalse((await client.call_tool("submit", seed)).isError)
                self.assertTrue((await client.call_tool("submit", seed)).isError)
                scene = dict(revision=0, summary="移動", body="受信室に入った。",
                             facts=[dict(fact, value="受信室")])
                bad = dict(scene, facts=[fact, fact])
                self.assertTrue((await client.call_tool("submit", bad)).isError)
                self.assertFalse((await client.call_tool("submit", scene)).isError)
                path = root / "manuscript/scene-001.md"
                self.assertEqual(path.read_text(), scene["body"])
            async with stdio_client(params) as streams, ClientSession(*streams) as client:
                await client.initialize()
                result = parse_context(await client.call_tool("context", {}))
                self.assertEqual(result["revision"], 1)
                self.assertEqual(result["facts"][0]["value"], "受信室")
                self.assertEqual(result["last"], scene["body"])

    async def test_codex_read_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            params = StdioServerParameters(
                command="python", args=["server.py", "--read-only"],
                env={"STORY_ROOT": tmp, "PATH": os.environ["PATH"]},
            )
            async with stdio_client(params) as streams, ClientSession(*streams) as client:
                await client.initialize()
                self.assertEqual([t.name for t in (await client.list_tools()).tools], ["context"])
                self.assertFalse((await client.call_tool("context", {})).isError)
            self.assertFalse((Path(tmp) / "data").exists())

            context = await fetch_context(Path(tmp))
            self.assertEqual(context["facts"], [])
            self.assertNotIn("source", context)
            self.assertFalse((Path(tmp) / "data").exists())

    async def test_confirmed_edit(self):
        import sqlite3
        from backend import editor

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "data").mkdir()
            (root / "source").mkdir()
            (root / "source/old.txt").write_text("旧稿本文")
            with sqlite3.connect(root / "data/story.sqlite") as db:
                db.row_factory = sqlite3.Row
                db.executescript(SCHEMA.read_text())
                token, _ = editor.snapshot(db)
            change = dict(subject="澪", kind="人物", predicate="一人称", value="私", target=None)
            await editor.save(root, token, [change])
            data = await fetch_context(root)
            self.assertEqual(data["facts"][0]["value"], "私")
            self.assertEqual(data["last"], "")
