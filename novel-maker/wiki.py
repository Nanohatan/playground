"""Build a standalone local wiki or serve its live view inside the Dev Container."""
import argparse
import re
import base64
import subprocess
from backend import manuscripts as drafts_api
from urllib.parse import urlsplit

from backend import serial, structure, artwork, truths, directions, trials
from backend import editor
from backend import cli_status, ai
from backend.ai import codex
from backend.writing_jobs import WritingJobs
import threading
from contextlib import nullcontext
from backend import project
from backend import relations
import json
import sqlite3
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from backend.paths import ROOT as root, IMPORT_SQL, PORTAL, SCHEMA
data = root / "data"
write_lock = threading.Lock()
jobs = WritingJobs()
trial_runner = trials.Runner()
gemma = None


def write_remote(route, body, project_id, engines):
    with sqlite3.connect(data / "story.sqlite") as db:
        db.row_factory = sqlite3.Row
        if (project.identifier(db) or "original") != project_id:
            raise ValueError("作品が切り替わりました。")
        if route == "/serial/step":
            return serial.step(root, db, body, engines)
        return editor.action(root, db, route, body, engines=engines)



def manuscripts(db, directory):
    drafts = []
    if directory:
        for path in (directory / "manuscript/rewrite").glob("episode-*.md"):
            if drafts_api.NAME.fullmatch(path.name) and path.is_file() and not path.is_symlink():
                drafts.append(drafts_api.document(path))
        drafts.sort(key=lambda d: d["date"], reverse=True)
    scenes = [dict(id=f"scene-{r['id']}", scene=r["id"], body=r["body"])
              for r in db.execute("SELECT id,body FROM scenes WHERE id>0 ORDER BY id")]
    return drafts + scenes


def render(db, directory=None, embed=False):
    db.row_factory = sqlite3.Row
    if directory:
        directory = project.files(directory, db)
    title = db.execute("SELECT title FROM work LIMIT 1").fetchone()
    rows = db.execute("SELECT * FROM wiki ORDER BY scene,subject,predicate")
    logs = [dict(date=r["edited_at"].replace(" ", "T")+"Z",
                 before=json.loads(r["previous"] or "null"), after=json.loads(r["updated"]))
            for r in db.execute("SELECT * FROM edit_log ORDER BY id DESC")]
    renamed = {}
    for entry in logs:
        after = entry["after"]
        current = renamed.get(after["subject"], after["subject"])
        if after["predicate"] == "名前" and entry["before"] and after["value"] == after["subject"]:
            renamed[entry["before"]["value"]] = current
        entry["after"] = dict(after, subject=current)
    plans = {str(r["episode"]): json.loads(r["plan"]) for r in db.execute("SELECT * FROM outlines")}
    synopsis = db.execute("SELECT synopsis FROM project_info WHERE id=1").fetchone()
    notes = directory / "source/style.md" if directory else None
    portraits = {r["name"]:"data:image/jpeg;base64,"+base64.b64encode(r["jpeg"]).decode("ascii")
                 for r in db.execute("SELECT name,jpeg FROM portraits JOIN entities ON entities.id=entity_id")}
    payload = dict(writer="gemma" if gemma else "codex", writerModel="Gemma 4 E2B IT · Colab" if gemma else cli_status.MODEL, directions=directions.read(db), directionOptions=directions.OPTIONS, truths=truths.read(db), art=artwork.catalog(db, embed), portraits=portraits, editToken=editor.snapshot(db)[0], cliModel=cli_status.MODEL, projectId=project.identifier(db), title=title[0] if title else "無題の作品", rows=[dict(r) for r in rows],
                   relationships=relations.read(db), **relations.catalog(db),
                   structure=structure.read(db), beatInfo=structure.BEATS, coreLabels=structure.CORE, logs=logs, plans=plans, synopsis=synopsis[0] if synopsis else "",
                   notes=notes.read_text() if notes and notes.is_file() else "",
                   drafts=manuscripts(db, directory))
    template = (PORTAL / "wiki.html").read_text()
    for key, path in (("FORMS", "edit.html"), ("CSS", "layout.css"),
                      ("FEEDBACK", "feedback.js"), ("STRUCTURE", "structure.js"), ("EDITOR", "editor.js"), ("VN", "vn.js"), ("WRITER", "writer.js"), ("ANALYSIS", "analysis.js"), ("CONSULT", "consult.js"), ("DIRECTIONS", "directions.js"), ("APP", "app.js")):
        template = template.replace("__"+key+"__", (PORTAL / path).read_text())
    return template.replace("__DATA__", json.dumps(payload, ensure_ascii=False).replace("<", r"\u003c"))


def page(embed=False):
    with sqlite3.connect(f"file:{data}/story.sqlite?mode=ro", uri=True) as db:
        return render(db, root, embed).encode()


def allowed_origin(host, origin):
    local = re.fullmatch(r"(?:localhost|127\.0\.0\.1)(?::[0-9]{1,5})?", host)
    if local and origin == "http://" + host:
        return True
    # The tunnel can preserve the public Host or rewrite it to the local service.
    try:
        public = (root / "private/tunnel-origin.txt").read_text(encoding="utf-8").strip().rstrip("/").lower()
    except (OSError, UnicodeError):
        return False
    if not re.fullmatch(r"https://[a-z0-9.-]+(?::[0-9]{1,5})?", public):
        return False
    return origin == public and (bool(local) or host.lower() == public[8:])


class Handler(BaseHTTPRequestHandler):
    def send(self, body, code=200, mime="text/html"):
        self.send_response(code)
        self.send_header("Content-Type", mime if mime.startswith("image/") or mime=="application/epub+zip" else mime + "; charset=utf-8")
        if mime=="application/epub+zip":
            self.send_header("Content-Disposition", 'attachment; filename="novel.epub"')
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = urlsplit(self.path).path
        if path in ("/", "/edit"):
            return self.send(page())
        if path.startswith("/art/image/"):
            with sqlite3.connect(f"file:{data}/story.sqlite?mode=ro", uri=True) as db:
                row = db.execute("SELECT jpeg FROM concept_art WHERE id=?", (path.split("/")[-1],)).fetchone()
            if row:
                return self.send(row[0], mime="image/jpeg")
        self.send_error(404)

    def do_POST(self):
        host = self.headers.get("Host", "")
        if (len(self.headers.get_all("Host", [])) != 1
                or len(self.headers.get_all("Origin", [])) != 1
                or not allowed_origin(host, self.headers.get("Origin", ""))
                or self.headers.get("X-Editor") != "1"
                or self.headers.get_content_type() != "application/json"):
            return self.send_error(403)
        try:
            size = int(self.headers.get("Content-Length", "0"))
            limit = 3200000 if self.path.startswith(("/character/","/art/")) else 2000000 if self.path.startswith("/draft/") else 512000
            if not 0 < size <= limit:
                raise ValueError("リクエストのサイズが不正です。")
            body = json.loads(self.rfile.read(size))
            lock = nullcontext() if (self.path.startswith(("/cli/","/consult/")) and self.path!="/consult/apply") or self.path in ("/draft/chat","/character/describe","/character/suggest","/analysis/run") else write_lock
            if not isinstance(body, dict):
                raise ValueError("入力形式が不正です。")
            writing = self.path == "/serial/step" or ai.is_writing(self.path, body.get("mode"))
            selected = self.headers.get("X-Writer", "" if gemma else "codex")
            remote = writing and selected == "gemma"
            starting = self.path in ("/trials/start", "/trials/resume")
            if (writing or starting) and (selected not in ("codex", "gemma") or (selected == "gemma" and gemma is None)):
                raise ValueError("執筆モデルが変わりました。ページを再読み込みしてください。")
            if writing:
                lock = write_lock
            with lock, sqlite3.connect(data / "story.sqlite") as db:
                db.row_factory = sqlite3.Row
                if self.headers.get("X-Project","original") != (project.identifier(db) or "original"):
                    raise ValueError("作品が切り替わりました。ページを再読み込みしてください。")
                project_id = project.identifier(db) or "original"
                route = self.path
                if (writing or starting) and jobs.busy():
                    raise ValueError("執筆処理が進行中です。完了を待ってください。")
                if trial_runner.busy() and (writing or route.startswith(("/projects/", "/backup/")) or route == "/consult/apply"):
                    raise ValueError("試作を一時停止し、生成中の1本が完了してから操作してください。")
                if route in ("/epub/contents","/epub/export"):
                    from backend import epub
                    result = epub.handle(root,db,route,body)
                elif route.startswith("/trials/"):
                    result = trial_runner.handle(db, data / "story.sqlite", route[8:], body, selected,
                                                 gemma if selected == "gemma" else codex.ask)
                elif route == "/writer/result":
                    result = jobs.poll(project_id, body.get("job"))
                elif route == "/serial/status":
                    result = serial.state(root,db)
                elif remote or route == "/serial/step":
                    engines = ai.Engines(assistant=codex.ask, writer=gemma if remote else codex.ask)
                    result = jobs.start(project_id, lambda: write_remote(route, body, project_id, engines))
                else:
                    if jobs.busy() and (route.startswith(("/projects/","/backup/")) or route == "/consult/apply"):
                        raise ValueError("執筆完了後に作品の切り替えや復元を行ってください。")
                    result = editor.action(root, db, route, body)
                    if route == "/cli/status" and gemma:
                        result.update(writerSession=gemma.session, writerStatus=gemma.status)
            if route == "/epub/export":
                return self.send(result, mime="application/epub+zip")
            code = 200
        except json.JSONDecodeError:
            code, result = 400, {"error": "JSON形式を読み取れません。依頼を具体的にして再試行してください。"}
        except ValueError as exc:
            code, result = 400, {"error": str(exc)}
        except subprocess.TimeoutExpired:
            code, result = 504, {"error": "処理がタイムアウトしました。"}
        except Exception as exc:
            code, result = 500, {"error": f"処理失敗（{type(exc).__name__}）。設定を再確認してください。"}
        self.send(json.dumps(result).encode(), code, "application/json")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--serve", action="store_true")
    parser.add_argument("--writer", choices=("codex","gemma"), default="codex")
    parser.add_argument("--colab-session", default="novel-gemma")
    parser.add_argument("--colab-auth", choices=("oauth2","adc"), default="oauth2")
    args = parser.parse_args()
    if args.writer == "gemma":
        from backend.ai.gemma import Gemma
        gemma = Gemma(args.colab_session, args.colab_auth)
        print(f"執筆は Colab ({gemma.session}) に送信します。相談は Codex です。")
    data.mkdir(exist_ok=True)
    with sqlite3.connect(data / "story.sqlite") as db:
        db.executescript(SCHEMA.read_text())
        seed = data / "seed.json"
        if seed.exists() and not project.identifier(db) and not db.execute("SELECT 1 FROM scenes").fetchone():
            db.execute("CREATE TEMP TABLE seed(payload TEXT)")
            db.execute("INSERT INTO seed VALUES (?)", (seed.read_text(),))
            db.executescript(IMPORT_SQL.read_text())
    output = root / "private/index.html"
    output.parent.mkdir(exist_ok=True)
    output.write_bytes(page(embed=True))
    print(output)
    if args.serve:
        ThreadingHTTPServer(("127.0.0.1", 8765), Handler).serve_forever()
