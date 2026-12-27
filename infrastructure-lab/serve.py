"""Serve the local course and build a fresh search index on demand."""
import argparse
import json
import re
from html import escape
from io import BytesIO
from string import Template
from html.parser import HTMLParser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent


class Chapter(HTMLParser):
    def __init__(self, path, title):
        super().__init__()
        self.url = path.relative_to(ROOT).as_posix()
        self.rows = [{"url": self.url + "#top", "title": title, "text": ""}]
        self.active = False
        self.heading = None
        self.feed(path.read_text(encoding="utf-8"))
        self.close()

    def handle_starttag(self, tag, attrs):
        if tag == "section":
            self.active = True
        if self.active and tag in ("h2", "h3"):
            anchor = dict(attrs).get("id", "top")
            self.heading = {"url": self.url + "#" + anchor, "title": "", "text": ""}
            self.rows.append(self.heading)

    def handle_data(self, data):
        if self.heading is not None:
            self.heading["title"] += data
        elif self.active and data.strip():
            self.rows[-1]["text"] += data.strip() + " "

    def handle_endtag(self, tag):
        if tag in ("h2", "h3"):
            self.heading = None
        if tag == "section":
            self.active = False


def catalog():
    course = json.loads((ROOT / "course.json").read_text(encoding="utf-8"))
    pages = {}
    for i, group in enumerate(course["parts"], 1):
        for filename, chapter in group["chapters"].items():
            pages["/chapters/" + filename] = {
                "number": len(pages) + 1,
                **chapter,
                "part": f"第{i}部　{group['title']}",
            }
    return course, pages


def heading(page):
    return f"{page['number']:02}　{page['title']}"


def sidebar(pages, path):
    active = ' aria-current="page"'
    lines = [f'<a href="/"{active if path not in pages else ""}>教材トップ</a>']
    part = None
    for url, page in pages.items():
        if part != page["part"]:
            part = page["part"]
            lines.append(f'<strong>{escape(part)}</strong>')
        current = active if url == path else ""
        lines.append(
            f'<a href="{escape(url)}"{current}>'
            f'<span>{page["number"]:02}</span>{escape(page["title"])}</a>'
        )
    return "\n".join(lines)


def contents(pages):
    lines = [f'<div id="toc"><strong>全{len(pages)}章</strong>']
    part = None
    for url, page in pages.items():
        if part != page["part"]:
            if part:
                lines.append("</div>")
            part = page["part"]
            lines.append(f'<h2>{escape(part)}</h2><div class="grid">')
        n = page["number"]
        lines.append(
            f'<a id="ch{n}" href="{escape(url)}"><b>{n:02}</b>'
            f'<span><strong>{escape(page["title"])}</strong>'
            f'{escape(page["summary"])}</span></a>'
        )
    return "\n".join(lines + ["</div></div>"])


def navigation(pages, path):
    urls = list(pages)
    i = urls.index(path)
    links = ['<nav class="pager" aria-label="章の移動">']
    if i:
        links.append(f'<a href="{escape(urls[i-1])}">← 第{i}章</a>')
    links.append('<a href="/#toc">全章の目次</a>')
    if i + 1 < len(urls):
        links.append(f'<a href="{escape(urls[i+1])}">第{i+2}章 →</a>')
    return "\n".join(links + ["</nav>"])


def render(path, course, pages):
    layout = Template((ROOT / "templates/layout.html").read_text(encoding="utf-8"))
    if path in pages:
        title = heading(pages[path])
        breadcrumb = f'<div class="crumb"><a href="/">教材トップ</a> ／ {escape(pages[path]["part"])}</div>'
        description = ""
        content = (ROOT / path[1:]).read_text(encoding="utf-8")
        pager = navigation(pages, path)
    else:
        title, breadcrumb = course["title"], ""
        description = f'<p>{escape(course["description"])}</p>'
        content = (ROOT / "index.html").read_text(encoding="utf-8") + contents(pages)
        pager = ""
    return layout.substitute(
        title=escape(title), breadcrumb=breadcrumb, description=description,
        sidebar=sidebar(pages, path),
        count=len(pages), content=content, pager=pager,
    ).encode()


def search_index(pages):
    rows = []
    for url, page in pages.items():
        chapter = Chapter(ROOT / url[1:], heading(page))
        for row in chapter.rows:
            row["chapter"] = chapter.rows[0]["title"]
            row["text"] = " ".join(row["text"].split())
            rows.append(row)
    return json.dumps(rows, ensure_ascii=False).encode()


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def send_head(self):
        path = urlsplit(self.path).path
        if re.fullmatch(r"/assets/[\w-]+\.(?:css|js)", path):
            return super().send_head()
        course, pages = catalog()
        if path == "/search.json":
            data, mime = search_index(pages), "application/json"
        elif path in ("/", "/index.html") or path in pages:
            data, mime = render(path, course, pages), "text/html"
        else:
            return self.send_error(404)
        self.send_response(200)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        return BytesIO(data)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
        print(f"http://127.0.0.1:{server.server_port}/  (Ctrl+C で停止)", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
