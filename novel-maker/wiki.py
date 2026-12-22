"""Build a standalone local wiki or serve its live view inside the Dev Container."""
import argparse
import json
import sqlite3
from http.server import BaseHTTPRequestHandler, HTTPServer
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
    def do_GET(self):
        if self.path != "/":
            self.send_error(404)
            return
        body = page()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)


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
        HTTPServer(("127.0.0.1", 8765), Handler).serve_forever()
