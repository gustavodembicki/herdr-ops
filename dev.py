#!/usr/bin/env python3
"""For people who change this repository. Nothing here touches your real Herdr.

  ./dev.py check   everything a pull request needs: the tests, the shared config copies,
                   private data, the guide, and each mod loaded by Herdr if you have it
  ./dev.py demo    a second Herdr with made-up work and stand-ins for GitHub and the AI
                   tools; what you save shows up in it. Ctrl+C ends it, --stop cleans up
                   after one that was cut off
  ./dev.py shots [NAME...]   retake the guide's images (all, or docs/images/NAME.png) from
                   that demo; only on Windows with WSL for now

Needs Python 3.9+ and Node 24. What it cannot run it calls "skipped", never "passed".
"""

import argparse
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile

import ops

REPO = pathlib.Path(__file__).resolve().parent


class Skipped(Exception):
    pass


def run(command, **options):
    """(worked, what it printed)"""
    done = subprocess.run([str(c) for c in command], cwd=str(options.pop("cwd", REPO)), stdout=subprocess.PIPE, stderr=subprocess.STDOUT, **options)
    return done.returncode == 0, done.stdout.decode("utf-8", "replace")


def failures(out, heading):
    """The part of a test run that says what failed, or its end when it stopped before that."""
    at = out.find(heading)
    return out[at:].strip() if at >= 0 else "\n".join(out.strip().split("\n")[-50:])


def node():
    found = shutil.which("node")
    version = run([found, "--version"])[1].strip() if found else ""
    if not re.match(r"v(2[4-9]|[3-9]\d)\.", version):
        raise RuntimeError("Node 24 or newer is needed; found %s." % (version or "none"))
    return found


# ---- the guide: every feature and setting is written down everywhere it should be ----

def rows(text):
    """{first cell's `name`: the cells} of every table row that starts with a `name`."""
    found = {}
    for line in text.split("\n"):
        cells = [c.strip() for c in line.strip().strip("|").split("|")] if line.startswith("|") else []
        name = re.match(r"\[?`([\w.]+)`", cells[0]) if cells else None
        if name:
            found.setdefault(name[1], cells)
    return found


def settings(config):
    """The names the guide uses: tracker's are under their own heading, ai's have the whole path."""
    for key, value in config.items():
        if key != "ai":
            yield key
        else:
            for role, options in value.items():
                yield "ai." + role
                # The guide explains agent and model together, in the row of their role.
                yield from ("ai.%s.%s" % (role, o) for o in options if o not in ("agent", "model"))
        if key == "tracker":
            yield from ("tracker." + k for k in value)


def guide_problems(features, config, texts, there):
    """texts: {path: text} of the README, the guide and AGENTS.md; there(path): whether a file exists."""
    found = []
    readme, guide = rows(texts["README.md"]), texts["docs/features.md"]
    guide_rows, chart = rows(guide), rows(texts["AGENTS.md"])
    ids = [f["id"] for f in features]
    for f in features:
        name, on = f["id"], f["on"]
        if name not in config["features"]:
            found.append("config.example.json: %s is missing from features." % name)
        elif config["features"][name] is not on:
            found.append("config.example.json: %s should be %s, its default." % (name, str(on).lower()))
        if name not in readme:
            found.append("README.md: the Features table has no row for %s." % name)
        elif ("off" in readme[name][1]) is on:
            found.append("README.md: %s is %s by default." % (name, "on" if on else "off"))
        line = re.search(r"^`%s` .*by default.*$" % name, guide, re.M)
        if not line:
            found.append("docs/features.md: no section for %s (a line like \"`%s` \u00b7 on by default\")." % (name, name))
        elif ("**off** by default" in line[0]) is on:
            found.append("docs/features.md: %s is %s by default." % (name, "on" if on else "off"))
        if name not in chart:
            found.append("AGENTS.md: the feature map has no row for %s." % name)
            continue
        cells = chart[name][1:]
        if len(cells) != 3 or not all(re.search(r"`[^`]+`", c) for c in cells):
            found.append("AGENTS.md: the row of %s needs its files, its tests and its image." % name)
            continue
        for path in re.findall(r"`([^`]+)`", cells[0] + cells[1]) + ["docs/images/" + p for p in re.findall(r"`([^`]+)`", cells[2])]:
            if not there(path):
                found.append("AGENTS.md: the row of %s names %s, which does not exist." % (name, path))
    # Only the map's rows have a `path` in the second cell.
    found += ["AGENTS.md: the feature map has %s, which is not a feature." % name for name, cells in chart.items()
              if name not in ids and len(cells) == 4 and "`" in cells[1]]
    found += ["config.example.json: %s is not a feature." % name for name in config["features"] if name not in ids]
    head, _, tracker = guide.partition("### tracker")
    head_rows, tracker_rows = rows(head), rows(tracker)
    for name in settings(config):
        short = name.split(".", 1)[1] if name.startswith("tracker.") else None
        if name == "tracker":
            missing = "### tracker" not in guide
        else:
            missing = short not in tracker_rows if short else name not in head_rows and name not in guide_rows
        if missing:
            found.append("docs/features.md: the settings tables have no row for %s." % name)
    for image in re.findall(r'src="(images/[^"]+)"', guide):
        if not there("docs/" + image):
            found.append("docs/features.md: docs/%s does not exist." % image)
    return found


# ---- the steps of "check": each gives its problems, or raises Skipped ----

def texts(root, names):
    """[(name, text)] of the files that are text, whatever their encoding."""
    found = []
    for name in names:
        path = root / name
        data = path.read_bytes() if path.is_file() else b"\0"
        if b"\0" not in data:
            found.append((name, data.decode("utf-8", "replace")))
    return found


def listed():
    """What git has, and what it would add."""
    return subprocess.run(["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"], cwd=str(REPO), capture_output=True, check=True).stdout.decode("utf-8").strip("\0").split("\0")


def check_shared():
    old = [(p.relative_to(REPO).as_posix(), source.name) for source in sorted((REPO / "shared").glob("*.js"))
           for p in sorted((REPO / "mods").glob("*/" + source.name)) if p.read_bytes() != source.read_bytes()]
    return ["%s differs from shared/%s. Edit shared/%s, then run ./ops.py share." % (p, name, name) for p, name in old]


def check_private():
    try:
        config = json.loads((ops.Place().app / "config.json").read_text(encoding="utf-8"))
    except (OSError, ValueError, TypeError):
        config = {}
    # The tests need made-up home folders.
    names = [n for n in listed() if not n.startswith("tests/")]
    return ["%s holds %s. Private values go in config.json." % leak for leak in ops.leaks(texts(REPO, names), config if isinstance(config, dict) else {})]


def check_guide():
    worked, out = run([node(), "--input-type=module", "-e", "import { FEATURES } from %s; console.log(JSON.stringify(FEATURES))" % json.dumps((REPO / "shared/config.js").as_uri())])
    if not worked:
        return [out]
    config = json.loads((REPO / "config.example.json").read_text(encoding="utf-8"))
    return guide_problems(json.loads(out), config, dict(texts(REPO, ["README.md", "docs/features.md", "AGENTS.md"])), lambda path: (REPO / path).exists())


def check_mod_tests():
    worked, out = run([node(), "--test", "--test-reporter=spec", *sorted((REPO / "tests").glob("*.test.mjs"))])
    return [] if worked else [failures(out, "failing tests:")]


def check_python_tests():
    worked, out = run([sys.executable, "-m", "unittest", "discover", "-s", "tests"])
    return [] if worked else [failures(out, "=" * 70)]


def check_in_herdr():
    place = ops.Place()
    if not place.app_bin:
        raise Skipped("Herdr was not found on this computer")
    # Herdr on Windows cannot load a mod from inside WSL.
    wsl = place.platform == "wsl" and str(place.app_bin).endswith(".exe")
    base = ops.windows_profile() / "AppData/Local/Temp" if wsl else None
    found = []
    with tempfile.TemporaryDirectory(prefix="herdr-ops-check-", dir=base) as folder:
        shown = lambda path: run(["wslpath", "-w", path])[1].strip() if wsl else str(path)
        env = {**os.environ, "HERDR_APP_HOME": shown(folder), "HERDR_APP_NO_UPDATE": "1", "HERDR_TELEMETRY": "0", "HC_SESSION": "herdr-ops-check"}
        if wsl:
            env["WSLENV"] = "HERDR_APP_HOME:HERDR_APP_NO_UPDATE:HERDR_TELEMETRY:HC_SESSION"
        for mod in sorted(p for p in (REPO / "mods").iterdir() if p.is_dir()):
            copy = pathlib.Path(folder) / "mods" / mod.name
            shutil.copytree(mod, copy)
            worked, out = run([place.app_bin, "check", shown(copy)], env=env, cwd=folder)
            if not worked:
                found.append("%s: %s" % (mod.name, out.strip()))
    return found


STEPS = [("Shared config copies", check_shared), ("No private data", check_private), ("Guide and feature map", check_guide),
         ("Mod tests", check_mod_tests), ("Python tests", check_python_tests), ("Mods in Herdr", check_in_herdr)]


def run_steps(steps):
    count = {"passed": 0, "FAILED": 0, "skipped": 0}
    for name, step in steps:
        why = ""
        try:
            problems = step()
            result = "FAILED" if problems else "passed"
        except Skipped as skip:
            result, problems, why = "skipped", [], ": %s" % skip
        except Exception as error:
            result, problems = "FAILED", ["%s: %s" % (type(error).__name__, error)]
        count[result] += 1
        print("%-8s %s%s" % (result, name, why), flush=True)
        for problem in problems:
            print("         " + problem.strip().replace("\n", "\n         "), flush=True)
    print("\n" + ", ".join("%d %s" % (n, r) for r, n in count.items() if n))
    return 1 if count["FAILED"] else 0


def main(argv=None):
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(errors="replace")  # A Windows console cannot print every character.
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("check")
    commands.add_parser("demo").add_argument("--stop", action="store_true")
    commands.add_parser("shots").add_argument("names", nargs="*", metavar="NAME")
    args = parser.parse_args(argv)
    if args.command == "check":
        return run_steps(STEPS)
    from devtools import demo
    try:
        if args.command == "shots":
            from devtools import shots
            return shots.run(args.names)
        if args.stop:
            print("The demo is closed and deleted." if demo.Demo().stop() else "No demo was open.")
            return 0
        return demo.run()
    except (ops.Problem, demo.Unsafe) as problem:
        print(problem, file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
