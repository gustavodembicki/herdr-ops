"""agent/connectors.py and the off switches of focus.py."""

import json
import os
import pathlib
import subprocess
import sys
import tempfile
import unittest

AGENT = pathlib.Path(__file__).resolve().parent.parent / "agent"
sys.path.insert(0, str(AGENT))
import connectors as c  # noqa: E402


class ConnectorsTest(unittest.TestCase):
    def test_sending_text_to_an_ai_is_off_until_the_person_turns_it_on(self):
        self.assertFalse(c.feature({}, "briefings"))
        self.assertFalse(c.feature({}, "sessionSummaries"))
        self.assertTrue(c.feature({"features": {"briefings": True}}, "briefings"))
        self.assertFalse(c.feature({"features": {"briefings": True, "focus": False}}, "briefings"))
        self.assertFalse(c.feature({"features": {"briefings": "yes"}}, "briefings"))

    def test_the_defaults_are_the_ones_of_the_mods(self):
        source = (AGENT.parent / "shared/config.js").read_text(encoding="utf-8")
        for name, on in c.ON_BY_DEFAULT.items():
            self.assertIn('{ id: "%s", ' % name, source)
            line = next(x for x in source.split("\n") if '{ id: "%s", ' % name in x)
            self.assertIn("on: %s" % str(on).lower(), line)
            self.assertEqual(c.NEEDS.get(name), line.split('needs: "')[1].split('"')[0] if "needs:" in line else None)

    def test_each_tool_gets_its_own_silent_command(self):
        with tempfile.TemporaryDirectory() as state:
            run = lambda agent, model="m1": c.headless(agent, model, "PROMPT", "/p.txt", lambda n: n, state)
            argv, given, _ = run("claude")
            self.assertEqual((argv[:4], given), (["claude", "-p", "--model", "m1"], "PROMPT"))
            self.assertEqual(argv[argv.index("--tools") + 1], "")
            argv, given, _ = run("codex")
            self.assertEqual((argv[:4], argv[-1], given), (["codex", "exec", "--model", "m1"], "-", "PROMPT"))
            self.assertIn("read-only", argv)
            with self.assertRaisesRegex(RuntimeError, "summarizer-config.json"):
                run("devin")
            pathlib.Path(state, "summarizer-config.json").write_text("{}")
            argv, given, env = run("devin")
            self.assertEqual((argv[-2:], given), (["--prompt-file", "/p.txt"], None))
            self.assertIn("XDG_CONFIG_HOME", env)
            self.assertNotIn("--model", run("claude", "")[0])
            for agent in c.APPS:
                self.assertNotIn("PROMPT", run(agent)[0])

    def test_an_unknown_tool_or_model_reads_as_the_default(self):
        self.assertEqual(c.writer({"ai": {"summaries": {"agent": "rm", "model": "a b; c"}}}), ("claude", ""))
        self.assertEqual(c.writer({"ai": {"summaries": {"agent": "codex", "model": "x-1"}}}), ("codex", "x-1"))

    @unittest.skipIf(os.name == "nt", "runs inside WSL on Windows")
    def test_focus_runs_no_ai_while_the_switches_are_off(self):
        with tempfile.TemporaryDirectory() as home:
            tools, called = pathlib.Path(home, "bin"), pathlib.Path(home, "called")
            tools.mkdir()
            for name in ("claude", "codex", "devin", "hc"):
                (tools / name).write_text("#!/bin/sh\necho %s >> %s\n" % (name, called))
                (tools / name).chmod(0o755)
            env = {"HOME": home, "PATH": "%s:/usr/bin:/bin" % tools, "HERDR_APP_HOME": home, "PYTHONDONTWRITEBYTECODE": "1"}
            run = lambda *args: subprocess.run([sys.executable, str(AGENT / "focus.py"), *args], env=env, capture_output=True, text=True)
            for args in (["summarize", "s1"], ["history", "run", "s1", "x"]):
                done = run(*args)
                self.assertEqual(done.returncode, 4)
                self.assertIn("nothing was sent", done.stdout)
            self.assertEqual(run("history", "tick").returncode, 0)
            self.assertFalse(called.exists())


if __name__ == "__main__":
    unittest.main()
