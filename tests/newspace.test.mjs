import test from "node:test";
import assert from "node:assert/strict";
import { cardId, shortName, spacesWith, failure, linked, unlinked, renames } from "../mods/new-space/newspace.js";
import { resolve } from "../mods/pull-requests/owners.js";

test("cardId reads a link, an id or an m-ID, and nothing else", () => {
  for (const text of [
    "12345678901", " m-12345678901 ", "[m-12345678901]", "M-12345678901",
    "https://example.monday.com/boards/1234567890/pulses/12345678901",
    "https://example.monday.com/boards/1234567890/views/98765432/pulses/12345678901?term=x#y",
  ]) assert.equal(cardId(text), "12345678901", text);
  for (const text of ["", "abc", "123", "https://example.monday.com/boards/1234567890", "fix 12345678901 now", null]) assert.equal(cardId(text), null, String(text));
});

test("shortName drops the area prefix and fits the limit without cutting a word", () => {
  assert.equal(shortName("[WEB] Move the rule"), "Move the rule");
  assert.equal(shortName("[Area] - Adapt Harbor"), "Adapt Harbor");
  assert.equal(shortName("search-page reworked: two UI elements for Mobile platforms"), "search-page reworked: two UI");
  assert.equal(shortName("[WEB] Move UI app tab preferences from Storefronts to UI"), "Move UI app tab preferences");
  assert.equal(shortName("x".repeat(40)), "x".repeat(32));
  assert.equal(shortName("[WEB]"), "[WEB]");
});

test("spacesWith finds the open spaces of a card, linked here or learned from PRs", () => {
  const spaces = [{ id: "a", name: "A" }, { id: "b", name: "B" }, { id: "c", name: "C" }];
  const found = spacesWith("123456789", spaces, { a: { card: "123456789" }, gone: { card: "123456789" } }, { b: "m-123456789", c: "m-999999999" });
  assert.deepEqual(found.map((s) => s.id), ["a", "b"]);
  assert.deepEqual(spacesWith(null, spaces, { a: {} }, {}), []);
});

test("failure says what went wrong in words the person can act on", () => {
  assert.match(failure({ stderr: "\nError: No card 1 found (it may not exist or you lack access)." }), /not found/i);
  assert.match(failure({ stderr: "Error: Not logged in. Run `monday login`." }), /monday login/);
  assert.match(failure({ thrown: "`herdr.exec`: monday took longer than 15 s and was stopped" }), /too long/i);
  assert.match(failure({ thrown: "No such file or directory (os error 2)" }), /not installed/i);
  assert.equal(failure({ stderr: "\nError: Something new\nmore" }), "Something new");
  assert.ok(failure({}).length > 0);
});

const pr = (id, card, head) => ({ ids: [id], prs: [{ id, title: `[${card}] feat: x`, head }] });
const space = (id, branches = []) => ({ id, name: id, branches });

test("a PR of the card goes to the space made from it, before any branch is checked out", () => {
  const own = linked(null, "new", "123456789");
  assert.deepEqual(resolve([pr("p1", "m-123456789", "feature")], [space("new"), space("other")], own).owner, { p1: "new" });
});

test("with two spaces on one card only the branch decides", () => {
  const own = linked(linked({ owner: {}, cards: { keep: "m-1" }, had: {}, notes: {}, names: {} }, "one", "123456789"), "two", "123456789");
  assert.equal(own.cards.keep, "m-1");
  const spaces = [space("one"), space("two", ["feature"])];
  assert.deepEqual(resolve([pr("p1", "m-123456789", "elsewhere")], spaces, own).owner, {});
  assert.deepEqual(resolve([pr("p1", "m-123456789", "feature")], spaces, own).owner, { p1: "two" });
});

test("linking another card to a space replaces the first, and its PRs follow", () => {
  const own = linked(linked(null, "one", "123456789"), "one", "987654321");
  assert.deepEqual(own.cards, { one: "m-987654321" });
  assert.deepEqual(resolve([pr("p1", "m-987654321", "x"), pr("p2", "m-123456789", "x")], [space("one")], own).owner, { p1: "one" });
});

test("unlinking forgets only that space's card", () => {
  const own = unlinked(linked(linked(null, "one", "123456789"), "two", "987654321"), "one");
  assert.deepEqual(own.cards, { two: "m-987654321" });
  assert.deepEqual(unlinked(null, "one").cards, {});
});

test("a rename is offered only when the space is not already named as the card", () => {
  assert.equal(renames("[WEB] Move", "[WEB] Move"), false);
  assert.equal(renames(" [WEB] Move ", "[WEB] Move"), false);
  assert.equal(renames("web", "[WEB] Move"), true);
  assert.equal(renames("web", null), false);
});
