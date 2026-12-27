import json
import sqlite3
import tempfile
import unittest
from backend.paths import SCHEMA
from pathlib import Path
from unittest.mock import patch

from backend import editor
from backend import relations


class AnalysisTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.db = sqlite3.connect(':memory:')
        self.addCleanup(self.db.close)
        self.db.row_factory = sqlite3.Row
        self.db.executescript(SCHEMA.read_text())
        self.doc = editor.action(self.root,self.db,'/draft/create',
                                 dict(episode=2,body='# 第2話\n僕は船乗りだ。'))
        self.fact = dict(subject='澪',kind='人物',predicate='一人称',value='私',target=None)
        with self.db:
            editor.commit(self.db,editor.snapshot(self.db)[0],[
                self.fact,dict(self.fact,subject='律',predicate='友人',target='澪',value='澪')])
        self.result = dict(conflicts=['一人称が違う'],review=['視点を確認'],changes=[
            dict(self.fact,value='僕',quote='僕は'),
            dict(self.fact,predicate='職業',value='船乗り',quote='船乗りだ'),
            dict(self.fact,predicate='出身',value='港',quote='港で育った')])

    def request(self,action,**params):
        with self.db,patch('backend.editor.ask',return_value=json.dumps(self.result)):
            return editor.action(self.root,self.db,'/analysis/'+action,
                                 dict(id=self.doc['id'],version=self.doc['version'],**params))

    def test_separate_and_approve(self):
        before = editor.snapshot(self.db)
        self.assertEqual(self.request('load')['runs'],[])
        report = self.request('run')
        self.assertEqual(editor.snapshot(self.db),before)
        self.assertEqual(report['skipped'],1)
        first, second = report['changes']
        self.assertEqual(first['line'],2)
        self.assertEqual(first['before'],'私')
        self.assertTrue(first['related'])
        self.assertIsNone(second['before'])
        self.assertEqual(self.request('load')['run'],report['run'])
        args = dict(run=report['run'],indices=[1],decision='apply')
        self.request('decide',**args)
        with self.assertRaises(ValueError):
            self.request('decide',**args)
        self.request('decide',run=report['run'],indices=[0],decision='reject')
        self.assertEqual([x['status'] for x in self.request('load')['changes']],['rejected','applied'])
        facts = {r['predicate']:r['value'] for r in relations.facts(self.db)}
        self.assertEqual(facts['一人称'],'私')
        self.assertEqual(facts['職業'],'船乗り')
        self.assertEqual(self.db.execute("SELECT excerpt FROM evidence WHERE predicate='職業'").fetchone()[0],'船乗りだ')

    def test_stale(self):
        report = self.request('run')
        self.request('run')
        self.assertEqual(len(self.request('load')['runs']),2)
        with self.db:
            editor.commit(self.db,editor.snapshot(self.db)[0],[dict(self.fact,value='俺')])
        self.assertTrue(self.request('load')['stale'])
        with self.assertRaises(ValueError):
            self.request('decide',run=report['run'],indices=[0],decision='apply')
        self.request('run')
        (self.root/'manuscript/rewrite'/self.doc['id']).write_text('別の原稿')
        self.assertTrue(self.request('load')['stale'])
        with self.assertRaises(ValueError):
            self.request('run')
