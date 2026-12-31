import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock

from backend import editor, feedback
from backend.ai import Engines
from backend.paths import SCHEMA


class FeedbackTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.executescript(SCHEMA.read_text())
        self.engines = Engines(Mock(return_value="短い会話を生かす"), Mock(return_value="本文"))
        self.file = self.root / "manuscript/rewrite/episode-001-a.md"
        self.file.parent.mkdir(parents=True)
        self.file.write_text("# 一話\n\n港の鐘。\n「おはよう」")

        self.other = self.file.with_name("episode-002-b.md")
        self.other.write_text("# 二話\n" + "灯台。" * 300 + "\n終わり。")

    def call(self, action, **data):
        with self.db:
            return editor.action(self.root,self.db,"/feedback/"+action,data,engines=self.engines)

    def test_ratings(self):
        a,b = sorted(self.call("load")["cards"], key=lambda c:c["draft"])
        with self.assertRaises(ValueError):
            self.call("suggest")
        for card, vote in [(a,-1),(b,1)]:
            self.call("vote",key=card["key"],vote=vote,note="文の長さ")
        proposal = self.call("suggest")
        prompt = self.engines.assistant.call_args.args[0]
        samples = json.loads(prompt.splitlines()[-1])
        self.assertEqual(samples["なし"],[[self.file.read_text(),"文の長さ"]])
        self.assertEqual(samples["あり"],[[self.other.read_text(),"文の長さ"]])
        self.assertEqual(feedback.guidance(self.db),"")
        self.call("save",revision=0,**proposal)
        with self.assertRaises(ValueError):
            self.call("save",revision=0,body="上書き")
        self.engines.story(self.db,"/outline/write",None,"執筆")
        text = self.engines.writer.call_args.args[0]
        self.assertIn(proposal["body"],text)
        self.assertNotIn("港の鐘",text)
        self.engines.story(self.db,"/outline/suggest","next","案")
        self.assertNotIn(proposal["body"],self.engines.assistant.call_args.args[0])
        self.call("save",revision=1,body="")
        self.assertEqual(feedback.guidance(self.db),"")
        self.assertEqual(self.file.read_text(),"# 一話\n\n港の鐘。\n「おはよう」")

    def test_edit_and_undo(self):
        a,b = sorted(self.call("load")["cards"], key=lambda c:c["draft"])
        for card in [a,b]:
            self.call("vote", key=card["key"],vote=1,note="")
        self.file.write_text("変更後\n「おはよう」")
        self.assertEqual({c["draft"]:c["vote"] for c in self.call("load")["cards"]},
                         {self.file.name:0,self.other.name:1})
        self.call("vote",key=b["key"],vote=0,note="")
        with self.assertRaises(ValueError):
            self.call("suggest")
        self.file.unlink()
        self.other.unlink()
        self.assertEqual(self.call("load")["cards"],[])
