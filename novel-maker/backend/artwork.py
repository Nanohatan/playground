"""Project-local concept art. Images are loaded separately in the live portal."""
import base64
import uuid

from backend.knowledge import decode_portrait


def catalog(db, embed=False):
    tags = {}
    for key, person in db.execute("SELECT art_id,entity_id FROM art_tags"):
        tags.setdefault(key, []).append(person)
    items = []
    columns = "id,title,revision" + (",jpeg" if embed else "")
    for row in db.execute(f"SELECT {columns} FROM concept_art ORDER BY rowid DESC"):
        key, title, revision = row[:3]
        src = ("data:image/jpeg;base64," + base64.b64encode(row[3]).decode()
               if embed else "/art/image/" + key)
        items.append(dict(id=key, title=title, revision=revision, tags=tags.get(key, []), src=src))
    return items


def save(db, route, body):
    db.execute("PRAGMA foreign_keys=ON")
    if not db.in_transaction:
        db.execute("BEGIN IMMEDIATE")
    key = body.get("id")
    if key is not None or route == "/art/delete":
        if not isinstance(key, str):
            raise ValueError("画像を選択してください。")
        current = db.execute("SELECT revision FROM concept_art WHERE id=?", (key,)).fetchone()
        if not current or current[0] != body.get("revision"):
            raise ValueError("画像情報が変更されました。再読み込みしてください。")
        if route == "/art/delete":
            db.execute("DELETE FROM art_tags WHERE art_id=?", (key,))
            db.execute("DELETE FROM concept_art WHERE id=?", (key,))
            return {"ok": True}
    title, tags = body.get("title"), body.get("tags")
    if not isinstance(title, str) or not 1 <= len(title.strip()) <= 150:
        raise ValueError("タイトルは1〜150文字で入力してください。")
    if not isinstance(tags, list) or any(type(t) is not int for t in tags):
        raise ValueError("人物タグを確認してください。")
    people = {r[0] for r in db.execute("SELECT id FROM entities WHERE kind='人物'")}
    if not set(tags) <= people:
        raise ValueError("タグに指定した人物が見つかりません。再読み込みしてください。")
    if key is None:
        key = uuid.uuid4().hex
        db.execute("INSERT INTO concept_art(id,title,jpeg) VALUES(?,?,?)",
                   (key, title.strip(), decode_portrait(body.get("image"))))
    else:
        db.execute("UPDATE concept_art SET title=?,revision=revision+1 WHERE id=?", (title.strip(), key))
        db.execute("DELETE FROM art_tags WHERE art_id=?", (key,))
    db.executemany("INSERT INTO art_tags VALUES(?,?)", [(key, t) for t in set(tags)])
    return {"id": key}
