CREATE TABLE IF NOT EXISTS scenes(
    id INTEGER PRIMARY KEY, body TEXT NOT NULL, summary TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS facts(
    subject TEXT, kind TEXT, predicate TEXT, value TEXT, target TEXT,
    scene INTEGER REFERENCES scenes(id),
    PRIMARY KEY(subject, predicate, scene));
CREATE TABLE IF NOT EXISTS evidence(
    subject TEXT, predicate TEXT, scene INTEGER, status TEXT,
    episode TEXT, lines TEXT, excerpt TEXT,
    PRIMARY KEY(subject,predicate,scene),
    FOREIGN KEY(subject,predicate,scene) REFERENCES facts(subject,predicate,scene));
CREATE TABLE IF NOT EXISTS work(title TEXT);
CREATE VIEW IF NOT EXISTS wiki AS
SELECT f.*, e.status, e.episode, e.lines, e.excerpt,
       row_number() OVER(PARTITION BY f.subject,f.predicate ORDER BY f.scene DESC) AS version
FROM facts f LEFT JOIN evidence e USING(subject,predicate,scene);

CREATE TABLE IF NOT EXISTS edit_log(
    id INTEGER PRIMARY KEY, edited_at TEXT DEFAULT CURRENT_TIMESTAMP,
    previous TEXT, updated TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS outlines(
    episode INTEGER PRIMARY KEY CHECK(episode > 0),
    revision INTEGER NOT NULL,
    plan TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS project_info(
    id INTEGER PRIMARY KEY CHECK(id=1), synopsis TEXT NOT NULL);

PRAGMA foreign_keys=ON;
BEGIN IMMEDIATE;
CREATE TABLE IF NOT EXISTS entities(
    id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, kind TEXT NOT NULL);
INSERT OR IGNORE INTO entities(name,kind)
    SELECT DISTINCT subject,kind FROM facts ORDER BY subject;
CREATE TRIGGER IF NOT EXISTS register_entity AFTER INSERT ON facts BEGIN
    INSERT INTO entities(name,kind) VALUES(NEW.subject,NEW.kind)
        ON CONFLICT(name) DO NOTHING;
END;

-- Keep the original evidence keys and a single copy of every attribute.
CREATE VIEW IF NOT EXISTS attributes AS
    SELECT s.id entity_id, w.predicate key, w.value, t.id reference_id,
           w.scene, w.version, w.status
    FROM wiki w JOIN entities s ON s.name=w.subject
    LEFT JOIN entities t ON t.name=w.target;

CREATE TABLE IF NOT EXISTS relation_types(
    id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, category TEXT NOT NULL,
    from_attribute INTEGER NOT NULL DEFAULT 0 CHECK(from_attribute IN (0,1)));
INSERT OR IGNORE INTO relation_types(name,category,from_attribute) VALUES
    ('兄','家族',1),('妹','家族',1),('叔父','家族',1),('双子','家族',1),
    ('通学先','所属',1),('領地','統治',1),('筆頭貴族','統治',1),('契約','契約',1),
    ('所属','所属',1),('友人','友好',1),('師匠','師弟',1),('弟子','師弟',1),
    ('信頼','感情',0),('警戒','感情',0),('敵対','敵対',0),('主君','主従',0);
CREATE TABLE IF NOT EXISTS relationships(
    id INTEGER PRIMARY KEY,
    source_id INTEGER NOT NULL REFERENCES entities(id),
    target_id INTEGER NOT NULL REFERENCES entities(id),
    type_id INTEGER NOT NULL REFERENCES relation_types(id),
    description TEXT NOT NULL DEFAULT '',
    valid_from INTEGER CHECK(typeof(valid_from) IN ('null','integer') AND valid_from>0),
    valid_to INTEGER CHECK(typeof(valid_to) IN ('null','integer') AND valid_to>0),
    CHECK(source_id<>target_id), CHECK(valid_from<=valid_to));
CREATE INDEX IF NOT EXISTS outgoing ON relationships(source_id,type_id,target_id,valid_from);
CREATE INDEX IF NOT EXISTS incoming ON relationships(target_id,type_id);
CREATE TRIGGER IF NOT EXISTS check_relation_insert AFTER INSERT ON relationships
WHEN EXISTS(SELECT 1 FROM relationships r WHERE r.id<>NEW.id
    AND r.source_id=NEW.source_id AND r.target_id=NEW.target_id AND r.type_id=NEW.type_id
    AND (NEW.valid_to IS NULL OR r.valid_from IS NULL OR r.valid_from<=NEW.valid_to)
    AND (r.valid_to IS NULL OR NEW.valid_from IS NULL OR NEW.valid_from<=r.valid_to))
BEGIN SELECT RAISE(ABORT,'同じ関係の期間が重複しています。'); END;
CREATE TRIGGER IF NOT EXISTS check_relation_update AFTER UPDATE ON relationships
WHEN EXISTS(SELECT 1 FROM relationships r WHERE r.id<>NEW.id
    AND r.source_id=NEW.source_id AND r.target_id=NEW.target_id AND r.type_id=NEW.type_id
    AND (NEW.valid_to IS NULL OR r.valid_from IS NULL OR r.valid_from<=NEW.valid_to)
    AND (r.valid_to IS NULL OR NEW.valid_from IS NULL OR NEW.valid_from<=r.valid_to))
BEGIN SELECT RAISE(ABORT,'同じ関係の期間が重複しています。'); END;

-- Explicit periods replace the implicit unbounded edge for this exact triple.
CREATE VIEW IF NOT EXISTS relation_edges AS
    SELECT * FROM relationships
    UNION ALL
    SELECT NULL,a.entity_id,a.reference_id,t.id,a.value,NULL,NULL FROM attributes a
    JOIN relation_types t ON t.name=a.key AND t.from_attribute=1
    WHERE a.version=1 AND coalesce(a.status,'') NOT LIKE '旧稿・%'
      AND a.entity_id<>a.reference_id AND NOT EXISTS(
        SELECT 1 FROM relationships r WHERE r.source_id=a.entity_id
        AND r.target_id=a.reference_id AND r.type_id=t.id);
COMMIT;

-- No row means the original project, including its existing file locations.
CREATE TABLE IF NOT EXISTS active_project(
    id INTEGER PRIMARY KEY CHECK(id=1), folder TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS portraits(
    entity_id INTEGER PRIMARY KEY REFERENCES entities(id) ON DELETE CASCADE,
    jpeg BLOB NOT NULL, digest TEXT NOT NULL);

-- Proposals are never joined to wiki or included in the writing context.
CREATE TABLE IF NOT EXISTS analyses(
    id TEXT PRIMARY KEY, source TEXT NOT NULL, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    fingerprint TEXT NOT NULL, result TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS analyses_source ON analyses(source,created);

CREATE TABLE IF NOT EXISTS consultations(
    id TEXT PRIMARY KEY, title TEXT NOT NULL, revision INTEGER NOT NULL,
    updated TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, discussion TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS concept_art(
    id TEXT PRIMARY KEY, title TEXT NOT NULL, jpeg BLOB NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS art_tags(
    art_id TEXT NOT NULL REFERENCES concept_art(id) ON DELETE CASCADE,
    entity_id INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    PRIMARY KEY(art_id,entity_id));
CREATE INDEX IF NOT EXISTS tagged_person ON art_tags(entity_id);

-- Author-only canon is independent of scene observations and AI edits.
CREATE TABLE IF NOT EXISTS truths(
    id TEXT PRIMARY KEY,
    statement TEXT NOT NULL UNIQUE CHECK(length(statement) BETWEEN 1 AND 2000),
    secret INTEGER NOT NULL DEFAULT 1 CHECK(secret IN (0,1)),
    revision INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS directions(
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL, goal TEXT NOT NULL, kind TEXT NOT NULL,
    priority TEXT NOT NULL, status TEXT NOT NULL, timing TEXT NOT NULL,
    current TEXT NOT NULL, scope TEXT NOT NULL, limits TEXT NOT NULL,
    audience TEXT NOT NULL, truth TEXT REFERENCES truths(id),
    revision INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS direction_people(
    direction_id TEXT NOT NULL REFERENCES directions(id) ON DELETE CASCADE,
    entity_id INTEGER NOT NULL REFERENCES entities(id),
    PRIMARY KEY(direction_id,entity_id)
);

CREATE TABLE IF NOT EXISTS expression_votes(
    card TEXT PRIMARY KEY, vote INTEGER NOT NULL CHECK(vote IN (-1,1)), note TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS expression_master(
    id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL, revision INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS trial_batches(
    id TEXT PRIMARY KEY, theme TEXT NOT NULL, target INTEGER NOT NULL,
    length INTEGER NOT NULL, writer TEXT NOT NULL, guidance TEXT NOT NULL,
    variations TEXT NOT NULL, error TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS trial_texts(
    batch TEXT NOT NULL REFERENCES trial_batches(id), position INTEGER NOT NULL,
    body TEXT NOT NULL, PRIMARY KEY(batch, position));

CREATE TABLE IF NOT EXISTS story_structure(
    id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, body TEXT NOT NULL);
