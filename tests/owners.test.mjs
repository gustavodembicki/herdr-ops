import test from "node:test";
import assert from "node:assert/strict";
import { resolve, move, reclaim, ownerOfUnit } from "../mods/pull-requests/owners.js";
import { titleId } from "../mods/pull-requests/config.js";

const pr = (id, title, head) => ({ id, title, head });
const unit = (...prs) => ({ ids: prs.map((p) => p.id), prs });
const space = (id, name, branches = []) => ({ id, name, branches });
const empty = () => ({ owner: {}, cards: {}, had: {}, notes: {}, names: {} });

test("titleId reads the leading card id, case-insensitively", () => {
  assert.equal(titleId("[m-123] feat: x"), "m-123");
  assert.equal(titleId("[M-9] x"), "m-9");
  assert.equal(titleId("feat: [m-1] later"), null);
  assert.equal(titleId(undefined), null);
});

test("a PR whose head branch is checked out in a space belongs to it and teaches the card id", () => {
  const u = unit(pr("A", "[m-1] feat: a", "feat/a"));
  const out = resolve([u], [space("s1", "Card one", ["feat/a"]), space("s2", "Card two", ["main"])], empty());
  assert.deepEqual(out.owner, { A: "s1" });
  assert.deepEqual(out.cards, { s1: "m-1" });
  assert.deepEqual(out.had, { s1: true });
});

test("a learned card id links PRs of the same card in other repos", () => {
  const state = { ...empty(), cards: { s1: "m-1" } };
  const u = unit(pr("B", "[m-1] chore: other repo", "feat/elsewhere"));
  const out = resolve([u], [space("s1", "Card one", ["feat/a"])], state);
  assert.deepEqual(out.owner, { B: "s1" });
});

test("no rule matching leaves the PR orphan", () => {
  const u = unit(pr("C", "fix: something", "fix/c"));
  const out = resolve([u], [space("s1", "Card one", ["feat/a"])], empty());
  assert.deepEqual(out.owner, {});
  assert.deepEqual(out.suggest, {});
});

test("an orphan whose card id matches a PR already owned by one space gets a suggestion, not an owner", () => {
  const owned = pr("A", "[m-7] feat: a", "feat/a");
  const other = pr("D", "[m-7] fix: d", "fix/d");
  const state = { ...empty(), owner: { A: "s1" } };
  const out = resolve([unit(owned), unit(other)], [space("s1", "Card one"), space("s2", "Card two")], state);
  assert.deepEqual(out.owner, { A: "s1" });
  assert.deepEqual(out.suggest, { D: "s1" });
});

test("a manual owner is sticky even when the branch rule points elsewhere", () => {
  const u = unit(pr("A", "[m-1] feat: a", "feat/a"));
  const state = { ...empty(), owner: { A: "s2" } };
  const out = resolve([u], [space("s1", "One", ["feat/a"]), space("s2", "Two")], state);
  assert.deepEqual(out.owner, { A: "s2" });
});

test("a branch checked out in two spaces is ambiguous and is not guessed", () => {
  const u = unit(pr("A", "[m-1] feat: a", "feat/a"));
  const out = resolve([u], [space("s1", "One", ["feat/a"]), space("s2", "Two", ["feat/a"])], empty());
  assert.deepEqual(out.owner, {});
  assert.deepEqual(out.cards, {});
});

test("a stack is owned as a unit: every member gets the same owner", () => {
  const base = pr("P1", "[m-2] feat: base", "feat/base");
  const top = pr("P2", "[m-2] feat: top", "feat/top");
  const out = resolve([unit(base, top)], [space("s1", "One", ["feat/top"])], empty());
  assert.deepEqual(out.owner, { P1: "s1", P2: "s1" });
});

test("owners of PRs that are no longer open are dropped, but the space remembers it had PRs", () => {
  const state = { ...empty(), owner: { GONE: "s1", A: "s1" }, had: { s1: true } };
  const out = resolve([unit(pr("A", "[m-1] a", "feat/a"))], [space("s1", "One")], state);
  assert.deepEqual(out.owner, { A: "s1" });
  assert.deepEqual(out.had, { s1: true });
});

test("PRs of a space that no longer exists become orphans with a note, and none are lost", () => {
  const state = { ...empty(), owner: { A: "dead", B: "s1" }, cards: { dead: "m-9" }, names: { dead: "Old card" } };
  const units = [unit(pr("A", "[m-9] a", "feat/a")), unit(pr("B", "[m-1] b", "feat/b"))];
  const out = resolve(units, [space("s1", "One")], state, 1000);
  assert.deepEqual(out.owner, { B: "s1" });
  assert.deepEqual(out.notes, { A: { space: "Old card", card: "m-9", at: 1000 } });
  assert.deepEqual(out.lost, ["A"]);
  const ids = units.flatMap((u) => u.ids);
  assert.deepEqual(ids.filter((id) => !out.owner[id]).sort(), ["A"]);
});

test("a dead space's learned card id does not link new PRs", () => {
  const state = { ...empty(), cards: { dead: "m-9" } };
  const out = resolve([unit(pr("N", "[m-9] new", "feat/n"))], [space("s1", "One")], state);
  assert.deepEqual(out.owner, {});
});

test("move assigns every id, clears notes and marks the space", () => {
  const state = { ...empty(), notes: { A: { space: "x", card: null, at: 1 } } };
  const out = move(state, ["A", "B"], "s2");
  assert.deepEqual(out.owner, { A: "s2", B: "s2" });
  assert.deepEqual(out.notes, {});
  assert.deepEqual(out.had, { s2: true });
});

test("reclaim orphans PRs owned by closed spaces using the cached names", () => {
  const state = { ...empty(), owner: { A: "dead", B: "s1" }, names: { dead: "Old card" }, cards: { dead: "m-9" } };
  const out = reclaim(state, new Set(["s1"]), 5);
  assert.deepEqual(out.owner, { B: "s1" });
  assert.deepEqual(out.notes, { A: { space: "Old card", card: "m-9", at: 5 } });
  assert.deepEqual(out.lost, ["A"]);
});

test("ownerOfUnit prefers the first member with a live owner", () => {
  assert.equal(ownerOfUnit({ ids: ["A", "B"] }, { B: "s1" }), "s1");
  assert.equal(ownerOfUnit({ ids: ["A"] }, {}), null);
});

test("with no tracker a title says nothing: only the branch gives an owner", () => {
  const state = { ...empty(), cards: { s1: "m-1" } };
  const lone = unit(pr("B", "[m-1] chore", "elsewhere")), mine = unit(pr("A", "[m-1] feat", "feat/a"));
  assert.deepEqual(resolve([lone, mine], [space("s1", "One", ["feat/a"])], state, 0, null).owner, { A: "s1" });
});
