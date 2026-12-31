// The switches on the card of the ops layout (Settings > Look) and config.json say the same.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { world, reset, open, tick, settle } from "./fake-herdr.mjs";
import { FEATURES, readConfig } from "../shared/config.js";
import { optionKey, cardOptions } from "../mods/ops-status/card.js";

const root = new URL("../", import.meta.url);
const layout = (name) => JSON.parse(readFileSync(new URL(`layouts/${name}.json`, root), "utf8"));
const CONFIG = "/app/config.json", SETTINGS = "/app/settings.json";
const config = () => readConfig(world.files[CONFIG]).chosen;
const settings = () => JSON.parse(world.files[SETTINGS]);
const flip = (key, value) => { const s = settings(); s.layouts = { ...s.layouts, ops: { ...s.layouts?.ops, [key]: value } }; world.files[SETTINGS] = JSON.stringify(s); };

async function start(features = {}, saved = { zoom: 1.2 }, over = {}) {
  reset({ options: Object.fromEntries(FEATURES.map((f) => [optionKey(f.id), f.on])),
    files: { [CONFIG]: JSON.stringify({ githubOrg: "acme", features }), [SETTINGS]: typeof saved === "string" ? saved : JSON.stringify(saved) }, ...over });
  await open("ops-status");
  await tick(3000);
}

test("the card has one switch per feature, with its name, default and what it does", () => {
  const { options } = layout("ops");
  assert.deepEqual(options, cardOptions());
  assert.deepEqual(Object.keys(options), FEATURES.map((f) => optionKey(f.id)));
  for (const key of Object.keys(options)) assert.match(key, /^[a-z_][a-z0-9_]*$/);
  for (const key of ["briefings", "session_summaries"]) assert.match(options[key].description, /Sends .* to the AI/);
  for (const key of ["pr_rebase_agent", "pr_review_agent", "pr_validate_agent"]) assert.match(options[key].description, /push/);
  assert.match(options.briefings.description, /Needs Focus/);
});

test("every layout has a picture of its own", () => {
  for (const name of ["ops", "main-prs"]) {
    assert.equal(layout(name).preview, `layouts/${name}.svg`);
    assert.ok(existsSync(new URL(layout(name).preview, root)), name);
  }
});

test("the first start shows config.json on the card and changes no choice", async () => {
  const before = { prPanel: false, briefings: true };
  await start(before, { zoom: 1.2, layouts: { main: { pane_gaps: "8" } } });
  assert.deepEqual(JSON.parse(world.files[CONFIG]), { githubOrg: "acme", features: before });
  assert.deepEqual(settings(), { zoom: 1.2, layouts: { main: { pane_gaps: "8" }, ops: { pr_panel: false, briefings: true } } });
});

test("a switch flipped on the card is saved, and flipped back too", async () => {
  await start();
  flip("tags", false);
  await tick(3000);
  assert.equal(config().tags, false);
  assert.equal(world.shared["ops.config"].features.tags, false);
  assert.equal(JSON.parse(world.files[CONFIG]).githubOrg, "acme");
  flip("tags", true);
  await tick(3000);
  assert.equal(config().tags, true);
});

test("a change made by command or in the file shows on the card, and stays", async () => {
  await start();
  world.command("briefings-on");
  await settle(); await tick(3000);
  assert.equal(settings().layouts.ops.briefings, true);
  world.files[CONFIG] = '{"features":{"briefings":false,"focus":false}}';
  await tick(3000); await tick(3000);
  assert.deepEqual([settings().layouts.ops.briefings, settings().layouts.ops.focus], [false, false]);
  assert.deepEqual([config().briefings, config().focus], [false, false]);
});

test("different switches changed on both sides are both kept", async () => {
  await start();
  flip("tags", false);
  world.files[CONFIG] = '{"features":{"focus":false}}';
  await tick(3000);
  assert.deepEqual([config().tags, config().focus], [false, false]);
  assert.equal(settings().layouts.ops.focus, false);
});

test("a broken file on either side is left alone, and another layout is not touched", async () => {
  await start({ tags: false }, "{ not json");
  assert.equal(world.files[SETTINGS], "{ not json");
  await start();
  const before = world.files[SETTINGS];
  world.files[CONFIG] = "{ not json";
  flip("tags", false);
  await tick(3000);
  assert.equal(world.files[CONFIG], "{ not json");
  await start({ tags: false }, { zoom: 1.2 }, { options: {} });
  assert.equal(world.files[SETTINGS], before);
});
