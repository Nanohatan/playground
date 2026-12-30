import sqlite3
import unittest
from unittest.mock import Mock

from backend.ai import Engines
from backend.paths import SCHEMA
from backend import directions, editor


class EngineTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.executescript(SCHEMA.read_text())
        self.engines = Engines(assistant=Mock(return_value="相談"), writer=Mock(return_value="本文"))
        directions.handle(self.db, "/directions/save", {"title":"秘密","goal":"結末","scope":"今話の制約"})

    def test_routes(self):
        for route, mode, writing, future in [
            ("/outline/write",None,True,False),
            ("/outline/preview","opening",True,False),
            ("/outline/preview","summary",False,True),
            ("/outline/suggest","next",False,True),
            ("/draft/chat","revise",True,False),
            ("/draft/chat","chat",False,False),
            ("/analysis/run",None,False,True),
            ("/consult/plan",None,False,True),
        ]:
            with self.subTest(route=route,mode=mode):
                reply = self.engines.story(self.db,route,mode,"依頼")
                self.assertEqual(reply,"本文" if writing else "相談")
                engine = self.engines.writer if writing else self.engines.assistant
                prompt = engine.call_args.args[0]
                self.assertEqual("結末" in prompt,future)
                self.assertIn("今話の制約",prompt)

    def test_style_has_no_story(self):
        editor.action(None,self.db,"/style",{"text":"見本"},engines=self.engines)
        self.engines.writer.assert_not_called()
        self.assertNotIn("今話の制約",self.engines.assistant.call_args.args[0])
