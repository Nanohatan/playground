import json
import sqlite3
import tempfile
import unittest
from backend.paths import SCHEMA
from pathlib import Path
from unittest.mock import patch

from backend import editor
from backend import relations
from backend import backups


class ConsultationTest(unittest.TestCase):
    def setUp(self):
        folder=tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root=Path(folder.name)
        (self.root/"data").mkdir()
        self.db=sqlite3.connect(self.root/"data/story.sqlite")
        self.addCleanup(self.db.close)
        self.db.row_factory=sqlite3.Row
        self.db.executescript(SCHEMA.read_text())
        with self.db:
            editor.commit(self.db,editor.snapshot(self.db)[0],[
                dict(subject="澪",kind="人物",predicate="出身",value="港",target=None)])
        self.doc=editor.action(self.root,self.db,"/draft/create",dict(episode=1,body="一行目\n澪は港で育った。"))
        self.answer="山に移す場合の仮説"
        self.before=editor.snapshot(self.db)[0]

    def call(self,op,**args):
        with self.db, patch("backend.editor.ask",return_value=self.answer) as ask:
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

    def make_plan(self):
        key=self.call("chat",revision=0,question="山に変更")["id"]
        self.answer=json.dumps(dict(items=[
            dict(id=1,priority="必須",after="山",reason="出身地"),
            dict(id=2,priority="必須",quote="港",after="山",reason="経歴"),
            dict(id=0,title="村",priority="任意",after="村",reason="設定")],questions=[]))
        self.call("plan",id=key,revision=1,includeText=True)
        return dict(id=key,revision=2,version=0,confirm=True,
                    selection=[dict(index=0,after="山村"),dict(index=1,after="山村")])

    def test_apply_verify_and_restore(self):
        payload=self.make_plan()
        result=self.call("apply",**payload)
        path=self.root/"manuscript/rewrite"/self.doc["id"]
        self.assertEqual(path.read_text(),"一行目\n澪は山村で育った。")
        self.assertEqual([f["value"] for f in relations.facts(self.db)],["山村"])
        with self.assertRaises(ValueError):
            self.call("apply",**dict(payload,revision=3))
        self.answer="問題なし"
        checked=self.call("verify",id=result["id"],revision=3,version=0)
        self.assertEqual(checked["plans"][0]["verification"],"問題なし")
        self.assertIn("山村で育った",self.prompt)
        backup=result["plans"][0]["backup"]
        undo=backups.action(self.root,self.db,"restore",dict(confirm="restore",name=backup))
        self.assertEqual(self.before,editor.snapshot(self.db)[0])
        self.assertEqual(path.read_text(),self.doc["body"])
        backups.action(self.root,self.db,"restore",dict(confirm="restore",name=undo["saved"]))
        self.assertIn("山村",path.read_text())
        path.write_text("手動編集")
        with self.assertRaises(ValueError):
            backups.action(self.root,self.db,"restore",dict(confirm="restore",name=backup))
        self.assertEqual(path.read_text(),"手動編集")

    def test_stale_and_failure(self):
        payload=self.make_plan()
        path=self.root/"manuscript/rewrite"/self.doc["id"]
        with patch('backend.backups.snapshot',side_effect=OSError), self.assertRaises(OSError):
            self.call("apply",**payload)
        with patch('backend.plan_files.write',side_effect=OSError), self.assertRaises(OSError):
            self.call("apply",**payload)
        self.assertEqual(path.read_text(),self.doc["body"])
        self.assertEqual(editor.snapshot(self.db)[0],self.before)
        path.write_text("別稿")
        with self.assertRaises(ValueError):
            self.call("apply",**payload)
        self.assertEqual(editor.snapshot(self.db)[0],self.before)

    def test_settings_plot_scene(self):
        with self.db:
            self.db.execute("INSERT INTO project_info VALUES(1,'旧概要')")
            self.db.execute("INSERT INTO scenes VALUES(1,'澪が歩く','道')")
            self.db.execute("INSERT INTO outlines VALUES(1,1,?)",(json.dumps(dict(goal="出発",events=[])),))
        key=self.call("chat",revision=0,question="変更")["id"]
        items=[dict(id=i,priority="必須",after=value,quote=quote,reason="確認",title="新要素")
               for i,value,quote in [(1,"新概要",""),(3,"到着","出発"),(5,"走る","歩く"),(0,"町","")]]
        self.answer=json.dumps(dict(items=items,questions=[]))
        self.call("plan",id=key,revision=1,includeText=True)
        edits=[dict(index=i,after=x["after"]) for i,x in enumerate(items)]
        edits[-1].update(subject="街",entityKind="場所",predicate="概要")
        self.call("apply",id=key,revision=2,version=0,selection=edits,confirm=True)
        self.assertEqual(self.db.execute("SELECT synopsis FROM project_info").fetchone()[0],"新概要")
        self.assertEqual(self.db.execute("SELECT body FROM scenes WHERE id=1").fetchone()[0],"澪が走る")
        self.assertEqual(self.db.execute("SELECT revision FROM outlines").fetchone()[0],2)
        self.assertEqual(relations.facts(self.db,subject="街")[0]["value"],"町")

    def test_stopped_verification_keeps_changes(self):
        payload=self.make_plan()
        result=self.call("apply",**payload)
        self.answer=""
        with self.assertRaises(ValueError):
            self.call("verify",id=result["id"],revision=3,version=0)
        self.assertEqual(self.call("load",id=result["id"])["revision"],3)
        self.assertEqual(relations.facts(self.db)[0]["value"],"山村")

    def test_ambiguous_quote_and_overlap(self):
        from backend.plan_apply import patch_text
        with self.assertRaises(ValueError):
            patch_text("港から港へ",[("港","町")])
        with self.assertRaises(ValueError):
            patch_text("港から山へ",[("港から","町へ"),("から山","森")])
        self.assertEqual(patch_text("港から山へ",[("港","街道"),("山","海")]),"街道から海へ")

    def test_directed_relation(self):
        with self.db:
            editor.commit(self.db,editor.snapshot(self.db)[0],[
                dict(subject="周",kind="人物",predicate="概要",value="学生",target=None)])
            ids={x["name"]:x["id"] for x in relations.catalog(self.db)["entities"]}
            type_id=self.db.execute("SELECT id FROM relation_types WHERE name='友人'").fetchone()[0]
            relations.save(self.db,ids["澪"],ids["周"],type_id,"昔から",2,4)
        key=self.call("chat",revision=0,question="変更")["id"]
        self.answer=json.dumps(dict(items=[dict(id=3,priority="必須",after="秘密を疑う",reason="警戒")],questions=[]))
        self.call("plan",id=key,revision=1)
        self.call("apply",id=key,revision=2,version=0,selection=[
            dict(index=0,after="秘密を疑う",relationType="警戒")],confirm=True)
        edge=relations.read(self.db)[0]
        self.assertEqual((edge["predicate"],edge["valid_from"],edge["valid_to"]),("警戒",2,4))
