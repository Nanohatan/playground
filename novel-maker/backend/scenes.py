"""Scene proposals cannot write the canonical store. Only the local author approves."""
from contextlib import closing
import hashlib
import json
import sqlite3

from backend import directions, knowledge, project, relations, truths
from backend.paths import SCHEMA


def connect(root, *, writable=False):
    path = root / "data/story.sqlite"
    if writable:
        path.parent.mkdir(parents=True, exist_ok=True)
        db = sqlite3.connect(path)
        db.executescript(SCHEMA.read_text())
    elif path.exists():
        db = sqlite3.connect(path.as_uri()+"?mode=ro", uri=True)
    else:
        db = sqlite3.connect(":memory:")
        db.executescript(SCHEMA.read_text())
    db.row_factory = sqlite3.Row
    if not writable:
        db.execute("PRAGMA query_only=ON")
    return db


def context(root, db, subject="", episode=None):
    folder = project.files(root, db) / "source"
    files = [folder / name for name in ("settings.txt", "rewrite.md", "style.md")]
    sources = "\n\n".join(f"【{p.name}】\n{p.read_text()}" for p in files if p.is_file())
    scenes = db.execute("SELECT * FROM scenes ORDER BY id DESC LIMIT 5").fetchall()
    return dict(directions=directions.context(db), truths=truths.canon(db),
                projectId=project.identifier(db), source=sources,
                revision=scenes[0]["id"] if scenes else -1,
                last=scenes[0]["body"] if scenes else "",
                summaries=[s["summary"] for s in reversed(scenes)],
                relationships=relations.read(db, subject, episode),
                facts=relations.facts(db, subject, episode))


def stamp(root, db):
    state = [context(root, db), knowledge.snapshot(db)[0]]
    return hashlib.sha256(json.dumps(state, sort_keys=True).encode()).hexdigest()


def validate(db, proposal):
    if set(proposal) != {"revision","body","summary","facts"}:
        raise ValueError("提案の形式が不正です。")
    revision, body, summary = (proposal[k] for k in ("revision","body","summary"))
    if type(revision) is not int or db.execute("SELECT coalesce(max(id),-1) FROM scenes").fetchone()[0] != revision:
        raise ValueError("場面が更新されています。再生成してください。")
    if (not isinstance(summary,str) or not summary.strip() or not isinstance(body,str)
            or (revision == -1 and body != "") or (revision >= 0 and not body.strip())):
        raise ValueError("要約が必要です。初回は本文を空にし、以後は本文を指定してください。")
    knowledge.validate(knowledge.snapshot(db)[1], proposal["facts"], limit=500)


def propose(root, db, path, proposal):
    validate(db, proposal)
    with path.open("x", encoding="utf-8") as out:
        json.dump(dict(stamp=stamp(root, db), proposal=proposal),out,ensure_ascii=False)


def export(root, db):
    folder = project.files(root, db) / "manuscript"
    folder.mkdir(parents=True, exist_ok=True)
    for number, body in db.execute("SELECT id,body FROM scenes WHERE id>0"):
        path = folder / f"scene-{number:03}.md"
        if path.exists():
            if path.read_text() != body:
                raise ValueError(f"原稿とDBが一致しません {path}")
        else:
            with path.open("x") as out:
                out.write(body)


def review(root, packet, confirm):
    proposal = packet["proposal"]
    with closing(connect(root)) as db:
        validate(db, proposal)
        if packet["stamp"] != stamp(root, db):
            raise ValueError("作品や設定が変わりました。再生成してください。")
    if not confirm(proposal):
        return None
    with closing(connect(root, writable=True)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        if packet["stamp"] != stamp(root, db):
            raise ValueError("確認中に作品や設定が変わりました。再生成してください。")
        validate(db, proposal)
        number = proposal["revision"] + 1
        path = project.files(root, db) / f"manuscript/scene-{number:03}.md"
        if path.exists() or path.is_symlink():
            raise ValueError("同名の原稿があります")
        db.execute("INSERT INTO scenes VALUES(?,?,?)", (number,proposal["body"],proposal["summary"]))
        knowledge.record_facts(db, number, knowledge.snapshot(db)[1], proposal["facts"], "生成承認")
    with closing(connect(root)) as db:
        export(root, db)
    return number
