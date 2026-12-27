import sqlite3
import unittest
from backend.paths import SCHEMA

from backend import editor
from backend import relations


class RelationsTest(unittest.TestCase):
    def setUp(self):
        self.db = db = sqlite3.connect(":memory:")
        self.addCleanup(db.close)
        db.row_factory = sqlite3.Row
        self.schema = SCHEMA.read_text()
        db.executescript(self.schema.split("PRAGMA foreign_keys")[0])
        db.execute("INSERT INTO scenes VALUES(0,'','')")
        db.executemany("INSERT INTO facts VALUES(?,'人物',?,'説明',?,0)",
                       [('澪','兄','律'), ('律','特技','澪'), ('律','友人','澪')])
        db.execute("INSERT INTO evidence VALUES('律','友人',0,'旧稿・参考',NULL,NULL,NULL)")
        db.executescript(self.schema)
        self.edge, = relations.read(db)
        self.ids = [self.edge[k] for k in ('source_id','target_id','type_id')]

    def test_migration(self):
        self.db.executescript(self.schema)
        self.assertEqual(relations.read(self.db), [self.edge])
        self.assertEqual(self.edge['predicate'], '兄')
        self.assertEqual(len(relations.facts(self.db)), 2)
        self.db.execute("INSERT INTO facts VALUES('新','人物','概要','説明',NULL,0)")
        self.assertEqual(len(relations.catalog(self.db)['entities']), 3)

    def test_period(self):
        db = self.db
        a,b,t = self.ids
        key = editor.action(None, db, '/relations', dict(source_id=a,target_id=b,type_id=t,
            valid_from=2,valid_to=4,description="記録",relation_id=None))['id']
        self.assertFalse(relations.read(db, episode=1))
        self.assertFalse(relations.facts(db, '澪', 1)[0]['subject']=='澪')
        for i in (2,4):
            self.assertEqual(relations.read(db,'律',i)[0]['id'],key)
        self.assertFalse(relations.read(db, episode=5))
        with self.assertRaises(ValueError):
            relations.save(db,a,b,t,valid_from=4)
        relations.save(db,a,b,t,valid_from=5)
        with self.assertRaises(ValueError):
            relations.save(db,a,b,t,valid_to=5,relation_id=key)
        relations.save(db,a,b,t,valid_to=3,relation_id=key)
        self.assertFalse(relations.read(db, episode=4))

    def test_direction_and_types(self):
        db = self.db
        a,b,t = self.ids
        trust = db.execute("SELECT id FROM relation_types WHERE name='信頼'").fetchone()[0]
        relations.save(db,a,b,trust)
        relations.save(db,b,a,trust)
        self.assertEqual(len(relations.read(db)),3)
        for ids in [(a,a,t),(a,999,t),(a,b,999)]:
            with self.assertRaises(ValueError):
                relations.save(db,*ids)
        with self.assertRaises(ValueError):
            relations.save(db,a,b,t,valid_from=4,valid_to=3)
