"""Local SQLite snapshots. Only server-created filenames are accepted."""
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
import json
from backend import project
from backend import plan_files
import uuid
import os
import re
import sqlite3
import tempfile

from backend.paths import IMPORT_SQL, SCHEMA
NAME = re.compile(r"[0-9]{8}-[0-9]{12}-(manual|reset|restore|fresh|plan|undo)\.sqlite")
SETTINGS = ("truths", "entities", "relation_types", "facts", "evidence", "relationships", "edit_log", "portraits", "concept_art", "art_tags", "analyses", "consultations", "directions", "direction_people")
TABLES = ("story_structure", "trial_batches", "trial_texts", "expression_votes", "expression_master", "work", "project_info", "outlines", "scenes") + SETTINGS


def listing(folder):
    return sorted((p.name for p in folder.glob("*.sqlite")
                   if NAME.fullmatch(p.name) and not p.is_symlink() and p.is_file()), reverse=True)


def snapshot(data, reason):
    folder = data / "backups"
    folder.mkdir(exist_ok=True)
    name = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S%f-") + reason + ".sqlite"
    return copy_database(data, folder, name)


def copy_database(data, folder, name):
    with tempfile.NamedTemporaryFile(dir=folder, delete=False) as tmp:
        path = Path(tmp.name)
    try:
        # A separate reader can back up while the caller reserves the write lock.
        uri = (data / "story.sqlite").resolve().as_uri() + "?mode=ro"
        with closing(sqlite3.connect(uri, uri=True)) as reader, closing(sqlite3.connect(path)) as out:
            reader.backup(out)
            if out.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
                raise ValueError("バックアップを検証できませんでした。")
        os.replace(path, folder / name)
        return name
    finally:
        path.unlink(missing_ok=True)


def initial(db, seed):
    payload = json.loads(seed.read_text())
    if not isinstance(payload, dict) or not payload.get("facts") or not isinstance(payload["facts"], list):
        raise ValueError("初期設定が空か、形式が不正です。")
    db.executescript(SCHEMA.read_text())
    db.execute("CREATE TEMP TABLE seed(payload TEXT)")
    db.execute("INSERT INTO seed VALUES (?)", (json.dumps(payload),))
    db.executescript(IMPORT_SQL.read_text())


def replace(db, source, tables):
    # Preserve the IDs of names present in both the live and initial settings.
    if tables == SETTINGS:
        ids = dict(db.execute("SELECT name,id FROM entities"))
        next_id = max(ids.values(), default=0) + 1
        source.execute("DELETE FROM entities")
        for name, kind in source.execute("SELECT DISTINCT subject,kind FROM facts ORDER BY subject"):
            if name not in ids:
                ids[name] = next_id
                next_id += 1
            source.execute("INSERT INTO entities VALUES(?,?,?)", (ids[name], name, kind))
    for table in reversed(tables):
        db.execute(f"DELETE FROM {table}")
    if tables == SETTINGS:
        db.execute("""INSERT INTO scenes VALUES(0,'',?)
                      ON CONFLICT(id) DO UPDATE SET summary=excluded.summary""",
                   source.execute("SELECT summary FROM scenes WHERE id=0").fetchone())
    for table in tables:
        if table in ("story_structure", "trial_batches","trial_texts","expression_votes","expression_master","truths","portraits","concept_art","art_tags","analyses","consultations","directions","direction_people") and not source.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone():
            continue  # Older backups lack these optional tables.
        rows = source.execute(f"SELECT * FROM {table}")
        cols = db.execute(f"SELECT * FROM {table} LIMIT 0").description
        if [c[0] for c in cols] != [c[0] for c in rows.description]:
            raise ValueError("バックアップと現在のDBの形式が異なります。")
        db.executemany(f"INSERT INTO {table} VALUES({','.join('?' for _ in cols)})", rows)
    if db.execute("PRAGMA foreign_key_check").fetchone():
        raise ValueError("復元するデータの参照先に不整合があります。")


def action(root, db, operation, payload):
    data = root / "data"
    folder = data / "backups"
    seed = data / "seed.json"
    if operation == "list":
        return dict(files=listing(folder), canReset=seed.is_file() and not project.identifier(db))
    if operation not in ("manual", "reset", "restore", "fresh"):
        raise ValueError("操作を確認してください。")
    if operation != "manual" and payload.get("confirm") != operation:
        raise ValueError("操作の確認が必要です。")
    db.execute("PRAGMA foreign_keys=ON")
    with db:
        db.execute("BEGIN IMMEDIATE")
        if operation == "manual":
            return {"saved": snapshot(data, operation)}
        if operation == "fresh":
            title = payload.get("title")
            if not isinstance(title, str) or not 1 <= len(title.strip()) <= 150:
                raise ValueError("新しい作品名を1〜150文字で入力してください。")
            saved = snapshot(data, operation)
            archive(data, db)
            with closing(sqlite3.connect(":memory:")) as empty:
                empty.executescript(SCHEMA.read_text())
                replace(db, empty, TABLES)
            db.execute("INSERT INTO work VALUES(?)", (title.strip(),))
            db.execute("INSERT OR REPLACE INTO active_project VALUES(1,?)", (uuid.uuid4().hex,))
            files = project.files(root, db)
            (files / "source").mkdir(parents=True)
            (files / "manuscript").mkdir()
            return {"saved": saved}
        if operation == "restore":
            name = payload.get("name")
            if name not in listing(folder):
                raise ValueError("指定したバックアップが見つかりません。")
            uri = (folder / name).resolve().as_uri() + "?mode=ro"
        else:
            if project.identifier(db) or not seed.is_file():
                raise ValueError("初期設定がありません。")
            uri = ":memory:"
        with closing(sqlite3.connect(uri, uri=True)) as source:
            if operation == "reset":
                initial(source, seed)
            elif source.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
                raise ValueError("バックアップが破損しています。")
            files = plan_files.restore(source, project.files(root,source)) if operation=="restore" else {}
            saved = snapshot(data, "undo" if files else operation)
            plan_files.attach(folder/saved,files)
            if operation == "restore" and project.identifier(source) != project.identifier(db):
                archive(data, db)
            replace(db, source, SETTINGS if operation == "reset" else TABLES)
            if operation == "restore":
                key = project.identifier(source)
                db.execute("DELETE FROM active_project")
                if key:
                    db.execute("INSERT INTO active_project VALUES(1,?)", (key,))
                if files:
                    plan_files.finish(db,files)
        return {"saved": saved}


def catalog(data, db):
    def entry(conn, path):
        row = conn.execute("SELECT title FROM work LIMIT 1").fetchone()
        return dict(id=project.identifier(conn) or "original",
                    title=row[0] if row else "無題の作品", path=path)

    active = entry(db, None)
    result = {active["id"]: active}
    paths = list((data / "projects").glob("*/current.sqlite"))
    paths.extend(data/"backups"/name for name in listing(data/"backups"))
    for path in paths:
        if path.is_symlink() or not path.is_file():
            continue
        try:
            with closing(sqlite3.connect(path.resolve().as_uri()+"?mode=ro", uri=True)) as conn:
                item = entry(conn, path)
                if path.name == "current.sqlite" and item["id"] != path.parent.name:
                    continue
                result.setdefault(item["id"], item)
        except (sqlite3.Error, ValueError):
            if path.name == "current.sqlite":
                raise ValueError("作品データを読み取れません。バックアップを確認してください。")
    return result


def projects(root, db, operation, payload):
    data = root / "data"
    if operation == "list":
        return {"projects": [dict(id=x["id"],title=x["title"]) for x in catalog(data,db).values()]}
    if operation == "create":
        return action(root, db, "fresh", dict(title=payload.get("title"), confirm="fresh"))
    if operation != "switch":
        raise ValueError("作品の操作が不正です。")
    db.execute("PRAGMA foreign_keys=ON")
    with db:
        db.execute("BEGIN IMMEDIATE")
        key = payload.get("id")
        item = catalog(data,db).get(key) if isinstance(key,str) else None
        if not item or not item["path"]:
            raise ValueError("切り替え先の作品を確認してください。")
        with closing(sqlite3.connect(item["path"].resolve().as_uri()+"?mode=ro",uri=True)) as source:
            if source.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                raise ValueError("作品の整合性を確認できませんでした。")
            archive(data, db)
            replace(db, source, TABLES)
            db.execute("DELETE FROM active_project")
            if key != "original":
                db.execute("INSERT INTO active_project VALUES(1,?)",(key,))
        return {"ok":True}


def archive(data, db):
    folder = data / "projects" / (project.identifier(db) or "original")
    folder.mkdir(parents=True,exist_ok=True)
    copy_database(data, folder, "current.sqlite")
