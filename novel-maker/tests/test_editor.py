import json
import sqlite3
import tempfile
import unittest
from backend.paths import SCHEMA
from pathlib import Path
from unittest.mock import patch

from backend import editor
import wiki


class EditorTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.db = sqlite3.connect(self.root / "story.sqlite")
        self.addCleanup(self.db.close)
        self.db.row_factory = sqlite3.Row
        self.db.executescript(SCHEMA.read_text())
        self.fact = dict(subject="澪", kind="人物", predicate="一人称", value="私", target=None)
        with self.db:
            editor.commit(self.db, editor.snapshot(self.db)[0], [self.fact])

    def test_create_and_suggest(self):
        token = editor.snapshot(self.db)[0]
        def call(route, **kw):
            return editor.action(self.root,self.db,"/character/"+route,dict(token=token,**kw))
        with patch("backend.editor.ask",return_value='{"一人称":"僕","基本性格":"慎重","未知":"無視","外見":"短髪"}'):
            result=call("suggest", source="澪",name="澪",values={"外見":"長髪"})
            self.assertEqual(result,{"suggestions":{"基本性格":"慎重"}})
        self.assertEqual(editor.snapshot(self.db)[0],token)
        with patch("backend.editor.ask",side_effect=AssertionError),self.db:
            call("create",name="灯",values={})
        with self.assertRaises(ValueError),self.db:
            call("create",name="花",values={})
        token=editor.snapshot(self.db)[0]
        with self.assertRaises(ValueError),self.db:
            call("create",name="灯",values={"一人称":"私"})
        with self.db:
            call("save",name="灯",values={"一人称":"僕"})
        self.assertIn("僕",wiki.render(self.db))

    def test_invalid_batch(self):
        token = editor.snapshot(self.db)[0]
        with self.assertRaises(ValueError), self.db:
            editor.commit(self.db, token, [dict(self.fact, value="僕"),
                                          dict(self.fact, predicate="兄", target="未登録")])
        self.assertEqual(editor.snapshot(self.db)[0], token)

    def test_style_is_separate(self):
        token = editor.snapshot(self.db)[0]
        with patch("backend.editor.ask", return_value="短文を中心にする") as ask:
            notes = editor.action(self.root, self.db, "/style", {"text": "文体見本"})
        self.assertNotIn("澪", ask.call_args.args[0])
        path = self.root / "source/style.md"
        self.assertFalse(path.exists())
        editor.action(self.root, self.db, "/style-save", {"text": notes["notes"]})
        self.assertEqual(path.read_text(), "短文を中心にする")
        self.assertEqual(editor.snapshot(self.db)[0], token)
        editor.action(self.root, self.db, "/style-save", {"text": ""})
        self.assertFalse(path.exists())

    def test_legacy_not_sent(self):
        with self.db:
            self.db.execute("UPDATE evidence SET status='旧稿・本文',excerpt='サンプル原文'")
        with patch("backend.editor.ask", return_value="{}") as ask:
            editor.suggest_profile(self.db, dict(token=editor.snapshot(self.db)[0],name="灯",values={}))
        self.assertNotIn("サンプル原文", ask.call_args.args[0])
        self.assertNotIn("澪", ask.call_args.args[0])

    def test_direct_person_edit(self):
        payload = dict(name="澪", token=editor.snapshot(self.db)[0],
                       values={"一人称":"僕","二人称":"君","口調":"丁寧"})
        with patch("backend.editor.ask", side_effect=AssertionError), self.db:
            self.assertEqual(editor.action(self.root,self.db,"/character/save",payload),{"count":3})
        token, rows = editor.snapshot(self.db)
        self.assertEqual({r["predicate"]:r["value"] for r in rows},payload["values"])
        self.assertEqual(self.db.execute("SELECT count(*) FROM edit_log").fetchone()[0],4)
        with self.assertRaises(ValueError), self.db:
            editor.action(self.root,self.db,"/character/save",payload)
        for invalid in (dict(name="未登録"),dict(values={"一人称":" " })):
            with self.assertRaises(ValueError), self.db:
                editor.action(self.root,self.db,"/character/save",dict(payload,token=token)|invalid)
        self.assertEqual(editor.snapshot(self.db)[0],token)

    def test_rename_with_image(self):
        with self.db:
            editor.commit(self.db,editor.snapshot(self.db)[0],[
                dict(self.fact,subject='兄さん',predicate='妹',target='澪',value='澪')])
        db=self.db
        key=db.execute("SELECT id FROM entities WHERE name='澪'").fetchone()[0]
        def save(**fields):
            with db:
                return editor.action(self.root,db,'/character/save',
                    dict(token=editor.snapshot(db)[0],**fields))
        image='data:image/jpeg;base64,/9j/2Q=='
        save(name='澪',newName='美緒',portrait=image,values={'外見':'短髪'})
        self.assertEqual(db.execute("SELECT id FROM entities WHERE name='美緒'").fetchone()[0],key)
        self.assertEqual(db.execute("SELECT target FROM facts WHERE predicate='妹'").fetchone()[0],'美緒')
        self.assertEqual(db.execute('PRAGMA foreign_key_check').fetchall(),[])
        self.assertIn(image,wiki.render(db))
        before=editor.snapshot(db)[0]
        with self.assertRaises(ValueError):
            save(name='美緒',newName='兄さん',values={'外見':'長髪'})
        self.assertEqual(before,editor.snapshot(db)[0])
        with patch('backend.editor.ask',return_value='短い髪') as ask:
            self.assertEqual(editor.action(self.root,db,'/character/describe',{'portrait':image}),
                             {'description':'短い髪'})
            self.assertEqual(ask.call_args.kwargs['image'],bytes.fromhex('ffd8ffd9'))
        self.assertEqual(before,editor.snapshot(db)[0])
        save(name='美緒',values={},portrait=None)
        self.assertNotIn(image,wiki.render(db))
        save(name='美緒',newName='澪',values={})
