"""Codex CLI adapter shared by the portal and rewrite command."""
from pathlib import Path
import subprocess
import tempfile

from backend import cli_status


def ask(prompt, *, image=None, model=cli_status.MODEL, timeout=180):
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "answer"
        cmd = ["codex", "exec", "--skip-git-repo-check", "--sandbox", "read-only",
               "-c", "mcp_servers.story.enabled=false", "--json", "-m", model,
               "-o", str(path), "-"]
        if image is not None:
            attachment = Path(tmp) / "portrait.jpg"
            attachment.write_bytes(image)
            cmd[2:2] = ["--image", str(attachment)]
        result = subprocess.run(cmd, cwd=tmp, input=prompt, text=True, timeout=timeout,
                                stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        if result.returncode or not path.is_file():
            raise ValueError("Codex を実行できません。codex login status を確認してください。")
        return path.read_text().strip()
