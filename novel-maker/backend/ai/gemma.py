"""Run text inference on an existing named Colab kernel. Never allocate a VM here."""
import base64
import hashlib
import re
import secrets
import subprocess
import threading

from backend.paths import ROOT


class Gemma:
    def __init__(self, session="novel-gemma", auth="oauth2"):
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,63}",session) or auth not in ("oauth2","adc"):
            raise ValueError("Colabのセッション名と認証方式を確認してください。")
        self.session = session
        self.auth = auth
        self.lock = threading.Lock()
        self.status = "未接続"
        self.script = (ROOT/"colab/generate.py").read_text()
        self.version = hashlib.sha256(self.script.encode()).hexdigest()

    def _execute(self, code, marker):
        cmd = ["colab", "--auth="+self.auth, "exec", "-s", self.session, "--timeout", "1200"]
        try:
            result = subprocess.run(cmd, input=code, text=True, capture_output=True, timeout=1260)
        except FileNotFoundError as exc:
            raise ValueError("Colab CLI がありません。Dev Container を再構築してください。") from exc
        except subprocess.TimeoutExpired as exc:
            raise ValueError("Colabの応答がタイムアウトしました。セッションを確認してください。") from exc
        match = re.search(marker + r":([A-Za-z0-9+/=\s]+?):END", result.stdout)
        if result.returncode or not match:
            for key, message in (("NOVEL_CONTEXT_LIMIT","資料が長すぎます。参照資料を減らしてください。"),
                                 ("NOVEL_OUTPUT_LIMIT","生成上限に達しました。場面を短くしてください。"),
                                 ("out of memory","GPUメモリが不足しました。セッションを確認してください。")):
                if key in result.stdout or key in result.stderr:
                    raise ValueError(message)
            raise ValueError("Gemmaを実行できません。Colabの認証、指定セッションとGPUを確認してください。")
        try:
            return base64.b64decode("".join(match[1].split()),validate=True).decode().strip()
        except ValueError as exc:
            raise ValueError("Colabの応答を復元できませんでした。") from exc

    def __call__(self, prompt):
        if not self.lock.acquire(blocking=False):
            raise ValueError("Gemma は別の原稿を生成中です。")
        self.status = "接続・生成中"
        try:
            marker = "NOVEL" + secrets.token_hex(12)
            # Never interpolate raw manuscript text in Python or IPython commands.
            encoded = base64.b64encode(prompt.encode()).decode()
            script = base64.b64encode(self.script.encode()).decode()
            code = f"""
import base64 as _novel64
if globals().get('_novel_version') != '{self.version}' or '_novel_model' not in globals():
    globals().pop('_novel_model', None)
    _novel_module = dict(__name__='novel_inference')
    exec(compile(_novel64.b64decode('{script}'), 'novel_inference.py', 'exec'), _novel_module)
    _novel_module['prepare']()
    _novel_model = _novel_module['load_model']()
    _novel_version = '{self.version}'
def _novel_write():
    text = _novel_module['generate'](_novel64.b64decode('{encoded}').decode(), loaded=_novel_model, max_tokens=4096)
    print('{marker}:' + _novel64.b64encode(text.encode()).decode() + ':END')
_novel_write()
del _novel_write
"""
            text = self._execute(code, marker)
            if not text:
                raise ValueError("Gemmaの生成結果が空です。")
            self.status = "前回の生成成功"
            return text
        except Exception:
            self.status = "前回の生成失敗"
            raise
        finally:
            self.lock.release()
