import json
import sqlite3
import tempfile
import unittest
from backend.paths import SCHEMA
from pathlib import Path
from unittest.mock import patch

from backend import backups
from backend import editor


class BackupTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        data = self.root / "data"
        data.mkdir()
        self.seed = data / "seed.json"
        self.seed.write_text(json.dumps(dict(title="本", summary="初期", facts=[
            ["澪","人物","一人称","僕",None,"設定資料",None,None,None]])))
        self.db = sqlite3.connect(data / "story.sqlite")
        self.addCleanup(self.db.close)
        self.db.row_factory = sqlite3.Row
        backups.initial(self.db, self.seed)
        self.db.executescript("""
            UPDATE facts SET value='私';
            INSERT INTO scenes VALUES(1,'本文','要約');
            INSERT INTO outlines VALUES(1,1,'{}');
            INSERT INTO project_info VALUES(1,'概要');
        """)

    def request(self, op, **payload):
        return editor.action(self.root,self.db,"/backup/"+op,{"confirm":op,**payload})

    def value(self):
        return self.db.execute('SELECT value FROM facts').fetchone()[0]

    def test_art(self):
        from backend import artwork
        def save(**fields):
            with self.db:
                return editor.action(self.root,self.db,"/art/save",fields)
        image="data:image/jpeg;base64,/9j/2Q=="
        person=self.db.execute("SELECT id FROM entities WHERE name='澪'").fetchone()[0]
        with self.assertRaises(ValueError):
            save(image=image,title="旅",tags=[999])
        key=save(image=image,title="旅",tags=[person,person])["id"]
        with self.db:
            editor.edit_character(self.db,dict(token=editor.snapshot(self.db)[0],name="澪",newName="灯",values={}))
        saved=self.request("manual")["saved"]
        save(id=key,revision=1,title="旅",tags=[])
        with self.assertRaises(ValueError):
            save(id=key,revision=1,title="別案",tags=[])
        self.request("reset")
        self.assertFalse(artwork.catalog(self.db))
        self.request("restore",name=saved)
        item=artwork.catalog(self.db,True)[0]
        self.assertEqual(item["src"],image)
        self.assertEqual(item["tags"],[person])
        self.assertEqual(self.db.execute("SELECT name FROM entities WHERE id=?",(person,)).fetchone()[0],"灯")
        with self.db:
            editor.action(self.root,self.db,"/art/delete",item)
        self.assertFalse(artwork.catalog(self.db))
        self.assertFalse(self.db.execute("SELECT * FROM art_tags").fetchone())

    def test_truths(self):
        from backend import truths, consultation
        def save(**fields):
            with self.db:
                return editor.action(self.root,self.db,"/truths/save",fields)
        stamp = consultation.materials(self.root,self.db,False)[0]
        key = save(statement=" 鍵は一本 ")["id"]
        self.assertNotEqual(stamp,consultation.materials(self.root,self.db,False)[0])
        self.assertEqual(truths.canon(self.db),[dict(statement="鍵は一本",secret=True)])
        self.assertEqual(self.value(),"私")
        with self.assertRaises(ValueError):
            save(statement="鍵は一本")
        saved=self.request("manual")["saved"]
        save(id=key,revision=1,statement="鍵は二本",secret=False)
        with self.assertRaises(ValueError):
            save(id=key,revision=1,statement="鍵は三本")
        with self.db:
            editor.action(self.root,self.db,"/truths/delete",dict(id=key,revision=2))
        self.assertEqual(truths.read(self.db),[])
        self.request("restore",name=saved)
        self.assertEqual(truths.canon(self.db),[dict(statement="鍵は一本",secret=True)])
        self.request("reset")
        self.assertFalse(truths.read(self.db))

    def test_restore(self):
        manual = self.request('manual')['saved']
        self.request('reset')
        self.assertEqual(self.value(),'僕')
        for table in ['outlines','project_info','scenes']:
            self.assertTrue(self.db.execute(f'SELECT 1 FROM {table} WHERE rowid=1').fetchone())
        self.request('restore', name=manual)
        self.assertEqual(self.value(),'私')
        files = self.request('list')['files']
        self.assertEqual(len(files),3)
        self.request('restore',name=files[0])
        self.assertEqual(self.value(),'僕')

    def test_blocked(self):
        with self.assertRaises(ValueError):
            editor.action(self.root,self.db,'/backup/reset',{})
        with self.assertRaises(ValueError):
            self.request('restore',name='../story.sqlite')
        with patch('backend.backups.snapshot',side_effect=OSError), self.assertRaises(OSError):
            self.request('reset')
        self.seed.write_text('{}')
        with self.assertRaises(ValueError):
            self.request('reset')
        self.assertEqual(self.value(),'私')

    def test_rollback(self):
        name = self.request('manual')['saved']
        with sqlite3.connect(self.root/'data/backups'/name) as bad:
            bad.execute('DROP TABLE edit_log')
        with self.assertRaises(sqlite3.Error):
            self.request('restore',name=name)
        self.assertEqual(self.value(),'私')

    def test_fresh_project(self):
        from backend import project
        import wiki
        old = self.root/'manuscript/rewrite/episode-001.md'
        old.parent.mkdir(parents=True)
        old.write_text('前作原稿')
        (self.root/'source').mkdir()
        (self.root/'source/style.md').write_text('旧文体')
        with self.assertRaises(ValueError):
            self.request('fresh', title=' ')
        saved = self.request('fresh', title='新作')['saved']
        self.db.executescript(SCHEMA.read_text())
        for table in backups.TABLES:
            if table not in ('work','relation_types'):
                self.assertEqual(self.db.execute('SELECT count(*) FROM '+table).fetchone()[0],0)
        self.assertEqual(self.db.execute('SELECT title FROM work').fetchone()[0],'新作')
        self.assertFalse(self.request('list')['canReset'])
        with self.assertRaises(ValueError):
            self.request('reset')
        folder = project.files(self.root)
        self.assertNotEqual(folder,self.root)
        editor.action(self.root,self.db,'/style-save',{'text':'新文体'})
        page = wiki.render(self.db,self.root)
        self.assertNotIn('前作原稿',page)
        self.assertNotIn('旧文体',page)
        self.assertIn('新文体',page)
        with self.db:
            editor.commit(self.db,editor.snapshot(self.db)[0],[
                dict(subject='新人物',kind='人物',predicate='概要',value='旅人',target=None)])
        self.assertEqual(self.value(),'旅人')
        current = self.request('manual')['saved']
        self.request('restore',name=saved)
        self.assertEqual(self.value(),'私')
        self.assertIn('前作原稿',wiki.render(self.db,self.root))
        self.assertEqual(project.files(self.root),self.root)
        self.request('restore',name=current)
        self.assertEqual(project.files(self.root),folder)
        self.assertEqual(self.value(),'旅人')

    def test_project_switch(self):
        def call(op, **args):
            return editor.action(self.root,self.db,"/projects/"+op,args)
        call("create",title="新作")
        key = call("list")["projects"][0]["id"]
        self.assertEqual(len(call("list")["projects"]),2)
        with self.db:
            self.db.execute("INSERT INTO project_info VALUES(1,'新作の概要')")
        call("switch",id="original")
        self.assertEqual(self.value(),"私")
        with self.db:
            self.db.execute("UPDATE facts SET value='自分'")
        call("switch",id=key)
        self.assertEqual(self.db.execute("SELECT synopsis FROM project_info").fetchone()[0],"新作の概要")
        call("switch",id="original")
        self.assertEqual(self.value(),"自分")
        with self.assertRaises(ValueError):
            call("switch",id="../bad")

    def test_analysis_backup(self):
        with self.db:
            self.db.execute("INSERT INTO analyses(id,source,fingerprint,result) VALUES('x','doc','v','{}')")
        before = self.request('reset')['saved']
        self.assertIsNone(self.db.execute("SELECT id FROM analyses").fetchone())
        self.request('restore',name=before)
        self.assertEqual(self.db.execute("SELECT id FROM analyses").fetchone()[0],'x')
