import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from backend import directions, editor
from backend.paths import SCHEMA


class DirectionTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        (self.root/"data").mkdir()
        self.db = sqlite3.connect(self.root/"data/story.sqlite")
        self.addCleanup(self.db.close)
        self.db.row_factory = sqlite3.Row
        self.db.executescript(SCHEMA.read_text())

    def call(self, route, **body):
        with self.db:
            return editor.action(self.root, self.db, route, body)

    def test_links_and_backup(self):
        self.call("/character/create",token=editor.snapshot(self.db)[0],name="澪",values={})
        person=self.db.execute("SELECT id FROM entities").fetchone()[0]
        truth=self.call("/truths/save",statement="真相")["id"]
        body=dict(title="告白",goal="誤解を解く",people=[person],truth=truth)
        key=self.call("/directions/save",**body)["id"]
        with self.assertRaises(ValueError):
            self.call("/truths/delete",id=truth,revision=1)
        self.call("/character/save",token=editor.snapshot(self.db)[0],name="澪",newName="灯",values={})
        item=directions.context(self.db,"planning")[0]
        self.assertEqual(item["人物"],["灯"])
        self.assertEqual(item["関連する真実"],"真相")
        saved=self.call("/backup/manual",confirm="manual")["saved"]
        self.call("/directions/delete",id=key,revision=1)
        self.assertFalse(directions.read(self.db))
        self.call("/backup/restore",confirm="restore",name=saved)
        self.assertEqual(directions.context(self.db,"planning"),[item])

    def test_visibility(self):
        body=dict(title="将来の方針",goal="最終的に離反")
        key=self.call("/directions/save",**body)["id"]
        self.assertEqual(directions.context(self.db),[])
        self.call("/directions/save",id=key,revision=1,scope="疑念を抱く",**body)
        self.assertEqual(directions.context(self.db),[{"今回の範囲":"疑念を抱く"}])
        with self.assertRaises(ValueError):
            self.call("/directions/save",id=key,revision=1,**body)
        for rev,status in enumerate(("保留","完了"),2):
            self.call("/directions/save",id=key,revision=rev,status=status,limits="制約",**body)
            self.assertFalse(directions.context(self.db,"planning"))
            self.assertFalse(directions.context(self.db))
        with patch("backend.editor.ask",return_value="回答") as ask:
            self.call("/consult/chat",question="今後は？",revision=0)
            self.assertIn("最終的に離反",ask.call_args.args[0])

    def test_invalid(self):
        for values in (dict(title=" "),dict(goal=""),dict(people=[100]),dict(truth="invalid"),dict(status="x")):
            with self.assertRaises(ValueError):
                self.call("/directions/save",**(dict(title="題",goal="結果")|values))
        self.assertEqual(directions.read(self.db),[])
