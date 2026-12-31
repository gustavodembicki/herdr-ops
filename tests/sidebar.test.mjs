// The Operations list as it is drawn: the fixed row on top, a row per group, and what
// stays when a group is collapsed. The pure rules are in tests/groups.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { world, reset, open, drawn } from "./fake-herdr.mjs";

const space = (id, active = false) => ({ id, name: `Space ${id}`, folder: "/home/me/x", machine: null, active, status: "idle", tabs: [{ id: `${id}1`, name: "1", active: true }] });
const TAGS = { a: "card", b: "card", c: "review", d: "poc" };

async function sidebar({ at = "a", ui = {}, features = {}, pinned = [], ids = Object.keys(TAGS), width = 268, query = "" } = {}) {
  localStorage.data = {};
  reset({ spaces: ids.map((id) => space(id, id === at)), layout: { id: "root", children: [{ id: "sidebar", size: { px: width } }] } });
  world.shared = { "ops.config": { features }, "ops.ui": { group: "tag", ...ui }, "space.pinned": pinned,
    "focus.spaces": Object.fromEntries(Object.entries(TAGS).map(([id, tag]) => [id, { monitored: false, prio: "", tag }])) };
  const view = await open("operations");
  view.query = query;
  return { view, ...look(view) };
}
const look = (view) => {
  const out = drawn(view);
  // The list in reading order: "tag:card" for a group's row, "a" for a space.
  const list = out.ids.filter((id) => /^op-(g-|[a-d]$)/.test(id)).map((id) => id.replace(/^op-(g-)?/, ""));
  return { ...out, list, lit: out.lit.map((id) => id.replace(/^op-(g-)?/, "")), title: out.text.match(/^Spaces · \d+$/m)?.[0] };
};
const TOOLS = ["op-collapse", "op-groups", "op-new"];

test("the buttons are in a row of their own, before every group", async () => {
  for (const bar of [false, true]) {
    const { ids, title, list } = await sidebar({ ui: { bar } });
    assert.equal(title, "Spaces · 4");
    assert.deepEqual(list, ["tag:card", "a", "b", "tag:review", "c", "tag:poc", "d"]);
    for (const tool of TOOLS) assert.ok(ids.indexOf(tool) < ids.indexOf("op-g-tag:card"), tool);
  }
});

test("the title counts the spaces listed: the matches while filtering, and none in an empty workspace", async () => {
  assert.equal((await sidebar({ ui: { bar: true }, query: "space c" })).title, "Spaces · 1");
  assert.equal((await sidebar({ ids: [] })).title, "Spaces · 0");
});

test("the flat list has the title and no group rows", async () => {
  const { title, list } = await sidebar({ ui: { group: "none", collapsed: { all: true } } });
  assert.equal(title, "Spaces · 4");
  assert.deepEqual(list, ["a", "b", "c", "d"]);
});

test("collapsing the group you are in hides all its spaces and highlights its row", async () => {
  const { view, clicks, lit } = await sidebar();
  assert.deepEqual(lit, ["a"]);
  clicks["op-g-tag:card"]({});
  const shut = look(view);
  assert.deepEqual(shut.list, ["tag:card", "tag:review", "c", "tag:poc", "d"]);
  assert.deepEqual(shut.lit, ["tag:card"]);
  shut.clicks["op-g-tag:card"]({});
  assert.deepEqual(look(view).list, ["tag:card", "a", "b", "tag:review", "c", "tag:poc", "d"]);
  assert.deepEqual(look(view).lit, ["a"]);
});

test("going to a space in a collapsed group, or adding one there, moves the highlight and leaves it collapsed", async () => {
  const all = { "tag:card": true, "tag:review": true, "tag:poc": true };
  const { view, list, lit } = await sidebar({ ui: { collapsed: all } });
  const scrolled = [];
  view.scroll = { scroll_to_item: (i) => scrolled.push(i) };
  assert.deepEqual([list, lit], [["tag:card", "tag:review", "tag:poc"], ["tag:card"]]);
  world.spaces = world.spaces.map((s) => ({ ...s, active: s.id === "c" }));
  assert.deepEqual(look(view).lit, ["tag:review"]);
  world.spaces = [...world.spaces.filter((s) => s.id !== "d").map((s) => ({ ...s, active: false })), space("d", true)];
  assert.deepEqual([look(view).list, look(view).lit], [["tag:card", "tag:review", "tag:poc"], ["tag:poc"]]);
  // Card, line, Review, line, PoC: the list scrolls to the group's row.
  assert.deepEqual(scrolled, [2, 4]);
  assert.deepEqual(world.shared["ops.ui"].collapsed, all);
});

test("without the focus feature, no group repeats the title", async () => {
  const off = { features: { focus: false }, ui: { group: "section", collapsed: { "sec:unmonitored": true } } };
  const alone = await sidebar(off);
  assert.deepEqual(alone.list, ["a", "b", "c", "d"]);
  const two = await sidebar({ ...off, pinned: ["b"] });
  assert.deepEqual(two.list, ["sec:pinned", "b", "sec:unmonitored"]);
  assert.match(two.text, /^Not pinned$/m);
  assert.doesNotMatch(two.text, /^Spaces$/m);
});

test("the narrow rail has no title or group rows, and shows every space", async () => {
  const { title, list } = await sidebar({ width: 44, ui: { collapsed: { "tag:card": true } } });
  assert.equal(title, undefined);
  assert.deepEqual(list, ["a", "b", "c", "d"]);
});
