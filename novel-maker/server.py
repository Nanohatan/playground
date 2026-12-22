import os
import sqlite3
from pathlib import Path
from typing import Literal

from mcp.server.fastmcp import FastMCP
from pydantic import BaseModel, ConfigDict, Field

root = Path(os.environ.get("STORY_ROOT", Path(__file__).parent)).resolve()
mcp = FastMCP("story")


class Fact(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    subject: str = Field(min_length=1)
    kind: Literal["人物", "場所", "物", "世界", "事件", "伏線"]
    predicate: str = Field(min_length=1)
    value: str = Field(min_length=1)
    target: str | None = Field(default=None, min_length=1)


def connect():
    (root / "data").mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(root / "data/story.sqlite")
    db.row_factory = sqlite3.Row
    db.executescript("""
        CREATE TABLE IF NOT EXISTS scenes(
            id INTEGER PRIMARY KEY, body TEXT NOT NULL, summary TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS facts(
            subject TEXT, kind TEXT, predicate TEXT, value TEXT, target TEXT,
            scene INTEGER REFERENCES scenes(id),
            PRIMARY KEY(subject, predicate, scene));
    """)
    return db


def sources():
    files = sorted((root / "source").glob("*.md"))
    custom = [p for p in files if p.name != "example.md"]
    return "\n\n".join(p.read_text() for p in custom or files)


@mcp.tool()
def context(subject: str = "") -> dict:
    """設定資料、直近の本文、要約、最新の事実を取得。名前指定時は関係先も検索。"""
    with connect() as db:
        scenes = db.execute("SELECT * FROM scenes ORDER BY id DESC LIMIT 5").fetchall()
        facts = db.execute("""
            SELECT * FROM facts f WHERE scene=(
                SELECT max(scene) FROM facts WHERE subject=f.subject
                AND predicate=f.predicate)
            AND (?='' OR subject=? OR target=?) ORDER BY subject,predicate
        """, (subject, subject, subject))
        return dict(source=sources(), revision=scenes[0]["id"] if scenes else -1,
                    last=scenes[0]["body"] if scenes else "",
                    summaries=[s["summary"] for s in reversed(scenes)],
                    facts=[dict(f) for f in facts])


def export():
    folder = root / "manuscript"
    folder.mkdir(exist_ok=True)
    with connect() as db:
        for row in db.execute("SELECT * FROM scenes WHERE id>0"):
            path = folder / f'scene-{row["id"]:03}.md'
            if path.exists():
                if path.read_text() != row["body"]:
                    raise ValueError(f"原稿とDBが一致しません {path}")
                continue
            with path.open("x") as out:
                out.write(row["body"])


@mcp.tool()
def submit(revision: int, summary: str, facts: list[Fact], body: str = "") -> int:
    """初回は設定のみ、以後は本文と変更事実を一括登録。revision は context の値。"""
    if str(revision) != os.getenv("STORY_EXPECTED", str(revision)):
        raise ValueError("今回の登録は終了しています")
    if not summary.strip() or not facts or (revision == -1) == bool(body.strip()):
        raise ValueError("要約・事実が必須。本文は初回のみ空にしてください")
    number = revision + 1
    export()
    if (root / f"manuscript/scene-{number:03}.md").exists():
        raise ValueError("同名の原稿があります")
    with connect() as db:
        db.execute("BEGIN IMMEDIATE")
        if db.execute("SELECT coalesce(max(id),-1) FROM scenes").fetchone()[0] != revision:
            raise ValueError("context を再取得してください")
        db.execute("INSERT INTO scenes VALUES(?,?,?)", (number, body, summary))
        for f in facts:
            old = db.execute("SELECT kind FROM facts WHERE subject=? LIMIT 1",
                             (f.subject,)).fetchone()
            if old and old[0] != f.kind:
                raise ValueError("同じ名前の種別が異なります")
            db.execute("INSERT INTO facts VALUES(?,?,?,?,?,?)",
                       (f.subject, f.kind, f.predicate, f.value, f.target, number))
    export()
    return number


if __name__ == "__main__":
    mcp.run(transport="stdio")
