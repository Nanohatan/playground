import sqlite3
import tempfile
import threading
import unittest
from pathlib import Path

from backend import feedback, trials
from backend.paths import SCHEMA


class TrialTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.path = self.root / "story.sqlite"
        self.db = sqlite3.connect(self.path)
        self.db.row_factory = sqlite3.Row
        self.addCleanup(self.db.close)
        self.db.executescript(SCHEMA.read_text())
        self.runner = trials.Runner()
        self.body = dict(theme="橋の上で再会",target=100,length=800)

    def request(self, action, generate=None, writer="codex", **fields):
        with self.db:
            return self.runner.handle(self.db,self.path,action,self.body | fields,writer,generate)

    def wait(self):
        self.runner.thread.join(10)
        self.assertFalse(self.runner.busy())
        return self.request("status")["batch"]

    def test_hundred(self):
        prompts=[]
        def generate(prompt):
            prompts.append(prompt)
            return "試作"+str(len(prompts))
        self.request("start",generate)
        self.assertEqual(self.wait()["done"],100)
        self.assertEqual(len(set(prompts)),100)
        self.assertTrue(all(self.body["theme"] in prompt for prompt in prompts))
        cards=list(feedback.cards(self.root,self.db))
        self.assertEqual(len(cards),100)
        self.assertEqual(cards[-1]["text"],"試作100")
        self.assertFalse((self.root/"manuscript").exists())
        feedback.handle(self.root,self.db,"/feedback/vote",dict(key=cards[0]["key"],vote=1,note=""),None)
        self.assertEqual(next(feedback.cards(self.root,self.db))["vote"],1)

    def test_pause_resume_and_finish(self):
        resume = threading.Event()
        entered = threading.Event()
        def slow(prompt):
            entered.set()
            resume.wait(3)
            return "最初の一本"
        item=self.request("start",slow)["batch"]
        key=item["id"]
        self.assertTrue(entered.wait(2))
        with self.assertRaises(ValueError):
            self.request("start",slow)
        self.request("pause",id=key)
        resume.set()
        self.assertEqual(self.wait()["done"],1)
        self.runner=trials.Runner()
        with self.assertRaises(ValueError):
            self.request("resume",slow,"gemma",id=key)
        self.request("resume",lambda p:"二本目",id=key)
        item=self.wait()
        self.assertEqual(item["done"],2)
        self.assertTrue(item["error"])
        self.assertEqual(self.request("finish",id=key)["batch"]["target"],2)
        self.request("start",lambda p:"別のテーマ",target=1)
        self.assertEqual(self.wait()["done"],1)
        self.assertEqual(len(list(feedback.cards(self.root,self.db))),3)

    def test_validation(self):
        for fields in [dict(target=101),dict(theme=""),dict(length=0),dict(target=True)]:
            with self.assertRaises(ValueError):
                self.request("start",**fields)
