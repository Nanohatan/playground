import os
from backend.paths import SCHEMA
from backend import relations, truths, directions
from backend import project
import sqlite3
import sys
from pathlib import Path
from typing import Any, Literal

from mcp.server.fastmcp import FastMCP
from pydantic import BaseModel, ConfigDict, Field

root = Path(os.environ.get("STORY_ROOT", Path(__file__).parent)).resolve()
mcp = FastMCP("story")
read_only = __name__ == "__main__" and "--read-only" in sys.argv


class Fact(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    subject: str = Field(min_length=1)
    kind: Literal["人物", "場所", "物", "世界", "事件", "伏線"]
    predicate: str = Field(min_length=1)
    value: str = Field(min_length=1)
    target: str | None = Field(default=None, min_length=1)


def connect():
    if read_only:
        path = root / "data/story.sqlite"
        db = sqlite3.connect(path.as_uri() + "?mode=ro", uri=True) if path.exists() else sqlite3.connect(":memory:")
        db.row_factory = sqlite3.Row
        if not path.exists():
            db.executescript(SCHEMA.read_text())
        return db
    (root / "data").mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(root / "data/story.sqlite")
    db.row_factory = sqlite3.Row
    db.executescript(SCHEMA.read_text())
    return db


def sources(db):
    files = [project.files(root, db) / "source" / name for name in ("settings.txt", "rewrite.md", "style.md")]
    return "\n\n".join(f"【{p.name}】\n{p.read_text()}" for p in files if p.is_file())


@mcp.tool()
def context(subject: str = "", episode: int | None = None) -> dict[str, Any]:
    """設定資料、直近の本文、要約、最新の事実を取得。episodeは関係の有効期間だけを絞り込む。省略時は全期間。"""
    with connect() as db:
        scenes = db.execute("SELECT * FROM scenes ORDER BY id DESC LIMIT 5").fetchall()
        return dict(directions=directions.context(db), truths=truths.canon(db), projectId=project.identifier(db), source=sources(db), revision=scenes[0]["id"] if scenes else -1,
                    last=scenes[0]["body"] if scenes else "",
                    summaries=[s["summary"] for s in reversed(scenes)],
                    relationships=relations.read(db, subject, episode),
                    facts=relations.facts(db, subject, episode))


def export():
    folder = project.files(root) / "manuscript"
    folder.mkdir(parents=True, exist_ok=True)
    with connect() as db:
        for row in db.execute("SELECT * FROM scenes WHERE id>0"):
            path = folder / f'scene-{row["id"]:03}.md'
            if path.exists():
                if path.read_text() != row["body"]:
                    raise ValueError(f"原稿とDBが一致しません {path}")
                continue
            with path.open("x") as out:
                out.write(row["body"])


def submit(revision: int, summary: str, facts: list[Fact], body: str = "") -> int:
    """初回は設定のみ、以後は本文と変更事実を一括登録。revision は context の値。"""
    if str(revision) != os.getenv("STORY_EXPECTED", str(revision)):
        raise ValueError("今回の登録は終了しています")
    if not summary.strip() or not facts or (revision == -1) == bool(body.strip()):
        raise ValueError("要約・事実が必須。本文は初回のみ空にしてください")
    number = revision + 1
    export()
    if (project.files(root) / f"manuscript/scene-{number:03}.md").exists():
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


def apply_edits(snapshot: str, changes: list[Fact]) -> dict[str, int]:
    """確認済みの設定変更をまとめて反映する。"""
    from backend.knowledge import commit
    with connect() as db:
        return {"count": commit(db, snapshot, [f.model_dump() for f in changes])}


def save_relation(source_id: int, target_id: int, type_id: int, description: str = "",
                  valid_from: int | None = None, valid_to: int | None = None,
                  relation_id: int | None = None) -> int:
    """確認済みの関係を登録。既存の期間・説明を更新する場合はrelation_idを指定。"""
    with connect() as db:
        return relations.save(db, source_id, target_id, type_id, description,
                              valid_from, valid_to, relation_id)


def relation_catalog() -> dict[str, Any]:
    """登録済みの項目と関係種別のID一覧。"""
    with connect() as db:
        return relations.catalog(db)


if __name__ == "__main__":
    if not read_only and "--editor" in sys.argv:
        mcp.tool()(apply_edits)
        mcp.tool()(relation_catalog)
        mcp.tool()(save_relation)
    elif not read_only:
        mcp.tool()(submit)
    mcp.run(transport="stdio")
