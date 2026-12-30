import json
import sqlite3
import tempfile
import unittest
from backend.paths import SCHEMA
from pathlib import Path

from backend import editor
import wiki


class PortalTests(unittest.TestCase):
    def test_export(self):
        with tempfile.TemporaryDirectory() as tmp, sqlite3.connect(":memory:") as db:
            root = Path(tmp)
            db.executescript(SCHEMA.read_text())
            db.execute("INSERT INTO work VALUES ('作品名')")
            db.execute("INSERT INTO scenes VALUES (1, '本文', '要約')")
            folder = root / "manuscript/rewrite"
            folder.mkdir(parents=True)
            (folder / "episode-001-a.md").write_text("本文の別稿")
            (folder / "other.md").write_text("対象外のファイル")
            editor.action(root, db, "/synopsis", {"text": "夕方</script>の街"})
            html = wiki.render(db, root)
            self.assertNotIn("対象外のファイル", html)
            self.assertNotIn("夕方</script>", html)
            data = json.loads(html.split('id="payload">')[1].split("</script>")[0])
            self.assertEqual(data["synopsis"], "夕方</script>の街")
            self.assertEqual(data["title"], "作品名")
            self.assertEqual([item["body"] for item in data["drafts"]], ["本文の別稿", "本文"])
            for name in ("APP", "DIRECTIONS", "CSS", "FORMS", "EDITOR", "WRITER", "ANALYSIS", "CONSULT", "DATA"):
                self.assertNotIn(f"__{name}__", html)
