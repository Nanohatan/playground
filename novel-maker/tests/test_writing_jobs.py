import json
import http.client
import sqlite3
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

import wiki
from backend.paths import SCHEMA
from backend.writing_jobs import WritingJobs


class JobsTest(unittest.TestCase):
    def test_portal(self):
        jobs = WritingJobs()
        entered, resume = threading.Event(), threading.Event()

        def gemma(prompt):
            self.assertIn("港で待つ",prompt)
            entered.set()
            resume.wait(4)
            return "港の朝。"

        with tempfile.TemporaryDirectory() as tmp, patch.object(wiki,"root",Path(tmp)), \
                patch.object(wiki,"data",Path(tmp)), patch.object(wiki,"jobs",jobs), \
                patch.object(wiki,"gemma",gemma), patch("backend.mcp_client.fetch_context",return_value={"facts":[]}), \
                wiki.ThreadingHTTPServer(("127.0.0.1",0),wiki.Handler) as server:
            with sqlite3.connect(Path(tmp)/"story.sqlite") as db:
                db.executescript(SCHEMA.read_text())
            threading.Thread(target=server.serve_forever,daemon=True).start()

            def post(route, payload, writer="gemma", status=200):
                conn = http.client.HTTPConnection(*server.server_address,timeout=5)
                headers={"Content-Type":"application/json","X-Editor":"1","X-Writer":writer,
                         "Origin":f"http://127.0.0.1:{server.server_port}"}
                conn.request("POST",route,json.dumps(payload),headers)
                res=conn.getresponse()
                body=json.loads(res.read())
                conn.close()
                self.assertEqual(res.status,status,body)
                return body
            try:
                query=dict(events=[],mode="opening",episode=1,opening="港で待つ")
                post("/outline/preview",query,writer="unknown",status=400)
                with patch("backend.editor.ask",return_value="CLIの本文"):
                    self.assertEqual(post("/outline/preview",query,writer="codex"),{"text":"CLIの本文"})
                self.assertFalse(entered.is_set())
                key=post("/outline/preview",query)["writingJob"]
                if not entered.wait(1): jobs.job.result(timeout=1)
                post("/outline/preview",query,status=400)
                post("/outline/preview",query,writer="codex",status=400)
                post("/projects/switch",{},status=400)
                post("/outline/load",{"episode":1})
                self.assertEqual(post("/writer/result",{"job":key})["writingJob"],key)
                with self.assertRaises(ValueError):
                    jobs.poll("other",key)
                resume.set()
                jobs.job.result(timeout=2)
                self.assertEqual(post("/writer/result",{"job":key}),{"text":"港の朝。"})
                post("/writer/result",{"job":key},status=400)
            finally:
                resume.set()
                server.shutdown()
                jobs.pool.shutdown()
