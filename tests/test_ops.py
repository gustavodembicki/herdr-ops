"""ops.py, run for real on a made-up home and Herdr folder."""

import json
import os
import pathlib
import subprocess
import sys
import tempfile
import unittest

REPO = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO))
import dev  # noqa: E402
import ops  # noqa: E402

KEYS = {"global": {"ctrl-shift-t": "tab.new"}, "layout:ops": {"alt-1": "mine"}}


class OpsTest(unittest.TestCase):
    def setUp(self):
        dir_ = tempfile.TemporaryDirectory()
        self.addCleanup(dir_.cleanup)
        self.home = pathlib.Path(dir_.name) / "home"
        self.app = self.home / "herdr"
        (self.app / "mods/files").mkdir(parents=True)
        (self.app / "mods/files/main.js").write_text("shipped")
        (self.app / "keys.json").write_text(json.dumps(KEYS))
        (self.app / "settings.json").write_text('{"wsl": "Some-Distro"}')
        self.before = self.files()

    def files(self):
        return {str(p.relative_to(self.home)): p.read_bytes() for p in self.home.rglob("*") if p.is_file() and "herdr-ops/backups" not in p.as_posix()}

    def ops(self, *args, given=None):
        env = dict(os.environ, HOME=str(self.home), HERDR_APP_HOME=str(self.app), PYTHONDONTWRITEBYTECODE="1")
        return subprocess.run([sys.executable, str(REPO / "ops.py"), *args], env=env, capture_output=True, text=True, input=given or "")

    def install(self):
        done = self.ops("install", "--yes")
        self.assertEqual(done.returncode, 0, done.stderr + done.stdout)

    def test_a_dry_run_and_an_unconfirmed_install_write_nothing(self):
        self.assertEqual(self.ops("install", "--dry-run").returncode, 0)
        self.assertEqual(self.ops("install", given="n\n").returncode, 1)
        self.assertEqual(self.files(), self.before)

    def test_install_adds_the_setup_and_keeps_what_is_the_persons(self):
        self.install()
        self.assertTrue((self.app / "mods/operations/main.js").exists())
        self.assertTrue((self.app / "layouts/ops.json").exists())
        for layout in (self.app / "layouts").glob("*.json"):
            self.assertTrue((self.app / json.loads(layout.read_text(encoding="utf-8"))["preview"]).is_file(), layout.name)
        self.assertEqual((self.app / "mods/files/main.js").read_text(), "shipped")
        self.assertEqual((self.app / "settings.json").read_text(), '{"wsl": "Some-Distro"}')
        keys = json.loads((self.app / "keys.json").read_text())
        self.assertEqual(keys["global"], KEYS["global"])
        self.assertEqual(keys["layout:ops"]["alt-1"], "mine")
        self.assertIn("mod.open:ops-settings", keys["layout:ops"].values())

    def test_a_second_install_changes_nothing_and_keeps_edited_settings(self):
        self.install()
        (self.app / "config.json").write_text('{"features": {"focus": false}}')
        after = self.files()
        self.assertIn("up to date", self.ops("install", "--yes").stdout)
        self.assertEqual(self.files(), after)

    def test_restore_puts_everything_back(self):
        self.install()
        self.assertEqual(self.ops("restore").returncode, 0)
        left = self.files()
        self.assertEqual({k: v for k, v in left.items() if not k.endswith("config.json")}, self.before)

    def test_broken_keys_stop_the_install_before_anything_is_written(self):
        (self.app / "keys.json").write_text("{")
        before = self.files()
        self.assertEqual(self.ops("install", "--yes").returncode, 2)
        self.assertEqual(self.files(), before)

    @unittest.skipIf(os.name == "nt", "the wrapper is a sh script: on Windows it runs inside WSL")
    def test_the_focus_command_runs_from_any_folder_and_knows_the_app(self):
        self.install()
        (self.app / "shared.json").write_text(json.dumps({"focus.spaces": {"s1": {"monitored": True, "next": "Look at it", "prio": "high"}}}))
        for given in ({}, {"HERDR_APP_HOME": "C:\\Users\\x"}):
            env = {k: v for k, v in os.environ.items() if k not in ("HERDR_APP_HOME", "HC_TERMINAL_ID")}
            env.update(given, HOME=str(self.home))
            # An app that lists nothing, so only what shared.json says is printed.
            wrapper = self.home / ".local/share/herdr-ops/focus"
            text = "\n".join(line for line in wrapper.read_text().split("\n") if "HERDR_APP_BIN" not in line)
            wrapper.write_text(text)
            (self.home / ".local/bin/herdr-app").unlink(missing_ok=True)
            out = subprocess.run([str(wrapper), "status"], env=dict(env, PATH="/usr/bin:/bin"), capture_output=True, text=True, cwd="/")
            self.assertIn("[High] s1", out.stdout, out.stderr)
            self.assertIn("next action: Look at it", out.stdout)

    def test_private_values_are_found_in_any_case(self):
        config = {"githubOrg": "Acme-Corp"}
        self.assertEqual(ops.leaks([("a", "org:acme-corp"), ("b", "see /Users/someone/x"), ("c", "~/fine acme")], config), [("a", "the organization"), ("b", "a home folder")])

    def test_every_mod_has_the_same_shared_rules(self):
        for name in ("config.js", "tags.js"):
            source = (REPO / "shared" / name).read_bytes()
            users = {p.parent.name for p in (REPO / "mods").glob("*/*.js") if './%s"' % name in p.read_text(encoding="utf-8")}
            self.assertTrue(users)
            for mod in users:
                self.assertEqual((REPO / "mods" / mod / name).read_bytes(), source, "run ./ops.py share (%s)" % mod)

    def test_nothing_in_the_repository_names_a_home_folder(self):
        listed = subprocess.run(["git", "ls-files"], cwd=REPO, capture_output=True, text=True).stdout.split()
        texts = dev.texts(REPO, [n for n in listed if not n.startswith("tests/")])
        self.assertIn("ops.py", dict(texts))
        self.assertEqual(ops.leaks(texts, {}), [])


class SyncTest(OpsTest):
    """sync writes into its own repository, so it runs on a copy."""

    def setUp(self):
        super().setUp()
        import shutil
        self.repo = self.home.parent / "repo"
        shutil.copytree(REPO, self.repo, ignore=shutil.ignore_patterns(".git", "__pycache__"))
        self.install()

    def sync(self):
        env = dict(os.environ, HOME=str(self.home), HERDR_APP_HOME=str(self.app), PYTHONDONTWRITEBYTECODE="1")
        return subprocess.run([sys.executable, str(self.repo / "ops.py"), "sync"], env=env, capture_output=True, text=True)

    def test_sync_brings_an_edit_back_but_never_config_json(self):
        (self.app / "mods/focus/main.js").write_text("// edited\n")
        self.assertEqual(self.sync().returncode, 0)
        self.assertEqual((self.repo / "mods/focus/main.js").read_text(), "// edited\n")
        self.assertFalse((self.repo / "config.json").exists())

    def test_sync_refuses_the_organization_and_copies_nothing(self):
        (self.app / "config.json").write_text('{"githubOrg": "acme-corp"}')
        (self.app / "mods/focus/main.js").write_text("// org:Acme-Corp\n")
        (self.app / "mods/context/main.js").write_text("// fine\n")
        done = self.sync()
        self.assertEqual(done.returncode, 2)
        self.assertIn("focus", done.stderr)
        self.assertNotEqual((self.repo / "mods/context/main.js").read_text(encoding="utf-8"), "// fine\n")


for name in [n for n in dir(OpsTest) if n.startswith("test_")]:
    setattr(SyncTest, name, None)  # only its own tests


if __name__ == "__main__":
    unittest.main()
