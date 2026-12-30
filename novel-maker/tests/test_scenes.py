from contextlib import closing
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest

from backend import knowledge, scenes


class SceneTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.fact = dict(subject="澪",kind="人物",predicate="現在地",value="港",target=None)

    def packet(self, revision=-1, body="", facts=None):
        path = self.root / "proposal.json"
        with closing(scenes.connect(self.root)) as db:
            scenes.propose(self.root, db, path, dict(revision=revision,body=body,
                           summary="要約",facts=facts or [self.fact]))
        data = json.loads(path.read_text())
        path.unlink()
        return data

    def test_approval(self):
        seed = self.packet()
        self.assertIsNone(scenes.review(self.root,seed,lambda _:False))
        self.assertFalse((self.root/"data").exists())
        self.assertEqual(scenes.review(self.root,seed,lambda _:True),0)
        with self.assertRaises(ValueError):
            self.packet(0,"本文",[self.fact,self.fact])
        with self.assertRaises(ValueError):
            self.packet(0,"本文",[dict(self.fact,target="未登録")])
        proposal = self.packet(0,"本文",[dict(self.fact,value="受信室")])
        self.assertEqual(scenes.review(self.root,proposal,lambda _:True),1)
        self.assertEqual((self.root/"manuscript/scene-001.md").read_text(),"本文")
        with self.assertRaises(ValueError):
            scenes.review(self.root,proposal,lambda _:True)
        with closing(scenes.connect(self.root)) as db:
            self.assertEqual(scenes.context(self.root,db)["facts"][0]["value"],"受信室")
            self.assertEqual(db.execute("SELECT count(*) FROM edit_log").fetchone()[0],2)
            with self.assertRaises(sqlite3.OperationalError):
                db.execute("DELETE FROM facts")

    def test_conflict_during_review(self):
        scenes.review(self.root,self.packet(),lambda _:True)
        def race(_):
            with closing(scenes.connect(self.root,writable=True)) as db, db:
                knowledge.commit(db,knowledge.snapshot(db)[0],[dict(self.fact,value="駅")])
            return True
        with self.assertRaisesRegex(ValueError,"確認中"):
            scenes.review(self.root,self.packet(0,"本文"),race)
        self.assertFalse((self.root/"manuscript/scene-001.md").exists())
