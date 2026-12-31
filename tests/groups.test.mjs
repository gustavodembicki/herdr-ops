import test from "node:test";
import assert from "node:assert/strict";
import {
  BUILTIN, statusList, rankOf, colorOf, uiState, buildGroups, order,
  collapseAll, collapseKeepCritical, toggle, addStatus, moveStatus, removeStatus, dropPrio, isFolded, inSight, withoutFocus,
} from "../mods/operations/groups.js";

const ids = (list) => list.map((s) => s.id);
const sp = (id, name = id) => ({ id, name });
const ui = (over = {}) => ({ ...uiState({}), ...over });
const build = (spaces, { prio = {}, monitored = {}, pinned = [], statuses = BUILTIN, ...over } = {}) =>
  buildGroups({ spaces, prio, monitored, pinned: new Set(pinned), statuses, ui: ui(over) });
const shape = (groups) => groups.map((g) => [g.id, ids(g.spaces)]);

test("statusList falls back to the four built-in statuses, in order", () => {
  assert.deepEqual(ids(statusList(undefined)), ["critical", "high", "medium", "low"]);
  assert.deepEqual(ids(statusList("nope")), ["critical", "high", "medium", "low"]);
  assert.deepEqual(ids(statusList({})), ["critical", "high", "medium", "low"]);
});

test("statusList keeps valid stored entries, drops broken and duplicate ones, and accepts an empty list", () => {
  const raw = [
    { id: "a", name: "A", color: "#112233" },
    { id: "a", name: "again", color: "#112233" },
    { id: "", name: "no id", color: "#112233" },
    { id: "b", name: "  ", color: "#112233" },
    { id: "c", name: "C", color: "ansi4" },
    null, 7,
  ];
  assert.deepEqual(ids(statusList(raw)), ["a", "c"]);
  assert.deepEqual(statusList([]), []);
});

test("rankOf is the position in the list; unknown and blank mean no label, after every status", () => {
  assert.equal(rankOf(BUILTIN, "critical"), 0);
  assert.equal(rankOf(BUILTIN, "low"), 3);
  assert.equal(rankOf(BUILTIN, ""), 4);
  assert.equal(rankOf(BUILTIN, "deleted-one"), 4);
  assert.equal(rankOf(BUILTIN, undefined), 4);
});

test("colorOf takes a theme token or a hex color, and falls back to muted", () => {
  const t = { ansi1: "#aa0000", muted: "#999999" };
  assert.equal(colorOf(t, "ansi1"), "#aa0000");
  assert.equal(colorOf(t, "#12ab34"), "#12ab34");
  assert.equal(colorOf(t, "ansi9"), "#999999");
});

test("uiState defaults to Section, Critical to Low, Pinned on top, bar closed, nothing collapsed", () => {
  assert.deepEqual(uiState(undefined), { group: "section", sort: "desc", pinTop: true, bar: false, collapsed: {} });
  assert.deepEqual(uiState({ group: "bogus", sort: 3, pinTop: false, bar: true, collapsed: { a: true, b: "x" } }),
    { group: "section", sort: "desc", pinTop: false, bar: true, collapsed: { a: true } });
});

test("section view: Pinned, Monitored, Unmonitored, each from most to least critical, ties in model order", () => {
  const spaces = [sp("a"), sp("b"), sp("c"), sp("d"), sp("e"), sp("f"), sp("g")];
  const out = build(spaces, {
    pinned: ["a", "b"],
    monitored: { c: true, d: true, e: true },
    prio: { a: "low", b: "high", c: "medium", d: "critical", e: "medium", f: "low", g: "critical" },
  });
  assert.deepEqual(shape(out), [["sec:pinned", ["b", "a"]], ["sec:monitored", ["d", "c", "e"]], ["sec:unmonitored", ["g", "f"]]]);
  assert.deepEqual(out.map((g) => g.name), ["Pinned", "Monitored", "Unmonitored"]);
});

test("with no labels at all the section view keeps the model order, as before", () => {
  const spaces = [sp("a"), sp("b"), sp("c"), sp("d")];
  const out = build(spaces, { pinned: ["c"], monitored: { b: true } });
  assert.deepEqual(shape(out), [["sec:pinned", ["c"]], ["sec:monitored", ["b"]], ["sec:unmonitored", ["a", "d"]]]);
});

test("empty groups are left out", () => {
  assert.deepEqual(shape(build([sp("a")])), [["sec:unmonitored", ["a"]]]);
  assert.deepEqual(build([]), []);
});

test("sort asc puts the least critical first and no label before every status", () => {
  const spaces = [sp("a", "Zed"), sp("b", "Bee"), sp("c", "Cat"), sp("d", "Ant")];
  const prio = { a: "critical", b: "low", c: "", d: "high" };
  assert.deepEqual(shape(build(spaces, { prio, sort: "asc" })), [["sec:unmonitored", ["c", "b", "d", "a"]]]);
});

test("sort is only the criticality level: a saved name sort falls back to Critical to Low", () => {
  assert.equal(uiState({ sort: "name" }).sort, "desc");
  assert.equal(uiState({ sort: "asc" }).sort, "asc");
});

test("criticality view: one group per status in order, no label last, Pinned on top and out of the others", () => {
  const spaces = [sp("a"), sp("b"), sp("c"), sp("d"), sp("e")];
  const out = build(spaces, { group: "criticality", pinned: ["a"], prio: { a: "critical", b: "low", c: "critical", d: "", e: "medium" } });
  assert.deepEqual(shape(out), [["sec:pinned", ["a"]], ["st:critical", ["c"]], ["st:medium", ["e"]], ["st:low", ["b"]], ["st:", ["d"]]]);
  assert.deepEqual(out.map((g) => g.name), ["Pinned", "Critical", "Medium", "Low", "No label"]);
  assert.equal(out[1].status, "critical");
  assert.equal(out[4].status, "");
});

test("criticality view with asc reverses the groups; pinTop off leaves pinned spaces in their status group", () => {
  const spaces = [sp("a"), sp("b"), sp("c")];
  const prio = { a: "critical", b: "low", c: "" };
  const off = build(spaces, { group: "criticality", sort: "asc", pinTop: false, pinned: ["a"], prio });
  assert.deepEqual(shape(off), [["st:", ["c"]], ["st:low", ["b"]], ["st:critical", ["a"]]]);
});

test("flat view is a single group named Operations", () => {
  const out = build([sp("a"), sp("b")], { group: "none", prio: { b: "high" } });
  assert.deepEqual(shape(out), [["all", ["b", "a"]]]);
  assert.equal(out[0].name, "Operations");
});

test("a custom status takes its place in the scale; a deleted status counts as no label", () => {
  const list = [...BUILTIN];
  list.splice(1, 0, { id: "review", name: "Waiting review", color: "#8b7cf6" });
  const spaces = [sp("a"), sp("b"), sp("c"), sp("d")];
  const out = build(spaces, { statuses: list, prio: { a: "high", b: "review", c: "critical", d: "gone" } });
  assert.deepEqual(shape(out), [["sec:unmonitored", ["c", "b", "a", "d"]]]);
  const grouped = build(spaces, { statuses: list, group: "criticality", prio: { a: "high", b: "review", c: "critical", d: "gone" } });
  assert.deepEqual(grouped.map((g) => g.id), ["st:critical", "st:review", "st:high", "st:"]);
});

test("order lists every space as the groups show them", () => {
  const out = build([sp("a"), sp("b"), sp("c")], { pinned: ["c"], monitored: { b: true } });
  assert.deepEqual(order(out), ["c", "b", "a"]);
});

test("collapseAll and toggle work on whatever groups exist, including ones added later", () => {
  const groups = build([sp("a"), sp("b")], { monitored: { b: true } });
  assert.deepEqual(collapseAll(groups, true), { "sec:monitored": true, "sec:unmonitored": true });
  assert.deepEqual(collapseAll(groups, false), { "sec:monitored": false, "sec:unmonitored": false });
  assert.deepEqual(toggle({ x: true }, "x"), { x: false });
  assert.deepEqual(toggle({}, "x"), { x: true });
  const more = [...groups, { id: "sec:archived", name: "Archived", spaces: [sp("z")] }];
  assert.equal(collapseAll(more, true)["sec:archived"], true);
});

test("collapseKeepCritical leaves open only the groups holding the most critical space", () => {
  const spaces = [sp("a"), sp("b"), sp("c")];
  const prio = { a: "high", b: "medium", c: "high" };
  const groups = build(spaces, { prio, monitored: { a: true, b: true } });
  assert.deepEqual(collapseKeepCritical(groups, BUILTIN, prio), { "sec:monitored": false, "sec:unmonitored": false });
  const split = build(spaces, { prio, monitored: { a: true, b: true, c: false }, group: "criticality" });
  assert.deepEqual(collapseKeepCritical(split, BUILTIN, prio), { "st:high": false, "st:medium": true });
});

test("addStatus appends below the others with a unique id and a trimmed name", () => {
  const one = addStatus(BUILTIN, "  Waiting review  ", "#8b7cf6");
  assert.deepEqual(ids(one), ["critical", "high", "medium", "low", "waiting-review"]);
  assert.equal(one[4].name, "Waiting review");
  assert.equal(one[4].color, "#8b7cf6");
  assert.equal(addStatus(one, "Waiting review", "#8b7cf6")[5].id, "waiting-review-2");
  assert.equal(addStatus(BUILTIN, "   ", "#8b7cf6"), null);
  assert.equal(addStatus(BUILTIN, "x", "not a color")[4].color, "muted");
  assert.equal(addStatus(BUILTIN, "ÁÉ", "#8b7cf6")[4].id.length > 0, true);
  assert.equal(addStatus(BUILTIN, "n".repeat(60), "#8b7cf6")[4].name.length, 24);
});

test("moveStatus swaps with a neighbour and stops at the ends; removeStatus drops one", () => {
  assert.deepEqual(ids(moveStatus(BUILTIN, 1, -1)), ["high", "critical", "medium", "low"]);
  assert.deepEqual(ids(moveStatus(BUILTIN, 1, 1)), ["critical", "medium", "high", "low"]);
  assert.deepEqual(ids(moveStatus(BUILTIN, 0, -1)), ["critical", "high", "medium", "low"]);
  assert.deepEqual(ids(moveStatus(BUILTIN, 3, 1)), ["critical", "high", "medium", "low"]);
  assert.deepEqual(ids(removeStatus(BUILTIN, "high")), ["critical", "medium", "low"]);
  assert.deepEqual(ids(BUILTIN), ["critical", "high", "medium", "low"]);
});

test("dropPrio sends spaces whose status is gone back to no label and touches nothing else", () => {
  const recs = {
    a: { monitored: true, prio: "high", next: "x" },
    b: { monitored: false, prio: "review", next: "" },
    c: { monitored: true, prio: "", next: "" },
    d: null,
  };
  const out = dropPrio(recs, ["critical", "high"]);
  assert.deepEqual(out, {
    a: { monitored: true, prio: "high", next: "x" },
    b: { monitored: false, prio: "", next: "" },
    c: { monitored: true, prio: "", next: "" },
    d: null,
  });
  assert.equal(recs.b.prio, "review");
});

test("the flat list has no label to unfold, so it never folds and Collapse leaves it alone", () => {
  const flat = build([sp("a"), sp("b")], { group: "none", prio: { a: "high" } });
  assert.deepEqual(collapseAll(flat, true), {});
  assert.deepEqual(collapseKeepCritical(flat, BUILTIN, { a: "high" }), {});
  assert.equal(isFolded({ all: true }, flat[0]), false);
});

test("isFolded is true only for a group that was folded", () => {
  const [g] = build([sp("a")]);
  assert.equal(isFolded({}, g), false);
  assert.equal(isFolded({ [g.id]: false }, g), false);
  assert.equal(isFolded({ [g.id]: true }, g), true);
});

test("collapseKeepCritical looks only at groups that can fold", () => {
  const groups = [...build([sp("a")], { prio: { a: "low" }, monitored: { a: true } }), { id: "all", name: "Operations", spaces: [sp("z")] }];
  assert.deepEqual(collapseKeepCritical(groups, BUILTIN, { a: "low", z: "critical" }), { "sec:monitored": false });
});

test("tag view: one group per tag in the fixed order, No tag last, by priority inside", () => {
  const spaces = [sp("a"), sp("b"), sp("c"), sp("d"), sp("e")];
  const tags = { a: "poc", b: "card", c: "card", e: "deleted-tag" };
  const make = (over) => buildGroups({ spaces, prio: { c: "critical", b: "low" }, monitored: {}, pinned: new Set(["d"]), statuses: BUILTIN, tags, ui: ui({ group: "tag", ...over }) });
  assert.deepEqual(shape(make({})), [["sec:pinned", ["d"]], ["tag:card", ["c", "b"]], ["tag:poc", ["a"]], ["tag:", ["e"]]]);
  assert.deepEqual(shape(make({ pinTop: false, sort: "asc" })), [["tag:card", ["b", "c"]], ["tag:poc", ["a"]], ["tag:", ["d", "e"]]]);
});

test("uiState keeps the tag view", () => {
  assert.equal(uiState({ group: "tag" }).group, "tag");
});

test("a folded group lists only the space you are in; an open one, and the flat list, list them all", () => {
  const g = { id: "tag:card", spaces: [sp("a"), { ...sp("b"), active: true }] };
  assert.deepEqual(ids(inSight({ "tag:card": true }, g)), ["b"]);
  assert.deepEqual(ids(inSight({}, g)), ["a", "b"]);
  assert.deepEqual(ids(inSight({ "tag:card": true }, { ...g, spaces: [sp("a")] })), []);
  assert.deepEqual(ids(inSight({ all: true }, { ...g, id: "all" })), ["a", "b"]);
});

test("without Focus, the spaces that are not pinned need no row when they are the only group", () => {
  const alone = withoutFocus(build([sp("a")]));
  assert.deepEqual(alone.map((g) => [g.id, g.bare]), [["sec:unmonitored", true]]);
  assert.equal(isFolded({ "sec:unmonitored": true }, alone[0]), false);
  const two = withoutFocus(build([sp("a"), sp("b")], { pinned: ["b"] }));
  assert.deepEqual(two.map((g) => g.name), ["Pinned", "Not pinned"]);
  assert.equal(isFolded({ "sec:unmonitored": true }, two[1]), true);
});
