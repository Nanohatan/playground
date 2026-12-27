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
