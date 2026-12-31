import test from "node:test";
import assert from "node:assert/strict";
import { ALL, read, homeOf, visible, sync, go, step, add, rename, remove, assign } from "../mods/ops-status/workspaces.js";

const HB = { id: "hb", name: "Harbor", color: "#22817a" };
const ME = { id: "me", name: "Personal", color: "#7a68d8" };
const state = (over = {}) => ({ list: [HB, ME], active: "hb", last: {}, of: { a: "hb", b: "hb", c: "me", d: "me" }, ...over });
const spaces = ["a", "b", "c", "d"];

test("read always gives at least one workspace and a valid active one", () => {
  assert.equal(read(undefined).list.length, 1);
  assert.equal(read(undefined).active, read(undefined).list[0].id);
  assert.equal(read(state({ active: "gone" })).active, "hb");
  assert.equal(read(state({ active: ALL })).active, ALL);
  assert.deepEqual(read({ ...state(), list: [HB, { ...HB }, { id: "", name: "x" }, { id: "y", name: " " }, null] }).list, [HB]);
});

test("only the active workspace's spaces are visible; All shows every one", () => {
  assert.deepEqual(visible(state(), spaces), ["a", "b"]);
  assert.deepEqual(visible(state({ active: ALL }), spaces), spaces);
});

test("a space of a workspace that no longer exists falls in the first one", () => {
  assert.equal(homeOf(state({ of: { a: "gone" } }), "a"), "hb");
});

test("going to a workspace returns to the space last used there", () => {
  assert.deepEqual([go(state({ last: { me: "d" } }), "me", spaces)].map((r) => [r.state.active, r.select]), [["me", "d"]]);
});

test("without a last space, or with one closed or moved away, it goes to the first there", () => {
  assert.equal(go(state(), "me", spaces).select, "c");
  assert.equal(go(state({ last: { me: "d" } }), "me", ["a", "b", "c"]).select, "c");
  assert.equal(go(state({ last: { me: "a" } }), "me", spaces).select, "c");
});

test("an empty workspace and All select nothing", () => {
  assert.deepEqual([go(state({ of: {} }), "me", spaces)].map((r) => [r.state.active, r.select]), [["me", null]]);
  assert.deepEqual([go(state(), ALL, spaces)].map((r) => [r.state.active, r.select]), [[ALL, null]]);
});

test("showing a space of another workspace switches to it, and is remembered", () => {
  const next = sync(state(), spaces, "c", "a");
  assert.equal(next.active, "me");
  assert.equal(next.last.me, "c");
  assert.equal(sync(state({ active: ALL }), spaces, "c", "a").active, ALL);
});

test("an empty workspace stays chosen while the shown space does not change", () => {
  const empty = state({ list: [HB, ME, { id: "x", name: "X", color: "#3f73c4" }], active: "x", last: { hb: "a" } });
  assert.equal(sync(empty, spaces, "a", "a"), empty);
});

test("a new space is born in the active workspace, or where the person was under All", () => {
  assert.equal(sync(state({ active: "me" }), [...spaces, "n"], "n", "c").of.n, "me");
  assert.equal(sync(state({ active: ALL }), [...spaces, "n"], "n", "c").of.n, "me");
  assert.equal(sync(state(), [...spaces, "n"], "a", "a").of.n, "hb");
});

test("moving the shown space takes the view along; moving another does not", () => {
  assert.equal(assign(state(), "a", "me", "a").active, "me");
  assert.equal(assign(state(), "b", "me", "a").active, "hb");
  assert.equal(assign(state(), "b", "me", "a").of.b, "me");
  assert.equal(assign(state({ active: ALL }), "a", "me", "a").active, ALL);
});

test("add makes a unique one and goes there; blank names are refused", () => {
  const next = add(state(), "  Harbor ");
  assert.equal(next.list.length, 3);
  assert.equal(new Set(next.list.map((w) => w.id)).size, 3);
  assert.equal(next.active, next.list[2].id);
  assert.equal(add(state(), "  "), null);
});

test("rename keeps the id and the spaces; blank is refused", () => {
  const next = rename(state(), "me", " Home ");
  assert.deepEqual(next.list.map((w) => [w.id, w.name]), [["hb", "Harbor"], ["me", "Home"]]);
  assert.deepEqual(next.of, state().of);
  assert.equal(rename(state(), "me", ""), null);
});

test("remove moves every space to another workspace and never the last one", () => {
  const next = remove(state({ active: "me", last: { me: "c" } }), "me");
  assert.deepEqual(next.list, [HB]);
  assert.deepEqual(next.of, { a: "hb", b: "hb", c: "hb", d: "hb" });
  assert.equal(next.active, "hb");
  assert.deepEqual(remove(state(), "hb").of, { a: "me", b: "me", c: "me", d: "me" });
  assert.equal(remove(state({ list: [HB] }), "hb"), null);
});

test("next and previous wrap inside what is visible", () => {
  assert.equal(step(["a", "b"], "b", 1), "a");
  assert.equal(step(["a", "b"], "a", -1), "b");
  assert.equal(step(["a", "b"], "z", 1), "a");
  assert.equal(step([], "a", 1), null);
});
