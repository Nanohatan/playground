import os
import argparse
from contextlib import closing
from backend import knowledge, relations, scenes
from pathlib import Path
from typing import Any, Literal

from mcp.server.fastmcp import FastMCP
from pydantic import BaseModel, ConfigDict, Field

root = Path(os.environ.get("STORY_ROOT", Path(__file__).parent)).resolve()
mcp = FastMCP("story")
proposal_path = None


class Fact(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    subject: str = Field(min_length=1)
    kind: Literal["人物", "場所", "物", "世界", "事件", "伏線"]
    predicate: str = Field(min_length=1)
    value: str = Field(min_length=1)
    target: str | None = Field(default=None, min_length=1)


@mcp.tool()
def context(subject: str = "", episode: int | None = None) -> dict[str, Any]:
    """作品の資料、直近の場面、指定話で有効な関係と設定を取得する。"""
    with closing(scenes.connect(root)) as db:
        db.execute("BEGIN")
        return scenes.context(root, db, subject, episode)


def propose_scene(revision: int, summary: str, facts: list[Fact], body: str = "") -> str:
    """本文と設定を作者の確認用に一度だけ提案する。作品には保存しない。"""
    with closing(scenes.connect(root)) as db:
        db.execute("BEGIN")
        scenes.propose(root, db, proposal_path, dict(revision=revision, body=body,
                       summary=summary, facts=[f.model_dump() for f in facts]))
    return "提案を受け付けました。作者の承認待ちです。"


def apply_edits(snapshot: str, changes: list[Fact]) -> dict[str, int]:
    """確認済みの設定変更をまとめて反映する。"""
    with closing(scenes.connect(root, writable=True)) as db, db:
        return {"count": knowledge.commit(db, snapshot, [f.model_dump() for f in changes])}


def save_relation(source_id: int, target_id: int, type_id: int, description: str = "",
                  valid_from: int | None = None, valid_to: int | None = None,
                  relation_id: int | None = None) -> int:
    """確認済みの関係を登録。既存の期間・説明を更新する場合はrelation_idを指定。"""
    with closing(scenes.connect(root, writable=True)) as db, db:
        return relations.save(db, source_id, target_id, type_id, description,
                              valid_from, valid_to, relation_id)


def relation_catalog() -> dict[str, Any]:
    """登録済みの項目と関係種別のID一覧。"""
    with closing(scenes.connect(root, writable=True)) as db, db:
        return relations.catalog(db)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(allow_abbrev=False)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--read-only", action="store_true")
    modes.add_argument("--editor", action="store_true")
    modes.add_argument("--propose", type=Path, metavar="OUTPUT")
    args = parser.parse_args()
    if args.editor:
        mcp.tool()(apply_edits)
        mcp.tool()(relation_catalog)
        mcp.tool()(save_relation)
    elif args.propose:
        proposal_path = args.propose
        mcp.tool()(propose_scene)
    mcp.run(transport="stdio")
