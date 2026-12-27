import io
import json
import re
import unittest
from urllib.parse import urljoin, urldefrag
from unittest.mock import patch

from serve import Handler, ROOT


def get(path):
    response = io.BytesIO()

    class Client:
        def makefile(self, *args):
            return io.BytesIO(f"GET {path} HTTP/1.0\r\n\r\n".encode())

        def sendall(self, data):
            response.write(data)

    with patch.object(Handler, "log_message"):
        Handler(Client(), ("127.0.0.1", 1234), None)
    return response.getvalue().split(b"\r\n\r\n", 1)


class ServerTest(unittest.TestCase):
    def test_assets(self):
        for path, mime in [("/", "text/html"), ("/assets/style.css", "text/css"),
                           ("/assets/search.js", "javascript"), ("/search.json", "application/json")]:
            headers, body = get(path)
            self.assertIn(b"200 OK", headers)
            self.assertIn(mime.encode(), headers)
            self.assertTrue(body)
        self.assertIn(b"404", get("/serve.py")[0])

    def test_index(self):
        rows = json.loads(get("/search.json")[1])
        self.assertEqual(len({r["chapter"] for r in rows}), 10)
        for row in rows:
            path, anchor = row["url"].split("#")
            self.assertIn(f'id="{anchor}"', get("/" + path)[1].decode())
        self.assertTrue(any("execve" in r["text"] for r in rows))

    def test_layout_and_links(self):
        urls = ["/"] + ["/chapters/" + p.name for p in sorted((ROOT / "chapters").glob("*.html"))]
        pages = {url: get(url)[1].decode() for url in urls}
        self.assertEqual(get("/index.html")[1].decode(), pages["/"])
        for url, html in pages.items():
            with self.subTest(url=url):
                self.assertEqual(html.count('id="search"'), 1)
                self.assertEqual(html.count('href="/assets/style.css"'), 1)
                self.assertNotIn("<style", html)
                self.assertEqual(html.count('class="pager"'), int(url != "/"))
                for src in re.findall(r'src="([^"]+)"', html):
                    self.assertIn(b"200 OK", get(src)[0])
                for href in re.findall(r'<a [^>]*href="([^"]+)"', html):
                    if href.startswith("https://"):
                        continue
                    target, anchor = urldefrag(urljoin(url, href))
                    if target == "/index.html":
                        target = "/"
                    self.assertIn(target, pages)
                    if anchor:
                        self.assertIn(f'id="{anchor}"', pages[target])

    def test_course_navigation(self):
        home = get("/")[1].decode()
        self.assertIn('href="#main"', home)
        self.assertEqual(home.count('aria-current="page"'), 1)
        course = json.loads((ROOT / "course.json").read_text(encoding="utf-8"))
        for part in course["parts"]:
            for name, chapter in part["chapters"].items():
                with self.subTest(chapter=name):
                    url = "/chapters/" + name
                    html = get(url)[1].decode()
                    self.assertIn(chapter["summary"], home)
                    self.assertEqual(html.count('aria-current="page"'), 1)
                    self.assertIn(f'href="{url}" aria-current="page"', html)
                    self.assertIn('aria-controls="chapters"', html)
                    self.assertIn('id="chapters"', html)
