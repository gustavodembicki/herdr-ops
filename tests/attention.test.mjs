import test from "node:test";
import assert from "node:assert/strict";
import { track, pending, dismiss } from "../mods/ops-status/attention.js";

const agent = (status, over = {}) => ({ address: "t1", space: "a", status, ...over });
// Runs a list of [status, shown space] ticks for one agent, a second apart.
const run = (ticks, state = {}) => ticks.reduce((st, [status, shown], i) => track(st, status ? [agent(status)] : [], shown, 1000 * (i + 1)), state);
const kinds = (state) => pending(state).map((p) => [p.address, p.kind]);

test("an agent that asks or finishes out of sight waits for the person, since when it did", () => {
  assert.deepEqual(pending(run([["working", "b"], ["blocked", "b"], ["blocked", "b"]])), [{ address: "t1", kind: "blocked", at: 2000 }]);
  assert.deepEqual(pending(run([["working", "b"], ["done", "b"]])), [{ address: "t1", kind: "done", at: 2000 }]);
});

test("looking at it is not an answer: done turning idle stays, with its time", () => {
  assert.deepEqual(pending(run([["working", "b"], ["done", "b"], ["idle", "a"], ["idle", "b"]])), [{ address: "t1", kind: "done", at: 2000 }]);
});

test("one that finishes while watched waits only once its space is left unanswered", () => {
  assert.deepEqual(kinds(run([["working", "a"], ["idle", "a"]])), []);
  assert.deepEqual(kinds(run([["working", "a"], ["idle", "a"], ["idle", "b"]])), [["t1", "done"]]);
  assert.deepEqual(kinds(run([["working", "a"], ["idle", "a"], ["working", "a"], ["working", "b"]])), []);
});

test("working again clears it, and so does refusing the question in front of it", () => {
  assert.deepEqual(kinds(run([["blocked", "b"], ["working", "b"]])), []);
  assert.deepEqual(kinds(run([["blocked", "a"], ["idle", "a"], ["idle", "b"]])), []);
});

test("an agent already idle when first seen is not waiting", () => {
  assert.deepEqual(kinds(run([["idle", "b"], ["idle", "b"]])), []);
});

test("dismissed stays out until the agent's next turn", () => {
  const gone = dismiss(run([["working", "b"], ["blocked", "b"]]), "t1");
  assert.deepEqual(kinds(gone), []);
  assert.deepEqual(kinds(run([["blocked", "b"]], gone)), []);
  assert.deepEqual(kinds(run([["working", "b"], ["done", "b"]], gone)), [["t1", "done"]]);
});

test("an agent that ended leaves, but not on a short gap in the list", () => {
  const waiting = run([["working", "b"], ["done", "b"]]);
  assert.deepEqual(kinds(run([[null, "b"], [null, "b"], ["idle", "b"]], waiting)), [["t1", "done"]]);
  assert.deepEqual(run(Array(5).fill([null, "b"]), waiting), {});
});

test("blocked comes first, then whoever waits the longest", () => {
  const at = (address, status, now, st) => track(st, [...Object.keys(st).map((k) => agent(st[k].s, { address: k })), agent(status, { address })], "b", now);
  let st = at("d1", "done", 1, {});
  st = at("b1", "blocked", 2, st);
  st = at("d2", "done", 3, st);
  st = at("b2", "blocked", 4, st);
  assert.deepEqual(kinds(st).map(([a]) => a), ["b1", "b2", "d1", "d2"]);
});

test("nothing changed gives back the same state, so nothing is saved", () => {
  const st = run([["working", "b"], ["done", "b"]]);
  assert.equal(track(st, [agent("done")], "b", 9000), st);
});
