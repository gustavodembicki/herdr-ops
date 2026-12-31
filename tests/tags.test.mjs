// The person's tags: the rules (shared/tags.js), and every mod that shows them.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { world, reset, open, drawn, settle, cx } from "./fake-herdr.mjs";
import { STARTERS, SUGGESTIONS, ICONS, BUTTONS, tagList, tagOf, buttons, addTag, changeTag, removeTag, moveTag, toggleButton, dropTag, historyOn, iconOf, fromPicks } from "../shared/tags.js";
import { buildGroups, uiState } from "../mods/operations/groups.js";

const names = (list) => list.map((t) => t.name);
const TAGS = [
  { id: "bug", name: "Bug", icon: "bug", button: true, history: true },
  { id: "card", name: "Work", icon: "star", button: false, history: false },
  { id: "poc", name: "PoC", icon: "poc", button: true, history: false },
];
const space = (id, over = {}) => ({ id, name: `Space ${id}`, folder: "/home/me/x", machine: null, active: id === "a", status: "idle", tabs: [], ...over });
function start({ tags, records = {}, features = {} } = {}) {
  localStorage.data = {};
  reset({ spaces: [space("a"), space("b")], closed: false, layout: { id: "root", children: [{ id: "sidebar", size: { px: 268 } }] },
    exec: (cmd) => (cmd === "herdr-app" ? { code: 0, stdout: '{"space":"new"}', stderr: "" } : null) });
  world.shared = { "ops.config": { features }, "focus.spaces": records, ...(tags ? { "ops.tags": tags } : {}) };
}
const click = async (view, id) => { const c = drawn(view).clicks[id]; assert.ok(c, `${id} is on screen`); c({}, cx); await settle(); };

test("until someone picks, the tags are Card, Review and PoC; a saved list is cleaned", () => {
  assert.deepEqual(names(tagList(undefined)), ["Card", "Review", "PoC"]);
  assert.deepEqual(tagList([]), []);
  assert.deepEqual(tagList([{ id: "a", name: " A " }, { id: "a", name: "Again" }, { id: "", name: "x" }, null, { id: "b", name: "" }, { id: "c", name: "C", icon: "../x", button: 1 }]),
    [{ id: "a", name: "A", icon: "tag", button: false, history: false }, { id: "c", name: "C", icon: "tag", button: false, history: false }]);
});

test("a space whose tag is not in the list, such as the old Local environment, has no tag", () => {
  assert.equal(tagOf(STARTERS, "env").id, "");
  assert.equal(tagOf(STARTERS, "env").name, "No tag");
  assert.notEqual(addTag(STARTERS, "Env").id, "env");
  assert.ok(![...STARTERS, ...SUGGESTIONS].some((t) => t.name === "Local environment"));
});

test("adding: a new tag, a suggestion with its icon, or the one that already has that name", () => {
  const made = addTag(STARTERS, "  Migração  ", "move");
  assert.deepEqual(made.list.at(-1), { id: "migracao", name: "Migração", icon: "move", button: false, history: false });
  assert.equal(addTag(STARTERS, "bug").list.at(-1).icon, "bug");
  assert.equal(addTag(STARTERS, "bug").list.at(-1).name, "Bug");
  const same = addTag(STARTERS, "REVIEW");
  assert.equal(same.id, "review");
  assert.equal(same.list.length, 3);
  assert.equal(addTag(STARTERS, "  ").id, null);
  assert.equal(addTag(addTag(STARTERS, "A b").list, "A-b").id, "a-b-2");
});

test("changing the name and icon of any tag, also a starter; bad values are left out", () => {
  const list = changeTag(STARTERS, "card", { name: "Ticket", icon: "star" });
  assert.deepEqual([list[0].id, list[0].name, list[0].icon], ["card", "Ticket", "star"]);
  assert.equal(changeTag(STARTERS, "card", { name: " " })[0].name, "Card");
  assert.equal(changeTag(STARTERS, "card", { name: "review" })[0].name, "Card");
  assert.equal(changeTag(STARTERS, "card", { icon: "nope" })[0].icon, "card");
  assert.equal(STARTERS[0].name, "Card");
});

test("order, buttons and removal", () => {
  assert.deepEqual(names(moveTag(STARTERS, 0, 2)), ["Review", "PoC", "Card"]);
  assert.deepEqual(names(moveTag(STARTERS, 2, 0)), ["PoC", "Card", "Review"]);
  assert.deepEqual(names(moveTag(STARTERS, 0, 9)), ["Review", "PoC", "Card"]);
  const four = addTag(STARTERS, "Bug").list;
  assert.deepEqual(names(buttons(toggleButton(four, "bug"))), ["Card", "Review", "PoC"], "a fourth button does not fit");
  assert.deepEqual(names(buttons(toggleButton(toggleButton(four, "card"), "bug"))), ["Review", "PoC", "Bug"]);
  assert.equal(BUTTONS, 3);
  assert.deepEqual(names(removeTag(STARTERS, "review")), ["Card", "PoC"]);
  assert.deepEqual(dropTag({ a: { tag: "review", next: "n" }, b: { tag: "poc" } }, "review"), { a: { tag: "", next: "n" }, b: { tag: "poc" } });
});

test("what is picked the first time: in that order, the first three with a button", () => {
  const list = fromPicks(["bug", "Card", "docs", "PoC"]);
  assert.deepEqual(names(list), ["Bug", "Card", "Docs", "PoC"]);
  assert.deepEqual(names(buttons(list)), ["Bug", "Card", "Docs"]);
  assert.deepEqual(list.map((t) => t.history), [false, true, false, true]);
});

test("history follows the tag's switch, and the space's own choice wins", () => {
  assert.equal(historyOn(STARTERS, { tag: "card" }), true);
  assert.equal(historyOn(STARTERS, { tag: "review" }), false);
  assert.equal(historyOn(TAGS, { tag: "card" }), false);
  assert.equal(historyOn(TAGS, { tag: "bug" }), true);
  assert.equal(historyOn(TAGS, { tag: "bug", hist: false }), false);
  assert.equal(historyOn(TAGS, { hist: true }), true);
  assert.equal(historyOn(TAGS, undefined), false);
});

test("every icon has its file", () => {
  for (const icon of [...ICONS, "none"]) assert.ok(existsSync(new URL(`../${iconOf({ icon })}`, import.meta.url)), icon);
});

test("the sidebar groups in the person's order, No tag last", () => {
  const spaces = ["a", "b", "c", "d"].map((id) => ({ id }));
  const groups = buildGroups({ spaces, prio: {}, monitored: {}, pinned: new Set(), statuses: [], ui: uiState({ group: "tag" }), tagList: TAGS, tags: { a: "poc", b: "env", c: "card", d: "bug" } });
  assert.deepEqual(groups.map((g) => [g.name, g.spaces.map((s) => s.id)]), [["Bug", ["d"]], ["Work", ["c"]], ["PoC", ["a"]], ["No tag", ["b"]]]);
});

test("the sidebar, menu and Context tab show the person's names and icons", async () => {
  start({ tags: TAGS, records: { a: { tag: "card", prio: "" }, b: { tag: "env" } } });
  world.shared["ops.ui"] = { group: "tag", bar: true };
  const side = drawn(await open("operations"));
  assert.ok(side.text.includes("Work") && side.text.includes("No tag"));
  assert.ok(!side.text.includes("Local environment"));
  assert.ok(drawn(await open("context", { space: "a" })).text.includes("Work"));
  assert.ok(drawn(await open("context", { space: "b" })).text.includes("No tag"));
  const menu = drawn(await open("ops-menu", { tab: "space", target: { id: "a" } })).text;
  assert.deepEqual(menu.split("\n").filter((x) => /[Tt]ag/.test(x)), ["Tag: Bug", "Tag: PoC", "Tag: Work", "Choose tag…"], "the buttons, the one it has, and the rest");
});

test("the menu's Choose opens the list for that space, which can also clear the tag", async () => {
  start({ tags: TAGS, records: { b: { tag: "bug", next: "keep" } } });
  const menu = await open("ops-menu", { tab: "space", target: { id: "b" } });
  const at = drawn(menu).text.split("\n").filter((x) => x && x !== "✓").indexOf("Choose tag…");
  await click(menu, `mi-${at}`);
  assert.deepEqual([world.overlays[0].mod, world.overlays[0].props], ["new-space", { tag: "b" }]);
  const list = await open("new-space", { tag: "b" });
  await click(list, "tl-tag-card");
  assert.deepEqual([world.shared["focus.spaces"].b.tag, world.shared["focus.spaces"].b.next], ["card", "keep"]);
  await click(await open("new-space", { tag: "b" }), "tl-none");
  assert.equal(world.shared["focus.spaces"].b.tag, "");
});

test("the first New space asks which tags; ticks and own ones are saved", async () => {
  start();
  const view = await open("new-space");
  assert.ok(drawn(view).text.includes("Which tags do you use?"));
  await click(view, "ns-pick-review");
  await click(view, "ns-pick-bug");
  view.own.set_value("Migration");
  await click(view, "ns-pick-add");
  await click(view, "ns-pick-done");
  assert.deepEqual(names(world.shared["ops.tags"]), ["Card", "PoC", "Bug", "Migration"]);
  assert.deepEqual(names(buttons(world.shared["ops.tags"])), ["Card", "PoC", "Bug"]);
  const form = drawn(view);
  assert.ok(form.text.includes("Name") && form.ids.includes("ns-tag-bug") && !form.ids.includes("ns-tag-migration"));
  assert.ok(!drawn(await open("new-space")).text.includes("Which tags"), "it asks once");
});

test("skipping saves nothing, shows the dialog, and asks again next time", async () => {
  start();
  const view = await open("new-space");
  view.back(cx);
  assert.ok(!world.closed);
  assert.equal(world.shared["ops.tags"], undefined);
  assert.ok(drawn(view).ids.includes("ns-tag-card"));
  assert.ok(drawn(await open("new-space")).text.includes("Which tags"));
});

test("New space: nothing selected, a heading, and it can be created without a tag", async () => {
  start({ tags: TAGS });
  const view = await open("new-space");
  assert.equal(view.tag, "");
  const d = drawn(view);
  assert.ok(d.text.split("\n").includes("Tag") && d.text.includes("Choose…"));
  assert.deepEqual(d.ids.filter((x) => x.startsWith("ns-tag-")), ["ns-tag-bug", "ns-tag-poc"]);
  view.name.set_value("Plain");
  await click(view, "ns-create");
  assert.equal(world.shared["focus.spaces"].new.tag, "");
});

test("New space: a button again clears it; Choose finds, creates and shows what it picked", async () => {
  start({ tags: TAGS });
  const view = await open("new-space");
  await click(view, "ns-tag-bug");
  assert.equal(view.tag, "bug");
  await click(view, "ns-tag-bug");
  assert.equal(view.tag, "");
  await click(view, "ns-choose");
  let d = drawn(view);
  assert.ok(d.ids.includes("tl-tag-card") && !d.ids.includes("tl-tag-bug"), "only what has no button");
  assert.ok(d.ids.includes("tl-new-docs") && d.ids.includes("tl-edit"));
  view.list.find.set_value("bu");
  assert.ok(drawn(view).ids.includes("tl-tag-bug"), "a search looks at all of them");
  view.list.find.set_value("Incident");
  await click(view, "tl-icon-star");
  await click(view, "tl-create");
  assert.deepEqual(world.shared["ops.tags"].at(-1), { id: "incident", name: "Incident", icon: "star", button: false, history: false });
  assert.equal(view.tag, "incident");
  d = drawn(view);
  assert.ok(d.text.includes("Incident") && !d.text.includes("Choose…"));
  view.name.set_value("Down");
  await click(view, "ns-create");
  assert.equal(world.shared["focus.spaces"].new.tag, "incident");
});

test("with a tracker, Card still takes the card's name under any name; other tags do not", async () => {
  start({ tags: TAGS, features: { tracker: true } });
  const view = await open("new-space");
  assert.ok(drawn(view).text.includes("Related card (optional)"));
  view.pick("card");
  assert.ok(drawn(view).text.includes("Name, exactly as the card"));
});

const editor = () => open("operations", { view: "tags" });
test("Edit tags: headers, and history says why it cannot be used", async () => {
  start({ tags: TAGS, records: { a: { tag: "bug" }, b: { tag: "bug" } } });
  let d = drawn(await editor());
  const lines = d.text.split("\n");
  for (const head of ["Tag", "Spaces", "Button", "History"]) assert.ok(lines.includes(head), head);
  assert.ok(lines.includes("2") && d.text.includes("off in Settings"));
  assert.equal(d.clicks["tg-history-bug"], undefined);
  start({ tags: TAGS, features: { sessionSummaries: true } });
  const view = await editor();
  assert.ok(!drawn(view).text.includes("off in Settings"));
  await click(view, "tg-history-card");
  assert.equal(world.shared["ops.tags"][1].history, true);
});

test("Edit tags: icon, name, button, order, create and remove", async () => {
  start({ records: { a: { tag: "review", next: "n" } } });
  const view = await editor();
  await click(view, "tg-edit-card");
  await click(view, "tg-icon-star");
  view.dialog.name.set_value("Ticket");
  await click(view, "tg-done");
  assert.deepEqual([world.shared["ops.tags"][0].id, world.shared["ops.tags"][0].name, world.shared["ops.tags"][0].icon], ["card", "Ticket", "star"]);
  await click(view, "tg-button-poc");
  assert.deepEqual(names(buttons(world.shared["ops.tags"])), ["Ticket", "Review"]);
  await click(view, "tg-down-card");
  assert.deepEqual(names(world.shared["ops.tags"]), ["Review", "Ticket", "PoC"]);
  view.dialog.input.set_value("Incident");
  await click(view, "tg-create");
  assert.equal(world.shared["ops.tags"].at(-1).name, "Incident");
  await click(view, "tg-remove-review");
  assert.equal(world.shared["ops.tags"].length, 4, "one in use asks again");
  await click(view, "tg-remove-review");
  assert.deepEqual(names(world.shared["ops.tags"]), ["Ticket", "PoC", "Incident"]);
  assert.deepEqual([world.shared["focus.spaces"].a.tag, world.shared["focus.spaces"].a.next], ["", "n"]);
});

test("Edit tags: dragging a row reorders on release, wherever the pointer is let go", async () => {
  start({ tags: TAGS });
  const { dialog } = await editor(), bounds = { height: 180 };
  dialog.grab("bug");
  dialog.drag({ local_position: { x: 0, y: 150 }, bounds, pressed_button: "left" }, cx);
  assert.deepEqual(names(dialog.shown()), ["Work", "PoC", "Bug"]);
  assert.deepEqual(names(world.shared["ops.tags"]), ["Bug", "Work", "PoC"]);
  dialog.drag({ local_position: { x: 900, y: 900 }, bounds }, cx);
  assert.deepEqual(names(world.shared["ops.tags"]), ["Work", "PoC", "Bug"]);
});
