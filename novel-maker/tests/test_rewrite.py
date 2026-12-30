import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from backend.mcp_client import parse_context
from rewrite import rewrite


class RewriteTest(unittest.TestCase):
    def test_draft(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "source").mkdir()
            for name in ("settings.txt", "rewrite.md", "book.txt"):
                (root / "source" / name).write_text(name)
            old = root / "manuscript/rewrite/episode-001.md"
            old.parent.mkdir(parents=True)
            old.write_text("旧版")

            def fake_run(cmd, **kwargs):
                self.assertIn("read-only", cmd)
                self.assertNotIn("book.txt", kwargs["input"])
                self.assertNotEqual(kwargs["cwd"], root)
                self.assertIn("mcp_servers.story.enabled=false", cmd)
                self.assertIn("港の設定", kwargs["input"])
                self.assertNotIn("context を呼び", kwargs["input"])
                self.assertIn("--json", cmd)
                Path(cmd[cmd.index("-o") + 1]).write_text("# 試作\n本文")

                return Mock(returncode=0)

            with patch("rewrite.load_context", return_value={"facts": ["港の設定"]}), patch(
                "backend.ai.codex.subprocess.run", fake_run
            ):
                draft = rewrite(root, "gpt-6-luna", 1)
            self.assertEqual(draft.read_text(), "# 試作\n本文\n")
            self.assertEqual(old.read_text(), "旧版")

            with patch("backend.mcp_client.fetch_context", side_effect=RuntimeError), patch(
                "backend.ai.codex.subprocess.run"
            ) as run:
                with self.assertRaisesRegex(SystemExit, "Codex は未実行"):
                    rewrite(root, "gpt-6-luna", 1)
                run.assert_not_called()

class ContextTest(unittest.TestCase):
    def test_structured(self):
        data = {"revision": 1, "facts": []}
        result = Mock(isError=False, structuredContent=data, content=[])
        self.assertEqual(parse_context(result), data)

    def test_text_only(self):
        block = Mock(type="text", text='{"revision":1,"facts":[{"value":"受信室"}]}')
        result = Mock(isError=False, structuredContent=None, content=[block])
        data = parse_context(result)
        self.assertEqual(data["revision"], 1)
        self.assertEqual(data["facts"][0]["value"], "受信室")

    def test_invalid_response(self):
        for error, text in [(True, '{"facts":[]}'), (False, "invalid"), (False, "{}")]:
            with self.subTest(error=error, text=text):
                block = Mock(type="text", text=text)
                result = Mock(isError=error, structuredContent=None, content=[block])
                with self.assertRaises(RuntimeError):
                    parse_context(result)
