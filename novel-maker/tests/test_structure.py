import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

from backend import editor, structure, outline
from backend.paths import SCHEMA


class StructureTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        (self.root / "data").mkdir()
        self.db = sqlite3.connect(self.root / "data/story.sqlite")
        self.addCleanup(self.db.close)
        self.db.executescript(SCHEMA.read_text())
        self.sheet = structure.read(self.db)
        self.sheet["beats"][0].update(text="差出人を伏せる", start=1, end=2)
        self.sheet["beats"][14].update(text="署名して送る", start=10)
        self.event = dict(title="封筒", trigger="朝", action="書く", change="届く")
        self.plan = dict(episode=1, goal="", events=[self.event], revision=0)

    def call(self, route, body):
        with self.db:
            return editor.action(self.root,self.db,route,body)

    def test_persistence_and_isolation(self):
        self.call("/outline/save",self.plan)
        self.call("/structure/save",self.sheet)
        with self.assertRaises(ValueError):
            self.call("/structure/save",self.sheet)
        self.assertEqual(self.call("/structure/load",{})["revision"],1)
        self.assertEqual(outline.read(self.db,1)["revision"],1)
        self.assertTrue(structure.for_episode(self.db,2))
        self.assertFalse(structure.for_episode(self.db,3))
        self.assertIn("差出人を伏せる",outline.for_writing(self.root,1))
        self.assertNotIn("署名して送る",outline.for_writing(self.root,1))
        with patch("backend.mcp_client.fetch_context",return_value={"facts":[]}), patch(
                "backend.editor.ask",return_value="書き出し") as ask:
            self.call("/outline/preview",self.plan | dict(mode="opening",opening="朝"))
            self.assertIn("差出人を伏せる",ask.call_args.args[0])
            self.assertNotIn("署名して送る",ask.call_args.args[0])

    def test_invalid_range(self):
        for start,end in [(2,1),(0,4),(-1,2),(True,1),(1,11)]:
            self.sheet["beats"][0].update(start=start,end=end)
            with self.assertRaises(ValueError):
                self.call("/structure/save",self.sheet|dict(total=10))

    @patch("backend.mcp_client.fetch_context",return_value={"facts":[]})
    def test_ai_proposal_and_review(self,context):
        self.call("/outline/save",self.plan)
        items = [dict(id=i,text=f"案{i}") for i in range(2,15)]
        with patch("backend.editor.ask",return_value=json.dumps(items)) as ask:
            self.assertEqual(self.call("/structure/suggest",self.sheet)["items"],items)
            self.assertIn("署名して送る",ask.call_args.args[0])
            self.assertIn("封筒",ask.call_args.args[0])
            ask.return_value = '[{"id":1,"text":"別の冒頭"}]'
            with self.assertRaises(ValueError):
                self.call("/structure/suggest",self.sheet)
            self.assertEqual(self.call("/structure/suggest",self.sheet|dict(target=1))["items"][0]["id"],1)
            ask.return_value="結末と対比"
            self.assertEqual(self.call("/structure/review",self.sheet)["review"],ask.return_value)
            self.assertEqual(structure.read(self.db)["revision"],0)
