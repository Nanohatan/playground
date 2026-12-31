import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
from backend import ai, serial, epub, project, outline, structure
from backend.paths import SCHEMA


class SerialTest(unittest.TestCase):
    def test_resume(self):
        with tempfile.TemporaryDirectory() as tmp, sqlite3.connect(":memory:") as db:
            root=Path(tmp)
            db.row_factory=sqlite3.Row
            db.executescript(SCHEMA.read_text())
            db.execute("INSERT INTO work VALUES('星')")
            db.execute("INSERT INTO active_project VALUES(1,?)",("a"*32,))
            db.commit()
            project.files(root,db).mkdir(parents=True)
            plan=dict(synopsis="星の旅",truths=[dict(statement="星は青い")],
                      world=[dict(name="星宮",kind="場所",description="夜の宮殿")],
                      directions=[dict(title="帰還",goal="家に帰る")],
                      links=[dict(source="ルナ",target="ソル",label="信頼")],core=["光"]*4,beats=[dict(start=1,end=2,text="空")]*15,
                      cast=[dict(name="ルナ",性格="冷静",一人称="私",口調="丁寧"),dict(name="ソル",性格="陽気",一人称="僕",口調="軽い")],
                      episodes=[dict.fromkeys(outline.FIELDS,"夜")]*2)
            texts=iter(["# 第1話　空\n"+"星"*120,"失敗","# 第2話　海\n"+"波"*120])
            engines=ai.Engines(lambda p:json.dumps(plan),lambda p:next(texts))
            def run(n,planned=True):
                return serial.step(root,db,dict(theme="星",count=2,size=3000,done=n,planned=planned),engines)
            plan["links"][0]["target"]="不明"
            with self.assertRaises(ValueError):run(0,False)
            self.assertEqual(db.execute("SELECT count(*) FROM truths").fetchone()[0],0)
            plan["links"][0]["target"]="ソル"
            self.assertEqual(run(0,False)["total"],2)
            for table in ("project_info","truths","directions","relationships"):
                self.assertEqual(db.execute("SELECT count(*) FROM "+table).fetchone()[0],1)
            self.assertEqual(db.execute("SELECT value FROM wiki WHERE subject='星宮'").fetchone()[0],"夜の宮殿")
            self.assertEqual(structure.read(db)["total"],2)
            self.assertEqual(outline.read(db,2)["goal"],"夜")
            self.assertEqual(run(0)["done"],1)
            with self.assertRaises(ValueError):run(1)
            self.assertEqual(serial.state(root,db)["done"],1)
            self.assertEqual(run(1)["done"],2)
            items=epub.handle(root,db,"/epub/contents",{})
            self.assertEqual(len(items["items"]),2)
            self.assertTrue(epub.handle(root,db,"/epub/export",items).startswith(b"PK"))
