"""Shared canonical edits. Callers own the database transaction."""
import base64
import binascii
import hashlib
import json

from backend import project, truths

KINDS = ("人物", "場所", "世界", "物", "事件", "伏線")


def snapshot(db):
    rows = [dict(row) for row in db.execute(
        "SELECT * FROM wiki WHERE version=1 ORDER BY subject,predicate"
    )]
    images = [tuple(r) for r in db.execute("SELECT entity_id,digest FROM portraits ORDER BY entity_id")]
    state = [project.identifier(db), rows, images]
    canon = truths.canon(db)
    if canon:
        state.append(canon)
    token = hashlib.sha256(json.dumps(state, sort_keys=True).encode()).hexdigest()
    return token, rows


def validate(rows, changes, *, limit=30):
    if not isinstance(changes, list) or not 1 <= len(changes) <= limit:
        raise ValueError(f"変更は1〜{limit}件で指定してください。条件を具体的にしてください。")
    kinds = {r["subject"]: r["kind"] for r in rows}
    seen = set()
    for item in changes:
        if not isinstance(item, dict) or set(item) != {"subject", "kind", "predicate", "value", "target"}:
            raise ValueError("変更項目の形式が不正です。")
        for k, val in item.items():
            if k == "target" and val is None:
                continue
            if not isinstance(val, str) or not val.strip() or len(val) > (3000 if k == "value" else 150):
                raise ValueError("名前・属性・設定内容を確認してください。")
            item[k] = val.strip()
        name = item["subject"]
        key = name, item["predicate"]
        if key in seen or item["kind"] not in KINDS or kinds.setdefault(name, item["kind"]) != item["kind"]:
            raise ValueError("同じ属性が重複しているか、分類が既存の項目と異なります。")
        seen.add(key)
    for item in changes:
        if item["target"] is not None and item["target"] not in kinds:
            raise ValueError("関係先には登録済みの名前を指定してください。")
    return changes


def commit(db, expected, changes):
    if not db.in_transaction:
        db.execute("BEGIN IMMEDIATE")
    token, rows = snapshot(db)
    if token != expected:
        raise ValueError("別の変更がありました。再度提案を作成してください。")
    scene = db.execute("SELECT max(id) FROM scenes").fetchone()[0]
    if scene is None:
        db.execute("INSERT INTO scenes VALUES(0,'','設定登録')")
        scene = 0
    return record_facts(db, scene, rows, validate(rows, changes), "確定編集")


def record_facts(db, scene, rows, changes, status):
    index = {(r["subject"], r["predicate"]): r for r in rows}
    for item in changes:
        key = item["subject"], item["predicate"]
        old = index.get(key)
        db.execute("INSERT INTO edit_log(previous,updated) VALUES(?,?)",
                   (json.dumps(old, ensure_ascii=False), json.dumps(item, ensure_ascii=False)))
        db.execute("""
            INSERT INTO facts VALUES(:subject,:kind,:predicate,:value,:target,:scene)
            ON CONFLICT(subject,predicate,scene) DO UPDATE SET value=excluded.value,target=excluded.target
        """, dict(item, scene=scene))
        db.execute("INSERT OR REPLACE INTO evidence VALUES(?,?,?,?,?,NULL,NULL)",
                   (*key, scene, status, "設定編集" if status == "確定編集" else "場面生成"))
    return len(changes)


def decode_portrait(data):
    prefix = "data:image/jpeg;base64,"
    if not isinstance(data, str) or not data.startswith(prefix):
        raise ValueError("人物画像を選び直してください。")
    try:
        raw = base64.b64decode(data[len(prefix):], validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ValueError("画像データを読み取れません。") from exc
    if not raw.startswith(b"\xff\xd8\xff") or not raw.endswith(b"\xff\xd9") or len(raw)>2000000:
        raise ValueError("2MB以内のJPEG画像に変換できませんでした。")
    return raw


def edit_character(db, payload, create=False):
    name, values = payload.get("name"), payload.get("values")
    if not isinstance(name, str) or not isinstance(values, dict):
        raise ValueError("人物名と編集内容を確認してください。")
    token, rows = snapshot(db)
    if token != payload.get("token"):
        raise ValueError("設定が更新されました。入力内容を控え、ページを再読み込みしてください。")
    own = {r["predicate"]: r for r in rows if r["subject"] == name and r["kind"] == "人物"}
    if create:
        name = name.strip()
        if "newName" in payload or db.execute("SELECT 1 FROM entities WHERE name=?", (name,)).fetchone():
            raise ValueError("その名前はすでに登録されています。")
        values = values or {"正式名":name}
    elif not own:
        raise ValueError("登録済みの人物を選んでください。")
    changes = []
    for key, value in values.items():
        old = own.get(key, {})
        target = None if (old.get("status") or "").startswith("旧稿・") else old.get("target")
        changes.append(dict(subject=name, kind="人物", predicate=key, value=value, target=target))
    new = payload.get("newName",name)
    if not isinstance(new,str) or not 1 <= len(new.strip()) <= 150 or any(c in new for c in "\r\n\x00"):
        raise ValueError("名前は1〜150文字の1行で入力してください。")
    new = new.strip()
    if not changes and new == name and "portrait" not in payload:
        raise ValueError("変更がありません。")
    db.execute("PRAGMA foreign_keys=ON")
    if changes:
        commit(db, token, changes)
    else:
        db.execute("BEGIN IMMEDIATE")
        if snapshot(db)[0] != token:
            raise ValueError("設定が更新されました。再読み込みしてください。")
    entity = db.execute("SELECT id FROM entities WHERE name=?", (name,)).fetchone()[0]

    def log(key, before, after):
        def item(value):
            return json.dumps(dict(subject=new,kind="人物",predicate=key,value=value,target=None),
                              ensure_ascii=False)
        db.execute("INSERT INTO edit_log(previous,updated) VALUES(?,?)",(item(before),item(after)))

    if new != name:
        if db.execute("SELECT 1 FROM entities WHERE name=?", (new,)).fetchone():
            raise ValueError("その名前はすでに登録されています。")
        db.execute("PRAGMA defer_foreign_keys=ON")
        db.execute("UPDATE entities SET name=? WHERE id=?", (new,entity))
        db.execute("UPDATE facts SET subject=? WHERE subject=?", (new,name))
        db.execute("UPDATE evidence SET subject=? WHERE subject=?", (new,name))
        db.execute("""UPDATE facts SET target=?,
                       value=CASE WHEN value=? THEN ? WHEN value=? THEN ? ELSE value END
                       WHERE target=?""", (new,name,new,name+"。",new+"。",name))
        db.execute("UPDATE facts SET value=? WHERE subject=? AND predicate='正式名' AND value=?",
                   (new,new,name))
        log("名前",name,new)
    if "portrait" in payload:
        existed = db.execute("SELECT 1 FROM portraits WHERE entity_id=?", (entity,)).fetchone()
        if payload["portrait"] is None:
            db.execute("DELETE FROM portraits WHERE entity_id=?", (entity,))
        else:
            raw = decode_portrait(payload["portrait"])
            db.execute("INSERT OR REPLACE INTO portraits VALUES(?,?,?)",
                       (entity,raw,hashlib.sha256(raw).hexdigest()))
        log("人物画像","登録済み" if existed else "未登録",
            "削除" if payload["portrait"] is None else "差し替え" if existed else "登録")
    return {"count":len(changes)+int(new!=name)+int("portrait" in payload)}
