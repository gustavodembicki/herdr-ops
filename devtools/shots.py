"""Retakes the images of docs/features.md from the demo, for "./dev.py shots".

STEPS drives the demo's window and takes pictures; each picture is cut to one image.
Places are pixels of a 1920-wide window at zoom 1.5. When a screen moves, change them
here and look at every new image before you commit it.
"""

import json
import struct
import subprocess
import time
import zlib

import ops
from devtools.demo import REPO, TOOLS, Demo

POWERSHELL = "/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe"
RIGHT = 1356  # Where the pull request panel starts.


def windows():
    """The ids of the Herdr windows that are open."""
    out = subprocess.run(["/mnt/c/Windows/System32/tasklist.exe", "/FI", "IMAGENAME eq herdr-app.exe", "/FO", "CSV", "/NH"], capture_output=True).stdout.decode("ascii", "replace")
    return {line.split('","')[1] for line in out.splitlines() if line.count('","') > 1}


class Camera:
    def __init__(self, demo, names):
        self.demo, self.names, self.taken, self.window = demo, names, [], None

    def hand(self, actions):
        """Mouse and keys, sent to the demo's window only: "click 10,20;type hi;key 1b"."""
        script = subprocess.run(["wslpath", "-w", str(TOOLS / "windows-input.ps1")], capture_output=True, text=True).stdout.strip()
        done = subprocess.run([POWERSHELL, "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "-ProcId", self.window, "-Do", actions], capture_output=True, cwd="/mnt/c")
        if done.returncode or done.stderr.strip():
            raise ops.Problem("The mouse script failed: %s" % done.stderr.decode("utf-8", "replace")[:300])

    def take(self, name, box, wait=1.0):
        if self.names and name not in self.names:
            return
        time.sleep(wait)
        picture = self.demo.app / "shot.png"
        self.demo.herdr("shot", self.demo.shown(picture))
        target = REPO / "docs/images" / (name + ".png")
        target.write_bytes(cut(picture.read_bytes(), box))
        self.taken.append(name)
        print("took  docs/images/%s.png" % name, flush=True)


def cut(png, box):
    """A PNG cut to (left, top, right, bottom), with no more than the standard library."""
    at, data = 8, b""
    while at < len(png):
        size, kind = struct.unpack(">I4s", png[at:at + 8])
        body = png[at + 8:at + 8 + size]
        at += 12 + size
        if kind == b"IHDR":
            width, height, depth, color, _c, _f, laced = struct.unpack(">IIBBBBB", body)
        elif kind == b"IDAT":
            data += body
    if depth != 8 or color not in (2, 6) or laced:
        raise ops.Problem("Herdr's picture has a format this cannot read.")
    left, top, right, bottom = box[0], box[1], min(box[2], width), min(box[3], height)
    n = 3 if color == 2 else 4
    data, line, before, out = zlib.decompress(data), width * n, bytearray(width * n), []
    for y in range(bottom):
        start = y * (line + 1)
        how, row = data[start], bytearray(data[start + 1:start + 1 + line])
        for i in range(line if how else 0):
            a, b, c = (row[i - n] if i >= n else 0), before[i], (before[i - n] if i >= n else 0)
            if how == 4:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                a = a if pa <= pb and pa <= pc else b if pb <= pc else c
            row[i] = (row[i] + (a if how in (1, 4) else b if how == 2 else (a + b) >> 1)) & 255
        before = row
        if y >= top:
            out.append(b"\0" + b"".join(bytes(row[x * n:x * n + 3]) for x in range(left, right)))
    chunk = lambda kind, body: struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", right - left, bottom - top, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(b"".join(out), 9)) + chunk(b"IEND", b""))


def steps(demo, cam):
    do, hand, take = demo.do, cam.hand, cam.take
    feature = lambda name, on: do("ops-status.%s-%s" % (name, "on" if on else "off"))
    settings = lambda: do("mod.open", name="ops-settings")
    close = lambda: do("overlay.close")

    demo.state("search", "done")
    demo.state("retries", "blocked")
    time.sleep(8)
    hand("move 900,900")
    take("needs-you-bar", (403, 0, 1920, 470))

    do("app.settings", section="look")
    hand("move 960,1020")
    take("layout-card", (586, 80, 1620, 952), 3)
    close()

    settings()
    hand("move 960,1020")
    take("settings", (542, 38, 1378, 994))
    # The window shows config.json; the demo's own folder is not what a reader has.
    path = demo.app / "config.json"
    kept = path.read_text(encoding="utf-8")
    path.write_text(json.dumps({**json.loads(kept), "projectsDir": "~/projects"}), encoding="utf-8")
    time.sleep(5)
    hand(";".join(["wheel 960,700,-1200"] * 4) + ";move 960,1020")
    take("config-values", (545, 786, 1375, 988), 4)
    close()
    path.write_text(kept, encoding="utf-8")
    time.sleep(4)

    # The first New space asks for the tags; the spaces of the demo use the ones picked here.
    do("mod.open", name="new-space")
    time.sleep(1)
    hand("type Chores;click 1282,605;move 960,1020")
    take("tags-first-time", (572, 301, 1348, 731))
    hand("click 1260,682;sleep 600;type Gift cards;click 988,326;move 960,1020")
    take("choose-tag", (572, 186, 1348, 846))
    close()
    do("operations.tags")
    hand("move 960,1020")
    take("edit-tags", (497, 98, 1423, 934))
    close()

    hand("click 200,94")
    take("workspaces", (0, 55, 620, 425))
    hand("key 1b;right 200,233")
    take("space-menu", (204, 90, 496, 1028))
    hand("key 1b;click 328,148;click 274,190")
    take("priorities", (0, 55, 403, 790))
    hand("click 124,190")
    take("tags", (0, 55, 403, 790))
    hand("click 194,190;click 328,148;move 900,900")
    do("operations.collapse-all")
    take("collapsed-groups", (0, 55, 403, 330))
    do("operations.expand-all")

    do("focus.context")
    hand("move 900,900")
    take("focus", (1372, 132, 1920, 982), 2)
    do("focus.context")
    hand("click 680,85;move 900,980")
    take("context-tab", (403, 60, 1920, 988), 4)
    feature("session-summaries", True)
    time.sleep(3)
    hand("click 540,830;move 900,980")
    take("session-summaries", (403, 60, 1920, 988), 2)
    feature("session-summaries", False)
    hand("click 810,85")

    feature("briefings", True)
    do("focus.context")
    do("ops-status.space-2")
    time.sleep(8)
    do("ops-status.space-1")
    hand("move 900,900")
    take("briefings", (1372, 132, 1920, 982), 3)
    do("focus.context")
    feature("briefings", False)

    do("mod.open", name="new-space")
    time.sleep(1)
    hand("type Gift cards;click 647,326;move 960,1020")
    take("new-space-dialog", (572, 186, 1348, 846))
    close()
    feature("tracker", True)
    do("mod.open", name="new-space")
    time.sleep(1)
    hand("click 647,270;sleep 300;type https://acme.monday.com/boards/1/pulses/10000003")
    take("task-tracker", (572, 130, 1348, 902), 4)
    close()
    feature("tracker", False)

    for agent in ("rebase", "review", "validate"):
        feature("pr-%s-agent" % agent, True)
    demo.state("search", "working")
    hand("click 1735,85")
    time.sleep(7)
    do("pull-requests.scope-all")
    hand("move 900,900")
    take("pr-panel", (RIGHT, 129, 1909, 978), 2)
    hand("click 1550,584;wheel 1600,800,-120;move 900,900")
    take("pr-details", (RIGHT, 129, 1909, 978), 3)
    hand("wheel 1600,800,1200;click 1550,584;click 1860,584;sleep 400;click 1700,866;sleep 400;move 900,900")
    take("pr-by-space", (RIGHT, 129, 1912, 978))
    hand("key 1b;right 160,233;sleep 600;click 278,992;sleep 2000;move 900,900")
    take("close-guard", (600, 306, 1320, 726))
    close()

    # Each agent is confirmed in the row of #43, then its tab is opened from the message.
    do("ops-status.space-3")
    time.sleep(1)
    hand("click 1735,85")
    time.sleep(5)
    do("pull-requests.scope-space")
    for name, choose in (("rebase-agent", "click 1767,431"), ("ai-review-agent", "click 1860,431;sleep 500;click 1700,520"), ("human-review-agent", "click 1860,431;sleep 500;click 1700,474")):
        hand(choose + ";sleep 600;click 1770,431;sleep 1800;click 1790,916;sleep 1500;move 900,900")
        take(name, (403, 54, 1920, 614), 7)


def run(names):
    known = [p.stem for p in (REPO / "docs/images").glob("*.png")]
    wrong = [n for n in names if n not in known]
    if wrong:
        raise ops.Problem("There is no docs/images/%s.png. Names: %s" % (wrong[0], ", ".join(sorted(known))))
    demo = Demo()
    if not demo.windows:
        raise ops.Problem("The part that clicks works only on Windows with WSL for now. Use ./dev.py demo and take the picture by hand.")
    cam = Camera(demo, names)
    print("Opening the demo. Leave its window alone until it closes.", flush=True)
    try:
        before = windows()
        demo.start()
        mine = windows() - before
        if len(mine) != 1:
            raise ops.Problem("The demo's window could not be told apart. Close other new Herdr windows and try again.")
        cam.window = mine.pop()
        steps(demo, cam)
    finally:
        demo.stop()
    missed = sorted(set(names or known) - set(cam.taken))
    print("%d images taken. Look at each one before you commit it." % len(cam.taken))
    if missed:
        print("Not retaken: " + ", ".join(missed))
    return 1 if missed else 0
