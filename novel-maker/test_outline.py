import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import editor
import outline


class OutlineTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        (self.root / "data").mkdir()
        (self.root / "source").mkdir()
        self.db = sqlite3.connect(self.root / "data/story.sqlite")
        self.addCleanup(self.db.close)
        self.db.executescript((editor.BASE / "schema.sql").read_text())
        self.event = dict(title="鍵", trigger="閉館の鐘", action="澪が鍵を返す", change="扉が閉まる")
        self.plan = dict(episode=1, revision=0, goal="再会", events=[self.event])

    def request(self, name, **kwargs):
        with self.db:
            return editor.action(self.root, self.db, "/outline/" + name, self.plan | kwargs)

    def test_isolation(self):
        self.request("save")
        self.assertEqual(self.request("load")["events"], [self.event])
        self.assertFalse(self.request("load", episode=2)["events"])
        self.assertIn("扉が閉まる", outline.for_writing(self.root, 1))
        self.assertEqual(self.db.execute("SELECT count(*) FROM facts").fetchone()[0], 0)
        self.assertEqual(self.db.execute("SELECT count(*) FROM scenes").fetchone()[0], 0)
        with self.assertRaises(ValueError):
            self.request("save", events=[])
        self.assertEqual(self.request("load")["events"], [self.event])

    def test_suggestions(self):
        for name in ("book.txt", "style.md"):
            (self.root / "source" / name).write_text("除外する文章")
        context = {"facts": ["設定A"], "last": "除外する文章", "summaries": ["要約A"]}
        for mode, n in [("next", 3), ("sequence", 4)]:
            with patch("rewrite.fetch_context", return_value=context), patch(
                "editor.ask", return_value=json.dumps([self.event] * n)
            ) as ask:
                self.assertEqual(len(self.request("suggest", mode=mode)["events"]), n)
                prompt = ask.call_args.args[0]
                for word in ("設定A", "要約A", "再会", "扉が閉まる"):
                    self.assertIn(word, prompt)
                self.assertNotIn("除外する文章", prompt)
                self.assertEqual(self.request("load")["revision"], 0)

    def test_bad_input(self):
        for bad in ({"episode": -1}, {"events": [{}]}, {"events": [self.event]*51}):
            with self.assertRaises(ValueError):
                self.request("save", **bad)
