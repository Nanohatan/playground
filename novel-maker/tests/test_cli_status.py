import unittest
from unittest.mock import patch, Mock
from backend import cli_status


class CliStatusTest(unittest.TestCase):
    def test_local_check(self):
        with patch("backend.cli_status.subprocess.run", side_effect=[
                Mock(stdout="codex-cli 1.2.3"),Mock(returncode=0,stdout="secret")]), patch(
                "backend.mcp_client.fetch_context",return_value={"facts":["private"]}):
            self.assertEqual(cli_status.check(None),dict(version="1.2.3",auth="ログイン済み",
                            mcp="接続成功",model=cli_status.MODEL))

    def test_offline(self):
        with patch("backend.cli_status.subprocess.run",side_effect=FileNotFoundError), patch(
                "backend.mcp_client.fetch_context",side_effect=RuntimeError):
            info=cli_status.check(None)
            self.assertEqual(info["version"],"未検出")
            self.assertEqual(info["mcp"],"接続失敗")
        self.assertIn("応答なし",cli_status.probe(Mock(side_effect=ValueError))["result"])
        self.assertEqual(cli_status.probe(Mock(return_value="OK"))["result"],"応答確認済み")
