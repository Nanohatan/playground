"""Directed story relations. Episode bounds are inclusive and independent of scene IDs."""
import sqlite3


def read(db, subject="", episode=None):
    if episode is not None and (type(episode) is not int or episode < 1):
        raise ValueError("話数は1以上で指定してください。")
    return [dict(row) for row in db.execute("""
        SELECT r.*, s.name subject, d.name target, t.name predicate,
               t.category, r.description value
        FROM relation_edges r JOIN entities s ON s.id=r.source_id
        JOIN entities d ON d.id=r.target_id JOIN relation_types t ON t.id=r.type_id
        WHERE (:name='' OR s.name=:name OR d.name=:name)
          AND (:ep IS NULL OR ((valid_from IS NULL OR valid_from<=:ep)
                           AND (valid_to IS NULL OR valid_to>=:ep)))
        ORDER BY s.name,d.name,t.name,valid_from
    """, {"name": subject, "ep": episode})]


def save(db, source_id, target_id, type_id, description="", valid_from=None,
         valid_to=None, relation_id=None):
    ids = [source_id, target_id, type_id]
    if any(type(i) is not int or i<1 for i in ids+[x for x in (valid_from, valid_to, relation_id) if x is not None]):
        raise ValueError("IDと話数には正の整数を指定してください。")
    if not isinstance(description, str) or len(description)>2000:
        raise ValueError("説明は2000文字以内にしてください。")
    if source_id == target_id or (valid_to and valid_from and valid_to < valid_from):
        raise ValueError("相手または期間を確認してください。")
    db.execute("PRAGMA foreign_keys=ON")
    try:
        if relation_id is None:
            return db.execute("INSERT INTO relationships(source_id,target_id,type_id,description,valid_from,valid_to) VALUES(?,?,?,?,?,?)",
                              (*ids, description, valid_from, valid_to)).lastrowid
        result = db.execute("""UPDATE relationships SET description=?,valid_from=?,valid_to=?
                               WHERE id=? AND source_id=? AND target_id=? AND type_id=?""",
                            (description, valid_from, valid_to, relation_id, *ids))
        if not result.rowcount:
            raise ValueError("対象の関係が見つかりません。")
        return relation_id
    except sqlite3.IntegrityError as exc:
        raise ValueError("登録先のID、関係の種類、期間の重複を確認してください。") from exc


def catalog(db):
    return dict(entities=[dict(row) for row in db.execute("SELECT * FROM entities ORDER BY name")],
                relation_types=[dict(row) for row in db.execute("SELECT * FROM relation_types ORDER BY category,name")])


def facts(db, subject="", episode=None):
    facts = db.execute("""
        SELECT subject,kind,predicate,value,target,scene,status,episode,
               (SELECT id FROM entities WHERE name=f.subject) entity_id FROM wiki f WHERE version=1 AND scene=(
            SELECT max(scene) FROM facts WHERE subject=f.subject
            AND predicate=f.predicate)
        AND (? IS NULL OR NOT EXISTS (
            SELECT 1 FROM relationships r JOIN entities s ON s.id=r.source_id
            JOIN entities d ON d.id=r.target_id JOIN relation_types t ON t.id=r.type_id
            WHERE s.name=f.subject AND d.name=f.target AND t.name=f.predicate AND t.from_attribute=1))
        AND (?='' OR subject=? OR target=?) AND coalesce(status,'') NOT LIKE '旧稿・%' ORDER BY subject,predicate
    """, (episode, subject, subject, subject))
    return [dict(row) for row in facts]
