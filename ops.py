#!/usr/bin/env python3
"""Puts this repository into Herdr, and back. macOS, Linux, and Windows from inside WSL.

  ./ops.py install [--yes] [--dry-run]   copy the mods, layouts, shortcuts and Focus scripts;
                                         what it replaces is kept in a backup first
  ./ops.py restore [BACKUP]              undo an install (the latest one by default)
  ./ops.py status                        what differs between this repository and Herdr
  ./ops.py sync                          copy what changed in Herdr back into this repository;
                                         refuses names from config.json and home folders
  ./ops.py hooks claude|devin            print the hooks to add to that tool
  ./ops.py share                         copy shared/*.js into the mods that use them

config.json (your switches and private values) is made once from config.example.json
and never copied back. HERDR_APP_HOME picks another Herdr folder.
"""

import argparse
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import time
from platform import release as os_release

REPO = pathlib.Path(__file__).resolve().parent
FOCUS_FILES = ("focus.py", "focus_history.py", "connectors.py")
SKILL_HOMES = {"claude": ".claude/skills", "codex": ".agents/skills", "devin": ".config/devin/skills"}
HOME_PATH = re.compile(r"(?:/Users|/home|[A-Za-z]:\\+Users)[/\\]+[A-Za-z0-9]")


class Problem(Exception):
    pass


# ---- this computer ----

def platform():
    if sys.platform == "darwin":
        return "macos"
    if os.environ.get("WSL_DISTRO_NAME") or "microsoft" in os_release().lower():
        return "wsl"
    return "windows" if os.name == "nt" else "linux"


def windows_profile():
    """The Windows user's folder as WSL sees it."""
    try:
        out = subprocess.run(["cmd.exe", "/c", "echo %USERPROFILE%"], capture_output=True, text=True, timeout=20, cwd="/mnt/c").stdout.strip()
        return pathlib.Path(subprocess.run(["wslpath", "-u", out], capture_output=True, text=True, timeout=20).stdout.strip())
    except (OSError, subprocess.TimeoutExpired):
        return None


class Place:
    """Where everything goes."""

    def __init__(self):
        self.home = pathlib.Path(os.environ.get("HOME") or pathlib.Path.home())
        self.platform = platform()
        given = os.environ.get("HERDR_APP_HOME")
        self.app_bin = shutil.which("herdr-app")
        if self.platform == "wsl":
            profile = windows_profile() if not (given and self.app_bin) else None
            self.app = pathlib.Path(given) if given else profile and profile / ".config/herdr-app"
            exe = profile and profile / "AppData/Local/Programs/herdr-app/herdr-app.exe"
            self.app_bin = str(exe) if exe and exe.exists() else self.app_bin
        else:
            self.app = pathlib.Path(given) if given else self.home / ".config/herdr-app"
        self.focus = self.home / ".local/share/herdr-ops"
        self.backups = self.home / ".local/state/herdr-ops/backups"

    def check(self):
        if not self.app or not self.app.is_dir():
            raise Problem("Herdr's folder was not found (%s). Open Herdr once, or set HERDR_APP_HOME." % (self.app or "no Windows profile"))

    def python(self):
        """A Python that runs from any folder, with what the scripts need; version managers' shims often don't."""
        for name in (sys.executable, "/usr/bin/python3", shutil.which("python3")):
            if name and os.path.exists(name) and "shims" not in name:
                done = subprocess.run([name, "-c", "import sqlite3, sys; sys.exit(sys.version_info < (3, 9))"], capture_output=True, cwd=str(self.home))
                if done.returncode == 0:
                    return name
        return sys.executable


# ---- what is installed ----

def quote(text):
    return "'" + str(text).replace("'", "'\\''") + "'"


def wrapper(place):
    lines = ["#!/bin/sh", "# Written by ops.py: focus.py with this computer's Python and folders.",
             "# A Windows path, as the app itself uses, means nothing in here.",
             "case \"$HERDR_APP_HOME\" in ''|[A-Za-z]:*) HERDR_APP_HOME=%s;; esac" % quote(place.app), "export HERDR_APP_HOME"]
    if place.platform == "wsl":
        lines.append('export WSLENV="HERDR_APP_HOME/p${WSLENV:+:$WSLENV}"  # The app reads it as a Windows path.')
    if place.app_bin:
        lines.append("export HERDR_APP_BIN=%s" % quote(place.app_bin))
    lines.append("exec %s %s \"$@\"" % (quote(place.python()), quote(place.focus / "focus.py")))
    return "\n".join(lines) + "\n"


def mod_files():
    return [p for p in sorted((REPO / "mods").rglob("*")) if p.is_file() and p.suffix in (".js", ".json", ".svg") and p.name != "jsconfig.json"]


def layout_files():
    """The layouts and the pictures Settings shows for them."""
    return [p for p in sorted((REPO / "layouts").iterdir()) if p.suffix in (".json", ".svg")]


def merged_keys(place):
    """The person's keys.json with the shortcuts of the ops layout added. One they already
    have in that section stays theirs."""
    path = place.app / "keys.json"
    text = path.read_text(encoding="utf-8") if path.exists() else "{}"
    try:
        mine = json.loads(text)
    except ValueError:
        raise Problem("%s is not valid JSON; fix it first, nothing was changed." % path) from None
    ours = json.loads((REPO / "keys" / ("macos.json" if place.platform == "macos" else "linux-windows.json")).read_text(encoding="utf-8"))
    after = dict(mine)
    for section, keys in ours.items():
        after[section] = {**keys, **(mine.get(section) or {})}
    return text if after == mine else json.dumps(after, indent=2, ensure_ascii=False) + "\n"


def plan(place):
    """[(target, bytes, mode)] of everything an install writes."""
    out = [(place.app / p.relative_to(REPO), p.read_bytes(), None) for p in mod_files()]
    out += [(place.app / "layouts" / p.name, p.read_bytes(), None) for p in layout_files()]
    out.append((place.app / "keys.json", merged_keys(place).encode(), None))
    if not (place.app / "config.json").exists():
        out.append((place.app / "config.json", (REPO / "config.example.json").read_bytes(), None))
    out += [(place.focus / name, (REPO / "agent" / name).read_bytes(), None) for name in FOCUS_FILES]
    out.append((place.focus / "focus", wrapper(place).encode(), 0o755))
    for tool, folder in SKILL_HOMES.items():
        if shutil.which(tool):
            for skill in sorted((REPO / "agent/skills").iterdir()):
                text = (skill / "SKILL.md").read_text(encoding="utf-8").replace("__FOCUS__", str(place.focus / "focus"))
                out.append((place.home / folder / skill.name / "SKILL.md", text.encode(), None))
    # The New space dialog runs herdr-app, which inside WSL is a Windows program.
    link = place.home / ".local/bin/herdr-app"
    if place.platform == "wsl" and place.app_bin and not shutil.which("herdr-app") and not link.exists():
        out.append((link, ("#!/bin/sh\n# Written by ops.py: the Windows app, from WSL.\nexec %s \"$@\"\n" % quote(place.app_bin)).encode(), 0o755))
    return out


def differs(target, data):
    return not target.exists() or target.read_bytes() != data


def write(target, data, mode=None):
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_name("." + target.name + ".ops-tmp")
    tmp.write_bytes(data)
    if mode:
        tmp.chmod(mode)
    os.replace(tmp, target)


def ask(question):
    try:
        return input(question + " [y/N] ").strip().lower() in ("y", "yes")
    except EOFError:
        return False


# ---- commands ----

def install(place, yes=False, dry_run=False):
    place.check()
    todo = [(t, d, m) for t, d, m in plan(place) if differs(t, d)]
    new, changed = [t for t, *_ in todo if not t.exists()], [t for t, *_ in todo if t.exists()]
    print("Herdr:  %s (%s)\nFocus:  %s" % (place.app, place.platform, place.focus))
    if not todo:
        print("Everything is up to date.")
        return 0
    print("New files: %d" % len(new))
    if changed:
        print("Replaced (a copy is kept):\n  " + "\n  ".join(map(str, changed)))
    if dry_run:
        print("Dry run: nothing was written.")
        return 0
    if not yes and not ask("Install?"):
        print("Nothing was written.")
        return 1
    folder = place.backups / time.strftime("%Y%m%d-%H%M%S")
    while folder.exists():
        folder = folder.with_name(folder.name + "x")
    (folder / "files").mkdir(parents=True)
    entries = []
    for i, (target, data, _mode) in enumerate(todo):
        kept = "files/%d" % i if target.exists() else None
        if kept:
            shutil.copy2(target, folder / kept)
        entries.append({"path": str(target), "kept": kept})
    (folder / "manifest.json").write_text(json.dumps(entries, indent=2), encoding="utf-8")
    # mod.json goes first: a folder without it is docked in the window as soon as Herdr sees it.
    for target, data, mode in sorted(todo, key=lambda x: x[0].name != "mod.json"):
        write(target, data, mode)
    print("Installed. Undo with: ./ops.py restore %s" % folder.name)
    print("In Herdr, open Settings > Look and choose the \"ops\" layout: its card has a switch for every feature.")
    return 0


def restore(place, name=None):
    all_ = sorted(p.name for p in place.backups.glob("*") if (p / "manifest.json").exists()) if place.backups.exists() else []
    if not all_ or (name and name not in all_):
        raise Problem("No such backup in %s." % place.backups)
    folder = place.backups / (name or all_[-1])
    entries = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    for i, entry in enumerate(entries):
        target = pathlib.Path(entry["path"])
        if target.name == "config.json" and not entry["kept"]:
            print("Kept your settings: %s" % target)
            continue
        # Whatever is there now may have been edited since: it is kept too.
        if target.exists():
            (folder / "after").mkdir(exist_ok=True)
            shutil.copy2(target, folder / "after" / ("%d-%s" % (i, target.name)))
        if entry["kept"]:
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(folder / entry["kept"], target)
        elif target.exists():
            target.unlink()
            for parent in list(target.parents)[:3]:
                if parent in (place.app, place.home) or any(parent.iterdir()):
                    break
                parent.rmdir()
    # Used up: the next restore undoes the install before this one.
    (folder / "manifest.json").rename(folder / "restored.json")
    print("Restored %d files as they were before %s." % (len(entries), folder.name))
    return 0


def status(place):
    place.check()
    found = [t for t, d, _ in plan(place) if differs(t, d)]
    print("\n".join("differs: %s" % t for t in found) or "Everything is up to date.")
    return 0


def leaks(texts, config):
    """[(name, what)] of the texts that hold something private."""
    private = [v for v in (config.get("githubOrg"),) if isinstance(v, str) and v.strip()]
    found = []
    for name, text in texts:
        if HOME_PATH.search(text):
            found.append((name, "a home folder"))
        found += [(name, "the organization")] * any(p.lower() in text.lower() for p in private)
    return found


def sync(place):
    place.check()
    pairs = []
    for mod in sorted(p for p in (REPO / "mods").iterdir() if p.is_dir()):
        live = place.app / "mods" / mod.name
        pairs += [(p, mod / p.name) for p in sorted(live.glob("*")) if p.suffix in (".js", ".svg") or p.name == "mod.json"]
    pairs += [(place.app / "layouts" / p.name, p) for p in layout_files()]
    pairs += [(place.focus / name, REPO / "agent" / name) for name in FOCUS_FILES]
    changed = [(src, dst, src.read_bytes()) for src, dst in pairs if src.exists() and differs(dst, src.read_bytes())]
    try:
        config = json.loads((place.app / "config.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        config = {}
    bad = leaks([(str(dst.relative_to(REPO)), data.decode("utf-8", "replace")) for _s, dst, data in changed], config if isinstance(config, dict) else {})
    if bad:
        raise Problem("Nothing was copied, because these hold private values:\n  " + "\n  ".join("%s: %s" % b for b in bad))
    for _src, dst, data in changed:
        write(dst, data)
        print("updated: %s" % dst.relative_to(REPO))
    print("Review with git diff." if changed else "Nothing changed in Herdr.")
    return 0


def share():
    for source in sorted((REPO / "shared").glob("*.js")):
        for target in sorted((REPO / "mods").glob("*/" + source.name)):
            write(target, source.read_bytes())
    return 0


def hooks(place, tool):
    run = lambda event: [{"hooks": [{"type": "command", "command": "%s hook %s --app %s" % (place.focus / "focus", event, tool)}]}]
    print("Add to the hooks of %s:\n" % {"claude": "~/.claude/settings.json", "devin": "~/.config/devin/config.json"}[tool])
    print(json.dumps({"hooks": {"UserPromptSubmit": run("prompt"), "SessionStart": run("start")}}, indent=2))
    return 0


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)
    add = commands.add_parser("install")
    add.add_argument("--yes", action="store_true")
    add.add_argument("--dry-run", action="store_true")
    commands.add_parser("restore").add_argument("backup", nargs="?")
    for name in ("status", "sync", "share"):
        commands.add_parser(name)
    commands.add_parser("hooks").add_argument("tool", choices=["claude", "devin"])
    args = parser.parse_args(argv)
    try:
        if args.command == "share":
            return share()
        place = Place()
        if args.command == "install":
            return install(place, args.yes, args.dry_run)
        if args.command == "restore":
            return restore(place, args.backup)
        if args.command == "hooks":
            return hooks(place, args.tool)
        return {"status": status, "sync": sync}[args.command](place)
    except Problem as problem:
        print(problem, file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
