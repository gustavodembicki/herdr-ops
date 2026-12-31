"""The demo must never reach the real Herdr, GitHub or an AI tool."""

import pathlib
import re
import subprocess
import sys
import tempfile
import unittest

REPO = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO))
from devtools import demo


class StandInTest(unittest.TestCase):
    def test_the_real_mods_run_only_stand_ins(self):
        left = []
        for path in sorted((REPO / "mods").glob("*/*.js")):
            text = demo.for_demo(path.relative_to(REPO).as_posix(), path.read_text(encoding="utf-8"), "/demo/home")
            left += [(path.name, m) for m in re.findall(r'exec\("(?:gh|git|herdr-app|claude|codex|devin)"|return \["(?:claude|codex|devin)"|\bhome\(\)', text)]
        self.assertEqual(left, [])

    def test_a_new_way_to_call_a_real_tool_stops_the_demo(self):
        for code in ('exec( "gh", ["api"])', "exec('gh', [])", 'const tool = "gh";', 'return [ "claude", prompt]', "exec(`herdr-app`, [])", 'run("devin")'):
            with self.assertRaises(demo.Unsafe, msg=code):
                demo.for_demo("mods/x/main.js", code, "/demo/home")

    def test_names_that_are_only_words_are_left_alone(self):
        code = 'const AGENTS = ["claude", "codex", "devin"]; // gh and herdr-app\nimport { home, exec } from "herdr";'
        self.assertEqual(demo.for_demo("mods/x/config.js", code, "/demo/home"), code)


class FolderTest(unittest.TestCase):
    def test_it_refuses_the_real_folder_in_any_spelling(self):
        with tempfile.TemporaryDirectory() as folder:
            real = pathlib.Path(folder) / "herdr-app"
            real.mkdir()
            for app in (real, real / ".." / "herdr-app", real / "inside", real.parent):
                with self.assertRaises(demo.Unsafe, msg=str(app)):
                    demo.refuse_real(app, real)
            demo.refuse_real(pathlib.Path(folder) / "herdr-ops-demo", real)

    def test_it_only_deletes_a_folder_it_made(self):
        with tempfile.TemporaryDirectory() as folder:
            mine, other = pathlib.Path(folder) / "mine", pathlib.Path(folder) / "other"
            demo.make(mine)
            other.mkdir()
            demo.remove(mine)
            self.assertFalse(mine.exists())
            with self.assertRaises(demo.Unsafe):
                demo.remove(other)
            self.assertTrue(other.exists())
            demo.remove(mine)  # Already gone is fine.


class GitHubStandInTest(unittest.TestCase):
    @unittest.skipIf(sys.platform == "win32", "the demo runs inside WSL on Windows")
    def test_a_merge_changes_only_its_file(self):
        with tempfile.TemporaryDirectory() as folder:
            home = pathlib.Path(folder)
            demo.write_home(home)
            gh = home / "bin/gh"
            url = demo.PULL_REQUESTS[0]["url"]
            before = subprocess.run([str(gh), "api", "graphql", "-f", "query={ search(x) }"], capture_output=True, text=True).stdout
            self.assertIn(url, before)
            self.assertEqual(subprocess.run([str(gh), "pr", "merge", url]).returncode, 0)
            after = subprocess.run([str(gh), "api", "graphql", "-f", "query={ search(x) }"], capture_output=True, text=True).stdout
            self.assertNotIn(url, after)
            mail = subprocess.run([str(home / "bin/git"), "config", "--global", "user.email"], capture_output=True, text=True).stdout
            self.assertEqual(mail.strip(), "sam@example.com")
            self.assertNotEqual(subprocess.run([str(gh), "auth", "token"], capture_output=True).returncode, 0)


if __name__ == "__main__":
    unittest.main()
