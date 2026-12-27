import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import editor
import wiki


class ManuscriptTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.db = sqlite3.connect(':memory:')
        self.addCleanup(self.db.close)
        self.db.executescript((editor.BASE/'schema.sql').read_text())
        self.doc = self.request('create', episode=1, title='出発')

    def request(self, op, **data):
        return editor.action(self.root, self.db, '/draft/'+op, data)

    def test_save_conflict_and_copy(self):
        data = dict(id=self.doc['id'],version=self.doc['version'],body='一稿')
        saved = self.request('save',**data)
        self.assertNotEqual(saved['version'], self.doc['version'])
        with self.assertRaises(ValueError):
            self.request('save',**dict(data,body='上書き'))
        copy = self.request('create',episode=1,body='別稿')
        self.assertNotEqual(saved['id'],copy['id'])
        self.assertEqual({x['body'] for x in wiki.manuscripts(self.db,self.root)}, {'一稿','別稿'})

    def test_chat_isolated(self):
        with patch('editor.ask',return_value='回答') as ask:
            result = self.request('chat',id=self.doc['id'],body='途中の本文',question='どう思う？',
                                  history=[['相談','前の回答']])
            self.assertEqual(result['reply'],'回答')
            self.assertIn('途中の本文',ask.call_args.args[0])
            self.assertIn('前の回答',ask.call_args.args[0])
        self.assertEqual(wiki.manuscripts(self.db,self.root),[self.doc])

    def test_bounds(self):
        for name in ('../episode-001.md','scene-1','episode-001-../../test.md'):
            with self.assertRaises(ValueError):
                self.request('save',id=name,body='文字')
        with self.assertRaises(ValueError):
            self.request('create',episode=0)

    def test_revision(self):
        import json
        body='🌙雪の夜。'
        with patch('editor.ask', return_value='　冬の夜') as ask:
            result=self.request('chat',id=self.doc['id'],body=body,question='推敲',mode='revise',
                                selection={'start':1,'end':4})
            self.assertEqual(result['reply'],'　冬の夜')
            info=json.loads(ask.call_args.args[0].split('\n',1)[1])
            self.assertEqual(info['選択箇所']['本文'],'雪の夜')
            for invalid in (None,{'start':-1,'end':4},{'start':1,'end':99}):
                with self.assertRaises(ValueError):
                    self.request('chat',id=self.doc['id'],body=body,question='推敲',mode='revise',
                                 selection=invalid)
            self.assertEqual(ask.call_count,1)
        self.assertEqual(wiki.manuscripts(self.db,self.root),[self.doc])
