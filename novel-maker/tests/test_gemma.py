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
