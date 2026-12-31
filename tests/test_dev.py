"""dev.py: what "check" reports, without running it on itself."""

import contextlib
import io
import pathlib
import sys
import tempfile
import unittest

REPO = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO))
import dev

FEATURES = [{"id": "prPanel", "on": True}, {"id": "tracker", "on": False}]
CONFIG = {"features": {"prPanel": True, "tracker": False}, "githubOrg": "", "tracker": {"name": "Monday"}}
README = "| [`prPanel`](docs/features.md#pull-request-panel) | on | Yours |\n| [`tracker`](docs/features.md#task-tracker) | **off** | Cards |\n"
GUIDE = ("## Pull request panel\n\n`prPanel` \u00b7 on by default\n\n<img src=\"images/a.png\">\n\n## Task tracker\n\n`tracker` \u00b7 **off** by default\n\n"
         "| `features` | x |\n| `githubOrg` | x |\n### tracker\n| `name` | x |\n")
MAP = "| `prPanel` | `mods/p/main.js` | `tests/p.test.mjs` | `a.png` |\n| `tracker` | `mods/p/main.js` | `tests/p.test.mjs` | `a.png` |\n"


def problems(features=FEATURES, config=CONFIG, readme=README, guide=GUIDE, agents=MAP, there=lambda path: True):
    return dev.guide_problems(features, config, {"README.md": readme, "docs/features.md": guide, "AGENTS.md": agents}, there)


class GuideTest(unittest.TestCase):
    def test_a_complete_guide_has_no_problems(self):
        self.assertEqual(problems(), [])

    def test_a_feature_missing_anywhere_is_named_with_its_file(self):
        new = FEATURES + [{"id": "brandNew", "on": False}]
        found = "\n".join(problems(features=new))
        for name in ("config.example.json", "README.md", "docs/features.md", "AGENTS.md"):
            self.assertRegex(found, r"%s.*brandNew" % name.replace(".", r"\."))

    def test_a_wrong_default_is_found_in_each_file(self):
        on = [FEATURES[0], {"id": "tracker", "on": True}]
        found = problems(features=on)
        self.assertEqual(len(found), 3, found)

    def test_a_setting_without_a_line_in_the_guide_is_found(self):
        found = problems(config={**CONFIG, "newSetting": 1, "ai": {"pullRequests": {"singleCommit": False}}})
        self.assertTrue(any("newSetting" in p for p in found), found)
        self.assertTrue(any("ai.pullRequests.singleCommit" in p for p in found), found)

    def test_a_file_or_image_that_is_gone_is_found(self):
        self.assertTrue(any("tests/p.test.mjs" in p for p in problems(there=lambda path: "p.test" not in path)))
        self.assertTrue(any("docs/images/a.png" in p for p in problems(there=lambda path: not path.endswith("a.png"))))

    def test_a_map_row_for_a_feature_that_does_not_exist_is_found(self):
        self.assertTrue(any("oldOne" in p for p in problems(agents=MAP + "| `oldOne` | `mods/p/main.js` | `tests/p.test.mjs` | `a.png` |\n")))


class ReportTest(unittest.TestCase):
    def report(self, steps):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = dev.run_steps(steps)
        return code, out.getvalue()

    def test_a_skipped_step_is_never_called_passed(self):
        def skip():
            raise dev.Skipped("Herdr was not found")
        code, text = self.report([("Fine", lambda: []), ("Mods in Herdr", skip)])
        self.assertEqual(code, 0)
        self.assertRegex(text, r"skipped +Mods in Herdr: Herdr was not found")
        self.assertIn("1 passed, 1 skipped", text)

    def test_a_problem_fails_and_the_other_steps_still_run(self):
        ran = []
        code, text = self.report([("Broken", lambda: ["say what to do"]), ("Later", lambda: ran.append(1) or [])])
        self.assertEqual((code, ran), (1, [1]))
        self.assertRegex(text, r"FAILED +Broken\n +say what to do")

    def test_a_step_that_crashes_is_a_failure(self):
        code, text = self.report([("Tests", lambda: [][0])])
        self.assertEqual(code, 1)
        self.assertIn("IndexError", text)


class FailuresTest(unittest.TestCase):
    def test_only_what_failed_is_shown(self):
        self.assertEqual(dev.failures("ok 1\nok 2\nfailing tests:\nthe reason\n", "failing tests:"), "failing tests:\nthe reason")

    def test_without_the_heading_the_end_is_shown(self):
        out = dev.failures("\n".join("line %d" % i for i in range(200)), "failing tests:")
        self.assertTrue(out.endswith("line 199"))
        self.assertLess(len(out.split("\n")), 60)


class TextsTest(unittest.TestCase):
    def test_binary_files_are_left_out_and_text_with_odd_bytes_is_not(self):
        with tempfile.TemporaryDirectory() as folder:
            root = pathlib.Path(folder)
            (root / "a.gif").write_bytes(b"GIF89a\xc0\x00\x01")
            (root / "b.md").write_bytes(b"caf\xe9 " + b"/home" + b"/ana/x")
            texts = dict(dev.texts(root, ["a.gif", "b.md", "gone.md"]))
        self.assertEqual(list(texts), ["b.md"])
        self.assertIn("/ana/x", texts["b.md"])


if __name__ == "__main__":
    unittest.main()
