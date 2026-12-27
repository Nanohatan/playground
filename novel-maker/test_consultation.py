import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import editor
import relations
import backups


class ConsultationTest(unittest.TestCase):
    def setUp(self):
        folder=tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root=Path(folder.name)
        (self.root/"data").mkdir()
        self.db=sqlite3.connect(self.root/"data/story.sqlite")
        self.addCleanup(self.db.close)
        self.db.row_factory=sqlite3.Row
        self.db.executescript((editor.BASE/"schema.sql").read_text())
        with self.db:
            editor.commit(self.db,editor.snapshot(self.db)[0],[
                dict(subject="澪",kind="人物",predicate="出身",value="港",target=None)])
        self.doc=editor.action(self.root,self.db,"/draft/create",dict(episode=1,body="一行目\n澪は港で育った。"))
        self.answer="山に移す場合の仮説"
        self.before=editor.snapshot(self.db)[0]

    def call(self,op,**args):
        with self.db, patch("editor.ask",return_value=self.answer) as ask:
            result=editor.action(self.root,self.db,"/consult/"+op,args)
            if ask.called:
                self.prompt=ask.call_args.args[0]
            return result

    def test_history_and_evidence(self):
        thread=self.call("chat",revision=0,question="出身を山に変えたい")
        self.assertNotIn("澪は港で育った",self.prompt)
        key=thread["id"]
        self.answer=json.dumps(dict(items=[
            dict(id=1,priority="必須",after="山",reason="出身地"),
            dict(id=2,priority="要相談",quote="澪は港で育った。",after="山で育った。",reason="経歴")],
            questions=["幼少期は維持する？"]))
        result=self.call("plan",id=key,revision=1,includeText=True)
        self.assertIn("山に移す場合の仮説",self.prompt)
        items=result["plans"][0]["items"]
        self.assertEqual(items[0]["before"],"港")
        self.assertEqual(items[1]["source"]["line"],2)
        self.assertFalse(self.call("load",id=key)["stale"])
        self.call("plan",id=key,revision=2,includeText=True,question="幼少期は維持")
        self.assertEqual(len(self.call("load",id=key)["plans"]),2)
        self.assertEqual(editor.snapshot(self.db)[0],self.before)
        self.assertEqual(relations.facts(self.db)[0]["value"],"港")
        path=self.root/"manuscript/rewrite"/self.doc["id"]
        self.assertEqual(path.read_text(),self.doc["body"])
        path.write_text("原稿を変更")
        self.assertTrue(self.call("load",id=key)["stale"])
        with self.assertRaises(ValueError):
            self.call("plan",id=key,revision=3,includeText=True)
        self.assertEqual(self.call("load",id=key)["revision"],3)

    def test_isolation(self):
        t=self.call("chat",revision=0,question="相談")
        with self.assertRaises(ValueError):
            self.call("chat",revision=0,id=t["id"],question="古い画面")
        backups.projects(self.root,self.db,"create",dict(title="別作品"))
        self.assertEqual(self.call("list")["threads"],[])
        backups.projects(self.root,self.db,"switch",dict(id="original"))
        self.assertEqual(self.call("list")["threads"][0]["id"],t["id"])
