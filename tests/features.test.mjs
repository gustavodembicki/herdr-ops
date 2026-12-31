// Every switch of config.json turns its feature off and on, in the real mods.
import test from "node:test";
import assert from "node:assert/strict";
import { world, reset, open, drawn, tick, settle, cx } from "./fake-herdr.mjs";
import { execFile } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FEATURES } from "../shared/config.js";

const space = (id, over = {}) => ({ id, name: `Space ${id}`, folder: "/home/me/x", machine: null, active: id === "a", status: "idle", tabs: [{ id: `${id}1`, name: "1", active: true }, { id: `${id}2`, name: "2" }], ...over });
const blocks = () => ({ id: "root", children: [
  { id: "sidebar", size: { px: 268 } }, { id: "needs-you", hidden: true }, { id: "focus-context", hidden: true }, { id: "focus-status", size: { px: 2 } },
  { id: "panel", hidden: false, children: [{ id: "panel-body", active: "pull-requests" }] }] });
const bot = { login: "devin-ai", __typename: "Bot" }, person = { login: "ana", __typename: "User" };
const thread = (author) => ({ isResolved: false, comments: { nodes: [{ author }] } });
const PR = { id: "P1", number: 7, title: "[m-12345678] Fix it", url: "https://github.com/o/r/pull/7", state: "OPEN", isDraft: false, headRefName: "fix", baseRefName: "main", author: { login: "me" },
  headRepository: { nameWithOwner: "o/r" }, repository: { nameWithOwner: "o/r" }, mergeable: "CONFLICTING", reviewDecision: "REVIEW_REQUIRED",
  commits: { totalCount: 2, nodes: [] }, reviews: { nodes: [] }, reviewThreads: { nodes: [thread(bot), thread(person)] } };

function start(features = {}, over = {}) {
  localStorage.data = { scope: "all" };
  const config = { features };
  reset({ spaces: [space("a"), space("b")], layout: blocks(), files: { "/app/config.json": JSON.stringify(config) }, ...over,
    exec: (cmd) => (cmd === "gh" ? { code: 0, stdout: JSON.stringify([{ data: { search: { nodes: [PR] } } }]), stderr: "" } : null) });
  world.shared = { "ops.config": config, "focus.spaces": { a: { monitored: true, prio: "high", tag: "review", next: "Do it" }, b: { monitored: false } }, "pr.own": { owner: { P1: "a" } }, ...over.shared };
}
const menu = async () => drawn(await open("ops-menu", { tab: "space", target: { id: "a" } })).text;
const sidebar = async () => drawn(await open("operations"));
const panel = async () => { const v = await open("pull-requests"); v.expanded.add("P1"); await tick(2000); return drawn(v); };

// One entry per feature: does it show or act, given its switch?
const CHECKS = {
  workspaces: async () => (await menu()).includes("Move to workspace") && (await sidebar()).ids.includes("op-workspace"),
  statuses: async () => (await menu()).includes("Priority: High") && (await sidebar()).text.includes("High"),
  tags: async () => (await menu()).includes("Tag: Review"),
  needsYouBar: async () => {
    world.agents = [{ address: "t1", space: "b", status: "blocked", pane: "p", tab: "b1", tab_name: "1" }];
    await open("ops-status"); await tick(1000);
    return world.ran.some(([name, a]) => name === "layout.show" && a.id === "needs-you");
  },
  newSpaceDialog: async () => {
    (await sidebar()).clicks["op-new"]();
    return world.ran.some(([name, a]) => name === "mod.open" && a.name === "new-space");
  },
  focus: async () => {
    const shown = (await menu()).includes("Stop monitoring");
    await open("focus"); await tick(1000);
    world.spaces = [space("a", { active: false }), space("b", { active: true })];
    await tick(1000);
    const recorded = Boolean(world.shared["focus.spaces"].a.leave);
    assert.equal(shown, recorded);
    return recorded;
  },
  briefings: async () => {
    const view = await open("focus");
    view.summarize("a", "leave", []);
    await settle();
    return world.execs.some(([, args]) => args[0] === "summarize");
  },
  contextTab: async () => {
    world.panes = [{ tab: "a1", mod: "context" }];
    await open("ops-status"); await tick(1000); await tick(1000);
    const made = world.ran.some(([name, a]) => name === "tab.new" && a.mod === "context"), closed = world.ran.some(([name]) => name === "tab.close");
    assert.notEqual(made, closed);
    return made;
  },
  sessionSummaries: async () => {
    await open("ops-status"); await tick(60000);
    return world.execs.some(([, args]) => args.join(" ") === "history tick");
  },
  prPanel: async () => {
    const seen = (await panel()).text.includes("Fix it"), asked = world.execs.some(([cmd]) => cmd === "gh");
    assert.equal(seen, asked);
    for (const tabs of ["ops-tabs", "tabs-prs"]) assert.equal(drawn(await open(tabs)).ids.includes("panel-pull-requests"), seen, tabs);
    return seen;
  },
  prOwnership: async () => (await panel()).ids.includes("scope-orphans"),
  spaceGuard: async () => {
    const view = await open("ops-menu", { tab: "space", target: { id: "a" } });
    const d = drawn(view), at = d.text.split("\n").filter((x) => x && x !== "✓").indexOf("Close");
    Object.values(d.clicks).at(-1)(null, cx);
    assert.ok(at >= 0);
    return world.overlays.some((o) => o.mod === "space-guard");
  },
  prRebaseAgent: async () => (await panel()).ids.includes("act-rebase-P1"),
  prReviewAgent: async () => (await panel()).ids.includes("act-review-P1"),
  prValidateAgent: async () => (await panel()).ids.includes("act-validate-P1"),
  tracker: async () => (await menu()).includes("Link Monday card") && !(await panel()).text.includes("[m-12345678]"),
};

test("every feature has a check", () => assert.deepEqual(Object.keys(CHECKS).sort(), FEATURES.map((f) => f.id).sort()));

for (const f of FEATURES) {
  test(`${f.id} turns off and on`, async () => {
    start({ [f.id]: true });
    assert.equal(await CHECKS[f.id](), true, "on");
    start({ [f.id]: false });
    assert.equal(await CHECKS[f.id](), false, "off");
  });
}

test("the Settings window has every feature, and a click saves it", async () => {
  start({ prPanel: false });
  const view = await open("ops-settings"), before = drawn(view);
  for (const f of FEATURES) assert.ok(before.text.includes(f.name), f.name);
  assert.ok(before.text.includes("Needs Pull request panel"));
  before.clicks["set-focus"](null, cx);
  await settle();
  assert.equal(JSON.parse(world.files["/app/config.json"]).features.focus, false);
  assert.equal(JSON.parse(world.files["/app/config.json"]).features.prPanel, false);
  assert.equal(world.shared["ops.config"].features.focus, false);
});

test("a command switches a feature, and an edit of the file is noticed", async () => {
  start();
  await open("ops-status");
  world.command("briefings-on");
  await settle();
  assert.equal(JSON.parse(world.files["/app/config.json"]).features.briefings, true);
  world.files["/app/config.json"] = '{"features":{"tags":false}}';
  await tick(3000);
  assert.equal(world.shared["ops.config"].features.tags, false);
});

test("the New space shortcut still makes a plain space when the dialog is off", async () => {
  start({ newSpaceDialog: false });
  drawn(await open("new-space"));
  assert.deepEqual(world.ran[0][0], "space.new");
});

test("all features off: every mod still draws", async () => {
  const off = Object.fromEntries(FEATURES.map((f) => [f.id, false]));
  for (const [mod, props] of [["operations"], ["ops-status"], ["ops-status", { view: "bar" }], ["ops-tabs"], ["tabs-prs"], ["focus"], ["focus", { view: "context" }], ["context", { space: "a" }],
    ["pull-requests"], ["ops-menu", { tab: "global" }], ["new-space", { link: "a" }], ["ops-settings"]]) {
    start(off);
    drawn(await open(mod, props));
  }
});

test("copying and opening links use the app, on every system", async () => {
  start();
  const view = await open("pull-requests");
  view.copyLink(PR, cx); view.openPullRequest(PR, cx);
  assert.match(world.copied, /pull\/7 - /);
  assert.equal(world.opened, PR.url);
  assert.ok(!world.execs.some(([cmd]) => ["sh", "open"].includes(cmd)));
});

// On Windows the app reads Windows files, and what the agents wrote is inside WSL:
// only a command reaches it. Here readTextFile finds nothing, and exec is real.
test("briefings, parked notes and requests reach the app from where the agents run", { skip: process.platform === "win32" && "runs inside WSL on Windows" }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), "herdr-focus-"));
  t.after(() => rmSync(home, { recursive: true }));
  const put = (path, value) => { const file = join(home, ".local/state/herdr-focus", path); mkdirSync(join(file, ".."), { recursive: true }); writeFileSync(file, JSON.stringify(value)); };
  start({ briefings: true }, { home, panes: [{ terminal: "t1", status: "idle", tab: "a1" }] });
  world.exec = (cmd, args) => (cmd === "sh" ? new Promise((done) => execFile(cmd, args, (e, stdout, stderr) => done({ code: e?.code ?? 0, stdout, stderr }))) : { code: 0, stdout: "", stderr: "" });
  const wait = async (ready) => { for (let i = 0; i < 100 && !ready(); i += 1) await new Promise((r) => setTimeout(r, 20)); };
  put("checkpoints/t1.json", { prompt: "Add \u00e9 retries\nnow", at: 5 });
  put("park/a.json", { goal: "g", state: "s", next: "Add the timeout test", at: 9 });
  const view = await open("focus");
  await wait(() => world.shared["focus.spaces"].a.park);
  assert.equal(world.shared["focus.spaces"].a.next, "Add the timeout test");
  assert.equal(world.shared["focus.agents"].t1.prompt, "Add \u00e9 retries\nnow");
  put("briefs/a.json", { status: "ok", headline: "Waiting for you", at: 10, items: [] });
  view.summarize("a", "leave", []);
  await wait(() => world.shared["focus.jobs"][0].done);
  assert.deepEqual([world.shared["focus.jobs"][0].ok, world.shared["focus.briefs"].a.headline], [true, "Waiting for you"]);
});
