import runpy
import unittest
from unittest.mock import patch
from backend.paths import ROOT


class GemmaTest(unittest.TestCase):
    def setUp(self):
        self.script = ROOT / "colab/generate.py"

    def test_no_install_outside_colab(self):
        with patch("importlib.util.find_spec", return_value=None), patch("subprocess.run") as run:
            with self.assertRaises(SystemExit):
                runpy.run_path(str(self.script), run_name="__main__")
            run.assert_not_called()

    def test_remote_setup(self):
        script = runpy.run_path(str(self.script))
        main = script["main"]
        with patch("importlib.util.find_spec", return_value=True), patch("subprocess.run") as run, \
                patch.dict(main.__globals__, generate=lambda prompt: prompt), patch("builtins.print") as output:
            main("冬の駅")
            self.assertEqual(run.call_args_list[0].args[0][0], "nvidia-smi")
            self.assertIn("bitsandbytes>=0.48,<1", run.call_args.args[0])
            output.assert_called_with("冬の駅")

    def test_kernel_reuse(self):
        from backend.ai.gemma import Gemma
        from contextlib import redirect_stdout
        from io import StringIO
        from types import SimpleNamespace
        kernel = {}
        writer = Gemma()
        writer.script = """
def prepare(): pass
def load_model(): return []
def generate(text, loaded, max_tokens):
    loaded.append(text)
    return str(len(loaded)) + text
"""
        def run(cmd, input, **kwargs):
            self.assertIn("novel-gemma", cmd)
            self.assertNotIn("秘密",input)
            out = StringIO()
            with redirect_stdout(out):
                exec(input,kernel)
            return SimpleNamespace(returncode=0,stdout="progress...\\n"+out.getvalue(),stderr="")
        with patch("backend.ai.gemma.subprocess.run",side_effect=run):
            self.assertEqual(writer("秘密\n!oops"),"1秘密\n!oops")
            self.assertEqual(writer("次の場面"),"2次の場面")

    def test_failure(self):
        from backend.ai.gemma import Gemma
        writer = Gemma()
        with patch("backend.ai.gemma.subprocess.run") as run:
            run.return_value.stdout = "秘密の原稿"
            run.return_value.stderr = ""
            run.return_value.returncode = 1
            with self.assertRaisesRegex(ValueError,"Colabの認証"):
                writer("本文")
            self.assertFalse(writer.lock.locked())
