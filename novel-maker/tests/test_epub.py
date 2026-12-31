import http.client
import json
import sqlite3
import tempfile
import threading
import unittest
from io import BytesIO
from pathlib import Path
from unittest.mock import patch
from xml.etree import ElementTree as ET
from zipfile import ZipFile, ZIP_STORED

import wiki
from backend import epub, manuscripts
from backend.paths import SCHEMA


class EpubTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.db = sqlite3.connect(self.root/"story.sqlite")
        self.addCleanup(self.db.close)
        self.db.executescript(SCHEMA.read_text())
        self.folder = self.root/"manuscript/rewrite"
        self.folder.mkdir(parents=True)
        for name,text in [
            ("episode-001-20260102-000000000000Z.md","# 後編\n\n終わり"),
            ("episode-003-20260101-000000000000Z.md","# 先 & <空>\n\n　朝。\n「<台詞>」"),
            ("episode-002.md","# 空の原稿\n"),
            ("notes.md","設定")]:
            (self.folder/name).write_text(text)
        (self.folder/"episode-006.md").symlink_to(self.folder/"notes.md")
        self.items=epub.handle(self.root,self.db,"/epub/contents",{})["items"]

    def test_book(self):
        self.assertEqual([c["title"] for c in self.items],["先 & <空>","後編"])
        self.assertFalse(any(c["estimated"] for c in self.items))
        body=epub.handle(self.root,self.db,"/epub/export",dict(title="本 & 文",author="A <B>",items=self.items))
        with ZipFile(BytesIO(body)) as book:
            self.assertEqual(book.namelist()[0],"mimetype")
            self.assertEqual(book.getinfo("mimetype").compress_type,ZIP_STORED)
            self.assertEqual(book.read("mimetype"),b"application/epub+zip")
            for name in book.namelist():
                if name.endswith((".xhtml",".opf",".xml")):
                    ET.fromstring(book.read(name))
            package=ET.fromstring(book.read("EPUB/book.opf"))
            self.assertEqual([ref.get("idref") for ref in package.findall(".//{*}itemref")],
                             ["title","nav","chapter-001","chapter-002"])
            nav=ET.fromstring(book.read("EPUB/nav.xhtml"))
            self.assertEqual([a.text for a in nav.findall(".//{*}a")],["先 & <空>","後編"])
            page=ET.fromstring(book.read("EPUB/chapter-001.xhtml"))
            self.assertEqual([p.text for p in page.findall(".//{*}p")],["　朝。","「<台詞>」"])

    def test_selection(self):
        for items in ([],self.items*2,[{"id":"../notes.md"}]):
            with self.assertRaises(ValueError):
                epub.handle(self.root,self.db,"/epub/export",dict(title="本",items=items))
        (self.folder/self.items[0]["id"]).write_text("変更")
        with self.assertRaises(ValueError):
            epub.handle(self.root,self.db,"/epub/export",dict(title="本",items=self.items))
        with self.db:
            self.db.execute("INSERT INTO scenes VALUES(1,'本文','要約')")
        self.assertEqual(epub.chapters(self.root,self.db)[0]["title"],"シーン 1")

    def test_http(self):
        with patch.object(wiki,"root",self.root),patch.object(wiki,"data",self.root), \
                wiki.ThreadingHTTPServer(("127.0.0.1",0),wiki.Handler) as server:
            threading.Thread(target=server.serve_forever,daemon=True).start()
            try:
                conn=http.client.HTTPConnection(*server.server_address,timeout=5)
                headers={"Origin":f"http://127.0.0.1:{server.server_port}","Content-Type":"application/json",
                         "X-Editor":"1","X-Project":"original"}
                conn.request("POST","/epub/export",json.dumps(dict(title="本",items=self.items[1:])),headers)
                response=conn.getresponse()
                self.assertEqual(response.status,200)
                self.assertEqual(response.getheader("Content-Type"),"application/epub+zip")
                with ZipFile(BytesIO(response.read())) as book:
                    self.assertNotIn("EPUB/chapter-002.xhtml",book.namelist())
                    self.assertIn("終わり",book.read("EPUB/chapter-001.xhtml").decode())
                conn.close()
            finally:
                server.shutdown()
