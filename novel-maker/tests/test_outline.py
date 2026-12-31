import json
import sqlite3
import tempfile
import unittest
from backend.paths import SCHEMA
from pathlib import Path
from unittest.mock import patch

from backend import editor
from backend import outline


class OutlineTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        (self.root / "data").mkdir()
        (self.root / "source").mkdir()
        self.db = sqlite3.connect(self.root / "data/story.sqlite")
        self.addCleanup(self.db.close)
        self.db.executescript(SCHEMA.read_text())
        self.event = dict(title="鍵", trigger="閉館の鐘", action="澪が鍵を返す", change="扉が閉まる")
        self.plan = dict(episode=1, revision=0, goal="再会", events=[self.event])

    def request(self, name, **kwargs):
        with self.db:
            return editor.action(self.root, self.db, "/outline/" + name, self.plan | kwargs)

    def test_people(self):
        with self.db:
            self.db.executemany("INSERT INTO entities VALUES(?,?,?)",
                                [(1, "海", "人物"), (2, "港", "場所"), (3, "月", "人物")])
        for invalid in ([2], [99], [True], [1,1], "月"):
            with self.assertRaises(ValueError):
                self.request("save", people=invalid)
        self.request("save", people=[1,3])
        self.assertEqual(self.request("load")["people"], [1,3])
        with self.db:
            self.db.execute("UPDATE entities SET name='海斗' WHERE id=1")
        self.assertIn("海斗", outline.for_writing(self.root, 1))
        with patch("backend.mcp_client.fetch_context", return_value={"facts":[]}), patch(
                "backend.editor.ask", return_value=json.dumps([self.event]*3)) as ask:
            self.request("suggest", mode="next", people=[1,3])
            self.assertIn('["海斗", "月"]', ask.call_args.args[0])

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
        with self.db:
            editor.action(self.root,self.db,"/truths/save",{"statement":"鍵は一本しかない"})
        for name in ("book.txt", "style.md"):
            (self.root / "source" / name).write_text("除外する文章")
        context = {"facts": ["設定A"], "last": "除外する文章", "summaries": ["要約A"]}
        for mode, n in [("next", 3), ("sequence", 4)]:
            with patch("backend.mcp_client.fetch_context", return_value=context), patch(
                "backend.editor.ask", return_value=json.dumps([self.event] * n)
            ) as ask:
                self.assertEqual(len(self.request("suggest", mode=mode)["events"]), n)
                prompt = ask.call_args.args[0]
                for word in ("鍵は一本しかない", "設定A", "要約A", "再会", "扉が閉まる"):
                    self.assertIn(word, prompt)
                self.assertNotIn("除外する文章", prompt)
                self.assertEqual(self.request("load")["revision"], 0)

    def test_bad_input(self):
        for bad in ({"episode": -1}, {"events": [{}]}, {"events": [self.event]*51}):
            with self.assertRaises(ValueError):
                self.request("save", **bad)

    def test_preview(self):
        with self.db:
            editor.action(self.root,self.db,"/directions/save",dict(title="未来の秘密",goal="二人が和解する",scope="視線だけ交わす"))
        before = self.db.total_changes
        source = self.root / "source"
        (source/"style.md").write_text("短文主体")
        (source/"old.txt").write_text("旧稿の本文")
        context = {"facts":["人物設定"], "relationships":["師弟"], "last":"原稿の末尾"}
        items = [["鍵を返す","駅へ向かう","友人に会う"],["帰宅する"],["鍵を手渡す","別れる"]]
        with patch("backend.mcp_client.fetch_context",return_value=context) as fetch, patch(
                "backend.editor.ask",side_effect=[json.dumps(items),"扉が鳴った。"]) as ask:
            self.assertEqual(self.request("preview",mode="summary",events=[])["choices"],items)
            fetch.assert_called_once_with(self.root,1)
            first = ask.call_args.args[0]
            self.assertIn("二人が和解する",first)
            self.assertIn("再会",first)
            self.assertNotIn("短文主体",first)
            result = self.request("preview",mode="opening",opening="窓を開ける",style="三人称")
            self.assertEqual(result["text"],"扉が鳴った。")
            second = ask.call_args.args[0]
            self.assertIn("視線だけ交わす",second)
            self.assertNotIn("二人が和解する",second)
            self.assertNotIn("未来の秘密",second)
            for word in ("短文主体","窓を開ける","三人称","師弟","人物設定"):
                self.assertIn(word,second)
            for word in ("旧稿の本文","原稿の末尾","澪が鍵を返す","駅へ向かう"):
                self.assertNotIn(word,second)
        self.assertEqual(self.db.total_changes,before)
        self.assertFalse((self.root/"manuscript").exists())

    def test_empty_preview(self):
        for args in [dict(mode="opening",opening=" "),dict(mode="summary",goal="",events=[])]:
            with self.assertRaises(ValueError):
                self.request("preview",**args)

    def test_write_choice(self):
        items = ['出会う','別れる']
        with patch('backend.mcp_client.fetch_context',return_value={'facts':[]}), patch(
                'backend.editor.ask',return_value='# 第1話\n二人は出会った。') as ask:
            draft = self.request('write',items=items,style='三人称')
            prompt = ask.call_args.args[0]
            for word in items+['三人称']:
                self.assertIn(word,prompt)
            self.assertNotIn('澪が鍵を返す',prompt)
            self.assertEqual((self.root/'manuscript/rewrite'/draft['id']).read_text(),draft['body'])
            self.assertEqual(self.request('load')['revision'],0)
            with self.assertRaises(ValueError):
                self.request('write',items=['項目']*6)
