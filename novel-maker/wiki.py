"""Build a standalone local wiki or serve its live view inside the Dev Container."""
import argparse
import subprocess
from urllib.parse import urlsplit

import editor
import json
import sqlite3
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

root = Path(__file__).resolve().parent
data = root / "data"


def render(db):
    db.row_factory = sqlite3.Row
    title = db.execute("SELECT title FROM work LIMIT 1").fetchone()
    rows = db.execute("SELECT * FROM wiki ORDER BY scene, wiki.subject, predicate")
    payload = dict(title=title[0] if title else "物語事典", rows=[dict(r) for r in rows])
    template = (root / "wiki.html").read_text()
    return template.replace("__DATA__", json.dumps(payload, ensure_ascii=False).replace("<", r"\u003c"))


def page():
    with sqlite3.connect(f"file:{data}/story.sqlite?mode=ro", uri=True) as db:
        return render(db).encode()


class Handler(BaseHTTPRequestHandler):
    def send(self, body, code=200, mime="text/html"):
        self.send_response(code)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/":
            return self.send(page())
        if path == "/edit":
            notes = root / "source/style.md"
            raw = json.dumps(notes.read_text() if notes.exists() else "").replace("<", r"\u003c")
            return self.send((root / "edit.html").read_text().replace("__NOTES__", raw).encode())
        self.send_error(404)

    def do_POST(self):
        host = self.headers.get("Host", "")
        if (host.split(":")[0] not in ("localhost", "127.0.0.1")
                or self.headers.get("Origin") != "http://" + host
                or self.headers.get("X-Editor") != "1"
                or self.headers.get_content_type() != "application/json"):
            return self.send_error(403)
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 512000:
                raise ValueError("リクエストのサイズが不正です。")
            body = json.loads(self.rfile.read(size))
            with sqlite3.connect(data / "story.sqlite") as db:
                db.row_factory = sqlite3.Row
                result = editor.action(root, db, self.path, body)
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
    args = parser.parse_args()
    data.mkdir(exist_ok=True)
    with sqlite3.connect(data / "story.sqlite") as db:
        db.executescript((root / "schema.sql").read_text())
        seed = data / "seed.json"
        if seed.exists() and not db.execute("SELECT 1 FROM scenes").fetchone():
            db.execute("CREATE TEMP TABLE seed(payload TEXT)")
            db.execute("INSERT INTO seed VALUES (?)", (seed.read_text(),))
            db.executescript((root / "import.sql").read_text())
    output = root / "private/index.html"
    output.parent.mkdir(exist_ok=True)
    output.write_bytes(page())
    print(output)
    if args.serve:
        ThreadingHTTPServer(("127.0.0.1", 8765), Handler).serve_forever()
