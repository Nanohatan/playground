import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import backups
import editor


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
        with patch('backups.snapshot',side_effect=OSError), self.assertRaises(OSError):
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
