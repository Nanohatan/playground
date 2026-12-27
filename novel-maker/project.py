"""Resolve the current project's files independently of the shared SQLite path."""
import re
import sqlite3
from contextlib import closing


def identifier(db):
    if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='active_project'").fetchone():
        return ""
    row = db.execute("SELECT folder FROM active_project WHERE id=1").fetchone()
    if not row:
        return ""
    if not re.fullmatch("[a-f0-9]{32}", row[0]):
        raise ValueError("作品フォルダーの識別子が不正です。")
    return row[0]


def files(root, db=None):
    if db is None:
        path = root / "data/story.sqlite"
        if not path.is_file():
            return root
        with closing(sqlite3.connect(path.resolve().as_uri()+"?mode=ro", uri=True)) as conn:
            return files(root, conn)
    key = identifier(db)
    return root / "data/projects" / key if key else root
