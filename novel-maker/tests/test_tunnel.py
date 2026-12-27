import http.client
import json
import sqlite3
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

import wiki
from backend.paths import SCHEMA


class TunnelTest(unittest.TestCase):
    def test_post(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(wiki, "root", Path(tmp)), patch.object(wiki, "data", Path(tmp)):
            with sqlite3.connect(Path(tmp) / "story.sqlite") as db:
                db.executescript(SCHEMA.read_text())
            with wiki.ThreadingHTTPServer(("127.0.0.1", 0), wiki.Handler) as server:
                threading.Thread(target=server.serve_forever, daemon=True).start()
                try:
                    origin = "https://novel.example.com"
                    def post(path, body, host="novel.example.com", source=origin, status=200, editor="1"):
                        conn = http.client.HTTPConnection(*server.server_address, timeout=5)
                        headers = {"Host":host,"Origin":source,"Content-Type":"application/json",
                                   "X-Editor":editor,"X-Forwarded-Host":"novel.example.com"}
                        conn.request("POST",path,json.dumps(body),headers)
                        response = conn.getresponse()
                        result = response.read()
                        conn.close()
                        self.assertEqual(response.status,status)
                        if status == 200:
                            return json.loads(result)

                    post("/outline/load",{"episode":1},status=403)
                    config = Path(tmp)/"private/tunnel-origin.txt"
                    config.parent.mkdir()
                    config.write_text(origin+"/\n")
                    post("/outline/save",dict(episode=1,goal="再会",events=[],revision=0))
                    for host in ("novel.example.com","localhost:8765","127.0.0.1:8765"):
                        self.assertEqual(post("/outline/load",{"episode":1},host)["goal"],"再会")
                    post("/truths/save",{"statement":"鍵は一本"})
                    for source in ("null",origin+".invalid","http://novel.example.com","https://other.example.com"):
                        post("/outline/load",{"episode":1},source=source,status=403)
                    post("/outline/load",{"episode":1},host="other.example.com",status=403)
                    post("/outline/load",{"episode":1},editor="",status=403)
                    config.unlink()
                    post("/outline/load",{"episode":1},status=403)
                    post("/outline/load",{"episode":1},"localhost:8765","http://localhost:8765")
                finally:
                    server.shutdown()
