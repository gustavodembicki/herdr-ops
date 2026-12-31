// What the pull request panel offers, asks and says, drawn from the real mod.
import test from "node:test";
import assert from "node:assert/strict";
import { world, reset, open, drawn, settle, cx } from "./fake-herdr.mjs";
import { readConfig } from "../shared/config.js";

const AGENTS = { prRebaseAgent: true, prReviewAgent: true, prValidateAgent: true };
const thread = (login, type) => ({ isResolved: false, comments: { nodes: [{ author: { login, __typename: type } }] } });
const AI = thread("devin-ai", "Bot"), PERSON = thread("robin", "User");
const pr = (over = {}) => ({ id: "P1", number: 7, title: "Fix it", url: "https://github.com/o/r/pull/7", state: "OPEN", isDraft: false, headRefName: "fix", baseRefName: "main", author: { login: "me" },
  headRepository: { nameWithOwner: "o/r" }, repository: { nameWithOwner: "o/r", squashMergeAllowed: true }, mergeable: "MERGEABLE", reviewDecision: "APPROVED",
  commits: { totalCount: 2, nodes: [] }, reviews: { nodes: [] }, reviewThreads: { nodes: [] }, ...over });
const commits = (totalCount, nodes = []) => ({ totalCount, nodes });
const FAILED = [{ commit: { statusCheckRollup: { state: "FAILURE", contexts: { nodes: [{ __typename: "CheckRun", conclusion: "FAILURE", checkSuite: { workflowRun: { databaseId: 99 } } }] } } } }];

async function panel(prs, { single, features = AGENTS, owner = { P1: "a" }, scope = "all", own = {}, fail = false } = {}) {
  localStorage.data = { scope };
  const config = { features, projectsDir: "/p", ai: { pullRequests: single === undefined ? {} : { singleCommit: single } } };
  reset({ files: { "/app/config.json": JSON.stringify(config) },
    spaces: [{ id: "a", name: "Space a", active: true, tabs: [] }, { id: "b", name: "Space b", active: false, tabs: [] }],
    exec: (cmd, args) => {
      if (cmd === "sh") return { code: 0, stdout: "/p/r", stderr: "" };
      if (cmd === "gh" && args[0] !== "api") return fail ? { code: 1, stdout: "", stderr: "no access" } : { code: 0, stdout: "", stderr: "" };
      return cmd === "gh" ? { code: 0, stdout: JSON.stringify([{ data: { search: { nodes: prs } } }]), stderr: "" } : null;
    } });
  world.shared = { "ops.config": config, "pr.own": { owner, ...own } };
  const view = await open("pull-requests");
  const see = () => drawn(view);
  const click = async (id) => { const f = see().clicks[id]; assert.ok(f, `${id} is not there to click`); f(null, cx); await settle(); return see(); };
  return { view, see, click, expand: () => { view.expanded.add("P1"); return see(); } };
}
const lines = (d) => d.text.split("\n");
const ghRuns = () => world.execs.filter(([cmd, args]) => cmd === "gh" && args[0] !== "api").map(([, args]) => args.slice(0, 2).join(" "));
const started = () => world.ran.filter(([name]) => name === "tab.new").map(([, a]) => a);

test("one commit per pull request is optional unless config.json asks for it", () => {
  assert.equal(readConfig({}).ai.pullRequests.singleCommit, false);
  assert.equal(readConfig({ ai: { pullRequests: { singleCommit: "yes" } } }).ai.pullRequests.singleCommit, false);
  assert.equal(readConfig({ ai: { pullRequests: { singleCommit: true } } }).ai.pullRequests.singleCommit, true);
});

test("Fix conflicts shows only with conflicts, and Rebase only with several commits and no conflict", async () => {
  for (const single of [false, true]) {
    for (const [name, over, fix, rebase] of [
      ["conflict, 1 commit", { mergeable: "CONFLICTING", commits: commits(1) }, true, false],
      ["conflict, 2 commits", { mergeable: "CONFLICTING" }, true, false],
      ["2 commits", {}, false, true],
      ["1 commit", { commits: commits(1) }, false, false],
      ["unknown count", { commits: null }, false, false],
    ]) {
      const text = lines((await panel([pr(over)], { single })).expand());
      assert.deepEqual([text.includes("Fix conflicts"), text.includes("Rebase")], [fix, rebase], `${name}, single ${single}`);
    }
  }
});

test("optional: Rebase stays out of the row, and Merge is offered with several commits", async () => {
  const p = await panel([pr()]);
  assert.ok(lines(p.see()).includes("Merge"));
  assert.ok(!lines(p.see()).includes("Rebase"));
  assert.ok(lines(await p.click("more-row:P1")).includes("Rebase"));
  assert.ok(!(await panel([pr({ reviewDecision: "REVIEW_REQUIRED" })])).see().ids.includes("cta-P1"));
});

test("mandatory: Rebase is the main action and Merge waits for one commit", async () => {
  const many = await panel([pr()], { single: true });
  assert.ok(lines(many.see()).includes("Rebase"));
  assert.ok(!lines(many.expand()).includes("Merge"));
  assert.ok(!lines(await many.click("more-row:P1")).includes("Merge"));
  assert.ok(lines((await panel([pr({ commits: commits(1) })], { single: true })).see()).includes("Merge"));
  const noAgent = await panel([pr()], { single: true, features: {} });
  assert.ok(lines(noAgent.see()).includes("Merge"), "without the rebase agent, Merge must not be lost");
});

test("agents are told to squash only when it is mandatory, or when Rebase is what was asked", async () => {
  const prompt = async (over, action, single) => {
    const p = await panel([pr(over)], { single });
    p.expand();
    await p.click(`act-${action}-P1`); await p.click("yes-P1");
    assert.equal(started().length, 1);
    return started()[0].argv.at(-1);
  };
  const conflict = { mergeable: "CONFLICTING" }, ai = { reviewThreads: { nodes: [AI] } };
  assert.match(await prompt(conflict, "rebase", true), /exactly ONE commit.*git reset --soft/);
  assert.match(await prompt({}, "rebase", false), /exactly ONE commit.*git reset --soft/);
  const kept = await prompt(conflict, "rebase", false);
  assert.doesNotMatch(kept, /ONE commit|reset --soft|squash:/);
  assert.match(kept, /never squash.*above 2, do not push/);
  assert.match(await prompt(ai, "review", true), /exactly ONE commit.*--force-with-lease/);
  const review = await prompt(ai, "review", false);
  assert.doesNotMatch(review, /ONE commit|--force|git commit --amend --no-edit/);
  assert.match(review, /new commit.*git push origin HEAD:fix/);
});

test("the opened row runs every action", async () => {
  const busy = pr({ mergeable: "CONFLICTING", commits: commits(2, FAILED), reviewThreads: { nodes: [AI, PERSON] } });
  for (const [action, ran] of [["rebase", "tab.new"], ["rerun", "run rerun"], ["validate", "tab.new"], ["review", "tab.new"], ["merge", "pr merge"], ["close", "pr close"]]) {
    const p = await panel([busy]);
    p.expand();
    await p.click(action === "close" ? "close-P1" : `act-${action}-P1`); await p.click("yes-P1");
    assert.ok(ran === "tab.new" ? started().length === 1 : ghRuns().includes(ran), action);
  }
  const draft = await panel([pr({ isDraft: true })]);
  draft.expand();
  await draft.click("act-ready-P1"); await draft.click("yes-P1");
  assert.ok(ghRuns().includes("pr ready"));
  const p = await panel([busy]);
  assert.ok(["Branch", "Checks", "Review", "Comments", "Space"].every((x) => lines(p.expand()).includes(x)));
  await p.click("open-P1"); await p.click("copy-P1");
  assert.equal(world.opened, busy.url);
  assert.match(world.copied, /pull\/7 - Fix it/);
  const before = world.execs.length;
  await p.click("refresh-P1");
  assert.equal(world.execs.length, before + 1);
});

test("nothing runs before the second click, and Cancel stops it", async () => {
  const p = await panel([pr({ commits: commits(1) })]);
  const asked = await p.click("cta-P1");
  assert.ok(lines(asked).includes("Merge?") && !asked.ids.includes("cta-P1"));
  assert.deepEqual(ghRuns(), []);
  const back = await p.click("no-P1");
  assert.ok(back.ids.includes("cta-P1") && !back.ids.includes("yes-P1"));
  assert.deepEqual(ghRuns(), []);
  await p.click("cta-P1"); await p.click("yes-P1");
  assert.deepEqual(ghRuns(), ["pr merge"]);
});

test("the menu keeps the long lists on their own pages", async () => {
  const p = await panel([pr()]);
  const first = await p.click("more-row:P1");
  assert.ok(!lines(first).includes("Space b") && !first.text.includes("New group"));
  assert.ok(lines(await p.click("menu-to-space-P1")).includes("Space b"));
  assert.ok((await p.click("menu-back-P1")).ids.includes("menu-to-group-P1"));
  assert.ok((await p.click("menu-to-group-P1")).text.includes("New group"));
  await p.click("menu-back-P1"); await p.click("menu-to-space-P1"); await p.click("spc-P1-sp-b");
  assert.equal(world.shared["pr.own"].owner.P1, "b");
  assert.ok(!p.see().ids.includes("menu-to-space-P1"));
});

test("a message goes away by itself, and an error stays until it is closed", async (t) => {
  const { after } = cx.timer, later = [];
  cx.timer.after = (_ms, f) => { later.push(f); return { cancel() {} }; };
  t.after(() => { cx.timer.after = after; });
  const good = await panel([pr()]);
  good.view.copyLink(pr(), cx);
  assert.ok(good.see().ids.includes("toast"));
  later.splice(0).forEach((f) => f(cx));
  assert.ok(!good.see().ids.includes("toast"));
  const bad = await panel([pr({ commits: commits(1) })], { fail: true });
  await bad.click("cta-P1"); await bad.click("yes-P1");
  later.splice(0).forEach((f) => f(cx));
  assert.match(bad.see().text, /Could not merge #7: no access/);
  assert.ok(!(await bad.click("toast-close")).ids.includes("toast"));
});

test("a pull request without a space is Unassigned and can be added to one", async () => {
  const p = await panel([pr({ headRefName: "zzz" })], { owner: {} });
  assert.match(p.see().text, /Unassigned/);
  assert.doesNotMatch(p.see().text, /orphan/i);
  await p.click("add-P1"); await p.click("dd-assign:P1-b");
  assert.equal(world.shared["pr.own"].owner.P1, "b");
  assert.doesNotMatch((await panel([pr()], { scope: "orphans" })).see().text, /orphan/i);
});

test("a space whose pull requests are all finished offers to close", async () => {
  const p = await panel([], { scope: "space", owner: {}, own: { had: { a: true } } });
  assert.match(p.see().text, /All finished/);
  await p.click("card-close");
  assert.equal(world.overlays[0].mod, "space-guard");
});

test("closing a space names what is open, and moves all of it", async () => {
  reset({ spaces: [{ id: "a", name: "Space a" }, { id: "b", name: "Space b" }],
    exec: () => ({ code: 0, stdout: JSON.stringify({ data: { n0: { id: "P1", number: 7, title: "Fix it", state: "OPEN", repository: { nameWithOwner: "o/r" } } } }), stderr: "" }) });
  world.shared = { "ops.config": {}, "pr.own": { owner: { P1: "a" }, notes: {} } };
  const view = await open("space-guard", { space: "a" });
  assert.match(drawn(view).text, /1 pull request is still open/);
  assert.ok(!drawn(view).ids.includes("to-b"));
  drawn(view).clicks["move-to"](null, cx);
  drawn(view).clicks["to-b"](null, cx);
  assert.equal(world.shared["pr.own"].owner.P1, "b");
  assert.match(drawn(view).text, /Pull requests moved/);
});
