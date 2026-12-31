"""A second Herdr with made-up work in it, for "./dev.py demo" and "./dev.py shots".

It has its own Herdr folder, its own terminals (HC_SESSION) and its own home. GitHub,
the AI tools and the task tracker are the programs in stand-ins/.
"""

import json
import os
import pathlib
import re
import shutil
import signal
import subprocess
import time
import uuid

import ops

REPO = pathlib.Path(__file__).resolve().parent.parent
TOOLS = pathlib.Path(__file__).resolve().parent
SESSION = "herdr-ops-demo"
MARK = ".herdr-ops-demo"  # Only a folder with this file is ever deleted.


class Unsafe(Exception):
    pass


# ---- what keeps it away from the real thing ----

QUOTE = "[\"'`]"
REPLACED = [("gh", r'exec\("gh"', 'exec("%s/gh"'), ("git", r'exec\("git"', 'exec("%s/git"'), ("herdr-app", r'exec\("herdr-app"', 'exec("%s/herdr-app"'),
            *((tool, r'return \["%s"' % tool, 'return ["%%s/%s"' % tool) for tool in ("claude", "codex", "devin"))]
STILL_REAL = re.compile(r"""%s(?:gh|herdr-app)%s|(?:\b(?:exec|run|spawn)\s*\(|\breturn\s*\[|\bargv:\s*\[)\s*%s(?:claude|codex|devin)%s""" % (QUOTE, QUOTE, QUOTE, QUOTE))


def for_demo(name, text, home):
    """A mod's file as the demo runs it: every program that acts outside is its stand-in, and
    home() is the demo's. A call this does not know stops the demo instead of running for real."""
    if not name.endswith(".js"):
        return text
    for _tool, call, stand_in in REPLACED:
        text = re.sub(call, lambda _m, s=stand_in: s % (home + "/bin"), text)
    text = re.sub(r"\bhome\(\)", lambda _m: json.dumps(home), text)
    left = STILL_REAL.search(text)
    if left:
        line = text.count("\n", 0, left.start()) + 1
        raise Unsafe("%s:%d calls %s in a way the demo cannot replace. Teach REPLACED in devtools/demo.py about it." % (name, line, left[0]))
    return text


def refuse_real(app, real):
    app = pathlib.Path(os.path.realpath(app))
    if real:
        real = pathlib.Path(os.path.realpath(real))
        if app == real or real in app.parents or app in real.parents:
            raise Unsafe("%s is your real Herdr folder. The demo never runs there." % real)


def make(folder):
    folder.mkdir(parents=True)
    (folder / MARK).write_text("Made by ./dev.py demo, which also deletes it.\n", encoding="utf-8")


def remove(folder):
    if not folder.exists():
        return
    if not (folder / MARK).is_file():
        raise Unsafe("%s was not made by the demo, so it was left alone." % folder)
    for _ in range(20):  # Windows keeps a file busy for a moment after a program ends.
        shutil.rmtree(folder, ignore_errors=True)
        if not folder.exists():
            return
        time.sleep(0.5)
    raise Unsafe("%s could not be deleted. Close what uses it, then run ./dev.py demo --stop." % folder)


# ---- the made-up work ----

def pull_request(number, title, head, repo="acme/shop", base="main", checks="SUCCESS", mergeable="MERGEABLE", review="APPROVED", draft=False, commits=1, threads=()):
    url = "https://github.com/%s/pull/%d" % (repo, number)
    nodes = [{"id": "T%d%d" % (number, i), "isResolved": False, "isOutdated": False, "path": "src/banner.css", "line": 3 + i, "originalLine": 3, "comments": {"nodes": [
        {"id": "C%d%d" % (number, i), "author": {"login": login, "__typename": kind}, "body": body, "createdAt": "2026-01-05T12:00:00Z", "url": "%s#r%d" % (url, i), "diffHunk": "@@ -1,3 +1,4 @@"}]}}
        for i, (login, kind, body) in enumerate(threads)]
    rollup = {"state": checks, "contexts": {"nodes": [{"__typename": "CheckRun", "conclusion": checks, "checkSuite": {"workflowRun": {"databaseId": 9000 + number}}}]}}
    return {"id": "PR%d" % number, "number": number, "title": title, "url": url, "author": {"login": "sam"}, "state": "OPEN", "isDraft": draft, "createdAt": "2026-01-04T10:00:00Z",
            "headRefName": head, "baseRefName": base, "headRepository": {"nameWithOwner": repo},
            "repository": {"nameWithOwner": repo, "squashMergeAllowed": True, "mergeCommitAllowed": True, "rebaseMergeAllowed": False},
            "reviewDecision": review, "mergeable": mergeable, "commits": {"totalCount": commits, "nodes": [{"commit": {"statusCheckRollup": rollup}}]},
            "reviews": {"nodes": []}, "reviewThreads": {"nodes": nodes}, "_threads": nodes}


PULL_REQUESTS = [
    pull_request(44, "Remove old feature flags", "chore/flags", checks="FAILURE", review="REVIEW_REQUIRED", commits=2),
    pull_request(43, "New seasonal banner", "feat/banner", mergeable="CONFLICTING", review="CHANGES_REQUESTED", commits=2,
                 threads=[("robin", "User", "Does this still work on small screens?"), ("devin-ai-integration", "Bot", "The image has no alt text.")]),
    pull_request(41, "Retry failed checkouts", "feat/checkout-retry", commits=2),
    pull_request(42, "Count checkout retries", "feat/retry-metrics", review="REVIEW_REQUIRED"),
    pull_request(46, "Index products by name", "feat/search-index"),
    pull_request(47, "Cache search results", "feat/search-cache", base="feat/search-index", checks="PENDING", review="REVIEW_REQUIRED"),
    pull_request(48, "Show results while typing", "feat/search-typing", base="feat/search-cache", draft=True, review=None),
    pull_request(12, "Larger text on small screens", "feat/larger-text", repo="acme/blog", draft=True, review=None)]

# name, folder, branch, the agent playing in it, and what Focus knows about it
SPACES = [("Checkout retries", "shop-checkout", "feat/checkout-retry", "retries", {"monitored": True, "prio": "critical", "tag": "card", "next": "Choose the wait time between tries", "card": "10000001"}),
          ("Faster search", "shop-search", "feat/search-index", "search", {"monitored": True, "prio": "high", "tag": "poc", "next": "Decide if we keep the new index"}),
          ("Seasonal banner", "shop-banner", "feat/banner", "banner", {"monitored": True, "prio": "medium", "tag": "review", "next": ""}),
          ("Local setup", "shop", None, None, {"monitored": False, "prio": "low", "tag": "chores", "next": ""}),
          ("Blog redesign", "shop-blog", "feat/blog", None, {"monitored": True, "prio": "", "tag": "card", "next": ""})]

# {b bold} {m muted} {g green} {c cyan} {y yellow} {r red} {x} ends a color
SCREENS = {
    "retries.working": "{m}> Add three retries to the checkout payment{x}\n\n{g}\u25cf{x} Read src/checkout.js, src/retry.js\n{g}\u25cf{x} Edited {b}src/retry.js{x}  {g}+18{x} {r}-4{x}\n{c}\u25cf{x} Running the tests...\n",
    "retries.blocked": "{m}> Add three retries to the checkout payment{x}\n\n{g}\u25cf{x} Read src/checkout.js, src/retry.js\n{g}\u25cf{x} Edited {b}src/retry.js{x}  {g}+18{x} {r}-4{x}\n{g}\u25cf{x} Tests: 14 passed\n\n"
                       "{y}?{x} {b}How long should it wait between tries?{x}\n  {c}> 1. Longer each time: 1, 2, 4 seconds{x}\n    2. Always 2 seconds\n",
    "search.working": "{m}> Try a faster search index{x}\n\n{c}\u25cf{x} Building the index...\n",
    "search.done": "{m}> Try a faster search index{x}\n\n{g}\u25cf{x} Built the index with 20,000 products\n{g}\u25cf{x} Search went from 340 ms to 45 ms\n\nDone. The results are in {b}notes/search.md{x}.\n",
    "banner.working": "{m}> Make the banner work on small screens{x}\n\n{g}\u25cf{x} Read src/banner.css\n{c}\u25cf{x} Editing the layout...\n",
    "rebase.working": "{m}> Rebase pull request #43 onto main{x}\n\n{g}\u25cf{x} Fetched main\n{c}\u25cf{x} Resolving the conflict in src/banner.css...\n",
    "aireview.working": "{m}> Check the AI review comments on #43{x}\n\n{g}\u25cf{x} Read 1 open comment\n{g}\u25cf{x} \"The image has no alt text.\" It is right.\n{c}\u25cf{x} Adding the alt text...\n",
    "validate.blocked": "{m}> Check what people said on #43{x}\n\n{g}\u25cf{x} Read 1 open comment from robin\n{g}\u25cf{x} \"Does this still work on small screens?\"\n\nThe comment is right: the text is cut below 400 px.\n"
                        "{y}?{x} {b}Fix it and answer robin?{x}\n  {c}> 1. Yes{x}\n    2. No, I will do it\n"}
STATES = {"retries": "working", "search": "working", "banner": "working", "rebase": "working", "aireview": "working", "validate": "blocked"}

BRIEF = {"headline": "The retries are written and tested; the agent is waiting for you to choose how long to wait between them.", "items": [
    {"rank": "first", "t": "Answer the question about the wait time", "d": "The agent asks if retries should wait 1, 2 and 4 seconds, or a fixed 2 seconds.", "src": ["screen", "status"], "go": "retries"},
    {"rank": "later", "t": "Review the change in src/retry.js", "d": "Three retries on network errors only; 14 tests pass.", "src": ["git", "screen"], "go": "retries"},
    {"rank": "ignore", "t": "Skip the lint warnings", "d": "They were in the file before this work.", "src": ["screen"], "go": "retries"}]}
SUMMARY = {"title": "Three retries for checkout payments", "started": "Payments failed when the network dropped for a moment, and the order was lost.",
           "developed": "Added three retries to src/retry.js, only for network errors, with tests for each case.",
           "decisions": ["Retry only on network errors, never on a declined card.", "Stop after three tries and show the error to the buyer."],
           "finished": "The retries work and 14 tests pass. The wait time between tries is still open."}
# minutes ago, what was said, and its summary if it already has one
SESSIONS = [
    (95, ["Add three retries to the checkout payment", "Done: three retries, tests pass.", "Only for network errors, never for a declined card", "Changed. How long should it wait between tries?"], None),
    (1500, ["Why do some payments get lost?", "The network drops and nothing tries again."],
     {"title": "Find out why payments get lost", "started": "Three buyers paid and never got their order.", "developed": "Followed the logs of the three orders. Each one stopped at the same call, when the network dropped.",
      "decisions": ["Fix it in the checkout, not in the payment provider."], "finished": "The cause is known. The fix is a retry in src/retry.js."}),
    (2900, ["Add a log line for each payment", "Added."],
     {"title": "Log every payment step", "started": "There was no way to see where a payment stopped.", "developed": "Added one log line for each step of the checkout.",
      "decisions": ["Never write card numbers in the log."], "finished": "Merged. The logs are live."})]


def put(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes((value if isinstance(value, str) else json.dumps(value, indent=1)).encode("utf-8"))


def write_home(home):
    """The demo's home, without its projects: stand-ins, screens and pull requests."""
    (home / "bin").mkdir(parents=True, exist_ok=True)
    python = ops.Place().python()
    for name in ("gh", "monday", "agent", "claude", "codex", "devin"):
        text = (TOOLS / "stand-ins" / (name if name in ("gh", "monday") else "agent")).read_text(encoding="utf-8")
        put(home / "bin" / name, text.replace("#!/usr/bin/env python3", "#!" + python, 1))
        (home / "bin" / name).chmod(0o755)
    # The real git, without the person's name, email and settings.
    put(home / "bin/git", "#!/bin/sh\nexport HOME=%s\nexec %s \"$@\"\n" % (ops.quote(home), ops.quote(shutil.which("git"))))
    (home / "bin/git").chmod(0o755)
    put(home / ".gitconfig", "[user]\n\tname = Sam\n\temail = sam@example.com\n")
    put(home / "pull-requests.json", PULL_REQUESTS)
    colors = {"b": "\033[1m", "m": "\033[2m", "g": "\033[32m", "c": "\033[36m", "y": "\033[33m", "r": "\033[31m", "x": "\033[0m"}
    for name, text in SCREENS.items():
        put(home / "screens" / name, re.sub(r"\{([bmgcyrx])\}", lambda m: colors[m[1]], text))
    for name, state in STATES.items():
        put(home / "screens" / name, state)
    put(home / "brief.json", BRIEF)
    put(home / "session.json", SUMMARY)


def write_projects(home):
    shop = home / "projects/shop"
    git = lambda *args: subprocess.run(["git", "-C", str(shop), "-c", "user.name=Sam", "-c", "user.email=sam@example.com", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", *args], check=True, capture_output=True)
    put(shop / "README.md", "# shop\n")
    put(shop / "src/retry.js", "export async function pay(order) { return charge(order); }\n")
    git("init", "-q", "-b", "main")
    git("remote", "add", "origin", "git@github.com:acme/shop.git")
    git("add", ".")
    git("commit", "-qm", "Start")
    for _name, folder, branch, _agent, _focus in SPACES:
        if branch:
            git("worktree", "add", "-q", "-b", branch, str(home / "projects" / folder))


# ---- the window ----

class Demo:
    def __init__(self):
        self.real = ops.Place()
        if self.real.platform == "windows":
            raise ops.Problem("On Windows, run this inside WSL.")
        self.exe, self.hc = self.real.app_bin, shutil.which("hc") or str(self.real.home / ".local/bin/hc")
        if not self.exe:
            raise ops.Problem("Herdr was not found on this computer.")
        if not os.path.exists(self.hc):
            raise ops.Problem("hc, Herdr's terminal program, was not found.")
        self.windows = str(self.exe).endswith(".exe")
        self.base = self.real.home / ".cache/herdr-ops-demo"
        self.home = self.base / "home"
        self.app = ops.windows_profile() / "AppData/Local/Temp/herdr-ops-demo" if self.windows else self.base / "app"
        refuse_real(self.app, self.real.app)
        refuse_real(self.base, self.real.app)
        clean = {k: v for k, v in os.environ.items() if not k.startswith(("HC_", "HERDR_", "GH_", "GITHUB_"))}
        self.path = "%s:/usr/local/bin:/usr/bin:/bin" % (self.home / "bin")
        names = {"HERDR_APP_HOME": self.shown(self.app), "HC_SESSION": SESSION, "HERDR_APP_NO_UPDATE": "1", "HERDR_TELEMETRY": "0", "ZDOTDIR": str(self.home)}
        self.env = {**clean, **names, "WSLENV": ":".join(names)}

    def shown(self, path):
        """A path as Herdr reads it."""
        return subprocess.run(["wslpath", "-w", str(path)], capture_output=True, text=True, check=True).stdout.strip() if self.windows else str(path)

    def herdr(self, *args, check=True):
        done = subprocess.run([str(self.exe), *args], env=self.env, cwd=str(self.app), capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=60)
        if check and done.returncode:
            raise ops.Problem("herdr-app %s: %s" % (" ".join(args)[:80], (done.stderr or done.stdout).strip()[:300]))
        return done.stdout

    def do(self, command, **args):
        return json.loads(self.herdr("do", command, *([json.dumps(args)] if args else [])) or "null")

    def core(self, command):
        env = {**self.env, "HOME": str(self.home), "PATH": self.path}
        return subprocess.run([self.hc, "server", command], env=env, cwd=str(self.home), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=30).returncode == 0

    def shared(self, change):
        """Edits Herdr's saved state; only while the window is closed."""
        path = self.app / "shared.json"
        value = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
        change(value)
        put(path, value)

    def files(self):
        """[(target, bytes, mode)] of what an install would write, made safe for the demo."""
        place = ops.Place()
        place.home, place.app, place.focus = self.home, self.app, self.home / ".local/share/herdr-ops"
        found = []
        for target, data, mode in ops.plan(place):
            if self.app / "mods" in target.parents and target.suffix == ".js":
                data = for_demo(target.relative_to(self.app).as_posix(), data.decode("utf-8"), str(self.home)).encode("utf-8")
            elif target == place.focus / "focus":
                text = data.decode("utf-8").replace("\n", "\nexport HOME=%s PATH=%s\n" % (ops.quote(self.home), ops.quote(self.path)), 1)
                text = re.sub(r"HERDR_APP_BIN=.*", lambda _m: "HERDR_APP_BIN=%s" % ops.quote(self.home / "bin/herdr-app"), text)
                data = text.encode("utf-8")
            elif target.parent.name == "layouts" and (self.app / "mods/pane-demo").is_dir():
                data = data.replace(b'"mod": "pane"', b'"mod": "pane-demo"')
            found.append((target, data, mode))
        return found

    def short_paths(self):
        """Herdr's own terminal header, with the demo's home as ~."""
        shutil.copytree(self.app / "mods/pane", self.app / "mods/pane-demo")
        main = self.app / "mods/pane-demo/main.js"
        put(main, re.sub(r"\bhome\(\)", lambda _m: json.dumps(str(self.home)), main.read_text(encoding="utf-8")))

    def copy(self):
        """Puts what changed in the repository into the demo; returns the names."""
        todo = [(t, d, m) for t, d, m in self.files() if t.name not in ("config.json", "keys.json") and ops.differs(t, d)]
        for target, data, mode in sorted(todo, key=lambda x: x[0].name != "mod.json"):
            ops.write(target, data, mode)
        return ["/".join(t.parts[-2:]) for t, *_ in todo]

    def launch(self):
        log = open(self.base / "herdr.log", "ab")
        subprocess.Popen([str(self.exe)], env=self.env, cwd=str(self.app), stdin=subprocess.DEVNULL, stdout=log, stderr=log, start_new_session=True)
        for _ in range(60):
            time.sleep(1)
            if '"layout"' in self.herdr("status", check=False):
                time.sleep(3)
                return
        raise ops.Problem("Herdr did not open. Its log is %s" % (self.base / "herdr.log"))

    def open(self):
        try:
            return '"layout"' in self.herdr("status", check=False)
        except (OSError, subprocess.TimeoutExpired):
            return False

    def close(self):
        if self.app.exists() and self.open():
            self.herdr("do", "app.quit", check=False)
            for _ in range(20):
                if not self.open():
                    break
                time.sleep(0.5)

    def start(self, config=None):
        self.stop()
        make(self.base)
        make(self.app) if not self.app.exists() else None
        write_home(self.home)
        write_projects(self.home)
        shell = "export HOME=%s PATH=%s\n" % (ops.quote(self.home), ops.quote(self.path))
        put(self.home / ".zshenv", "skip_global_compinit=1\n" + shell)
        for name in (".zprofile", ".profile", ".bash_profile"):
            put(self.home / name, shell)
        put(self.home / ".zshrc", shell + "PROMPT='%F{cyan}%~%f $ '\n")
        put(self.home / ".bashrc", shell + "PS1='\\w $ '\n")
        put(self.home / "bin/herdr-app", "#!/bin/sh\nexport %s\nexec %s \"$@\"\n" % (" ".join("%s=%s" % (k, ops.quote(self.env[k])) for k in ("HERDR_APP_HOME", "HC_SESSION", "WSLENV")), ops.quote(self.exe)))
        (self.home / "bin/herdr-app").chmod(0o755)
        for target, data, mode in self.files():
            ops.write(target, data, mode)
        settings = json.loads((REPO / "config.example.json").read_text(encoding="utf-8"))
        settings["projectsDir"] = str(self.home / "projects")
        settings["tracker"]["command"][0] = str(self.home / "bin/monday")
        settings["features"].update(config or {})
        put(self.app / "config.json", settings)
        put(self.app / "settings.json", {**({"wsl": self.shown("/").strip("\\").split("\\")[-1]} if self.windows else {}), "telemetry": False, "updates": "off", "zoom": 1.5})
        put(self.app / "window.json", {"state": "windowed", "bounds": [0.0, 0.0, 1920.0, 1080.0]})
        put(self.app / "shared.json", {"frame.welcomed": "skipped"})
        if not self.core("start"):
            raise ops.Problem("The demo's terminals did not start.")
        self.launch()
        self.do("layout.switch", name="ops")
        for name, folder, _branch, agent, _focus in SPACES:
            tab = {"tab": agent, "argv": [str(self.home / "bin/agent"), agent, "claude"]} if agent else {}
            self.do("space.new", folder=str(self.home / "projects" / folder), name=name, **tab)
        time.sleep(3)
        spaces = {s["name"]: s for s in json.loads(self.herdr("ls"))["spaces"]}
        # What takes days to build up is written while the window is closed.
        self.close()
        self.shared(lambda v: self.history(v, spaces))
        self.short_paths()
        self.copy()
        self.launch()
        self.do("ops-status.space-1")

    def history(self, shared, spaces):
        now, ids = int(time.time()), {name: s["id"] for name, s in spaces.items()}
        ago = lambda minutes: (now - minutes * 60) * 1000
        first = ids["Checkout retries"]
        for space in list(ids.values()):
            shared.setdefault("ops.workspaces", {}).setdefault("of", {}).setdefault(space, "main")
        work = shared["ops.workspaces"]
        work["list"] = [{"id": "main", "name": "Main", "color": "#1f7a70"}, {"id": "w2", "name": "Side projects", "color": "#7a68d8"}]
        work["of"] = {i: ("w2" if n == "Blog redesign" else "main") for n, i in ids.items()}
        work["active"], work["last"] = "main", {"main": first, "w2": ids["Blog redesign"]}
        focus = {ids[name]: {"leave": None, **known} for name, _f, _b, _a, known in SPACES}
        focus[first].update(park={"goal": "Retry a payment when the network drops", "state": "Three retries written, 14 tests pass", "next": "Choose the wait time between tries", "at": ago(50)},
                            leave={"reason": "Waiting on agent", "note": "", "at": ago(46), "returnedAt": ago(3), "auto": True})
        shared.update({"focus.spaces": focus, "focus.known": list(ids.values()), "focus.ui": {"open": False},
                       "focus.log": [{"t": ago(95), "s": first, "x": "entered"}, {"t": ago(46), "s": first, "x": "left \u00b7 Waiting on agent"}, {"t": ago(3), "s": first, "x": "entered"}]})
        state = self.home / ".local/state/herdr-focus"
        terminals = {name: s["tabs"][0]["terminals"][0]["terminal"] for name, s in spaces.items() if s["tabs"][0]["terminals"]}
        when = lambda t: time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(t))
        latest = None
        for i, (minutes, said, summary) in enumerate(SESSIONS):
            session, start = str(uuid.uuid5(uuid.NAMESPACE_DNS, "herdr-ops-demo-%d" % i)), now - minutes * 60
            latest = latest or session
            put(self.home / ".claude/projects/demo" / (session + ".jsonl"), "".join(json.dumps(
                {"type": "assistant" if n % 2 else "user", "timestamp": when(start + n * 120), "message": {"content": text}}) + "\n" for n, text in enumerate(said)))
            end = start + len(said) * 120
            put(state / "history" / first / (session + ".json"), {"session": session, "app": "claude", "space": first, "space_name": "Checkout retries", "terminal": terminals["Checkout retries"] if i == 0 else "t9%d" % i,
                                                                  "card": None, "on": True, "first": start, "at": end})
            if summary:
                put(state / "history" / first / (session + ".sum.json"), {"status": "ok", "at": end, "mark": len(said), "took": 2.1, **summary, "decisions": [{"text": d, "src": "session"} for d in summary["decisions"]]})
        for name, asked, minutes in (("Checkout retries", SESSIONS[0][1][2], 48), ("Faster search", "Try a faster search index", 30), ("Seasonal banner", "Make the banner work on small screens", 12)):
            put(state / "checkpoints" / (terminals[name] + ".json"), {"terminal": terminals[name], "prompt": asked, "at": ago(minutes), "session": latest if minutes == 48 else None, "app": "claude"})

    def state(self, agent, state):
        put(self.home / "screens" / agent, state)

    def stop(self):
        """Closes the demo's window and terminals, and deletes its two folders."""
        found = self.base.exists() or self.app.exists()
        self.close()
        if self.home.exists():
            self.core("stop")
            time.sleep(1)
        remove(self.app)
        remove(self.base)
        return found


def run():
    demo = Demo()

    def end(*_):
        raise KeyboardInterrupt
    for name in (signal.SIGTERM, signal.SIGINT):  # A job in the background starts with Ctrl+C ignored.
        signal.signal(name, end)
    try:
        print("Opening a second Herdr with made-up work...", flush=True)
        demo.start({"prRebaseAgent": True, "prReviewAgent": True, "prValidateAgent": True, "briefings": True, "sessionSummaries": True, "tracker": True})
        demo.state("retries", "blocked")
        demo.state("search", "done")
        print("Ready. A change you save in this repository shows up in it.\nClose its window or press Ctrl+C to end the demo and delete it.", flush=True)
        ticks, said = 0, None
        while True:
            time.sleep(1)
            ticks += 1
            try:
                for name in demo.copy():
                    print("updated  " + name, flush=True)
                said = None
            except (OSError, UnicodeDecodeError):
                pass  # An editor is in the middle of saving.
            except Unsafe as problem:
                if str(problem) != said:
                    said = str(problem)
                    print("not updated: %s" % said, flush=True)
            if ticks % 5 == 0 and not demo.open():
                break
    except KeyboardInterrupt:
        pass
    finally:
        demo.stop()
        print("The demo is closed and deleted.", flush=True)
    return 0
