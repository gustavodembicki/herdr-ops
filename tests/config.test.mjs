import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FEATURES, TRACKER, readConfig, featureCommand, withFeature, titleId, aiReviewer, agentCommand, loadConfig, saveFeature } from "../shared/config.js";

test("config.example.json lists every feature with its default", () => {
  const example = JSON.parse(readFileSync(new URL("../config.example.json", import.meta.url), "utf8"));
  assert.deepEqual(example.features, Object.fromEntries(FEATURES.map((f) => [f.id, f.on])));
  assert.deepEqual(readConfig(example).tracker, readConfig(null).tracker);
});

test("what sends text to an AI, runs an agent or calls a tracker starts off", () => {
  const { features } = readConfig(null);
  for (const id of ["briefings", "sessionSummaries", "prRebaseAgent", "prReviewAgent", "prValidateAgent", "tracker"]) assert.equal(features[id], false, id);
});

test("a feature needs its parent, and gets its own choice back with it", () => {
  const off = readConfig({ features: { prPanel: false, prRebaseAgent: true } });
  for (const id of ["prOwnership", "spaceGuard", "prRebaseAgent"]) assert.equal(off.features[id], false, id);
  assert.equal(off.chosen.prRebaseAgent, true);
  assert.equal(readConfig({ features: { prPanel: true, prRebaseAgent: true } }).features.prRebaseAgent, true);
});

test("only true and false switch a feature", () => {
  for (const v of ["false", 0, null, {}]) assert.equal(readConfig({ features: { focus: v } }).features.focus, true);
  assert.equal(readConfig({ features: { briefings: "true" } }).features.briefings, false);
});

test("every feature has its three commands", () => {
  const config = readConfig(null);
  assert.deepEqual(featureCommand("pr-panel-off", config), { id: "prPanel", on: false });
  assert.deepEqual(featureCommand("needs-you-bar-toggle", config), { id: "needsYouBar", on: false });
  assert.deepEqual(featureCommand("briefings-toggle", config), { id: "briefings", on: true });
  for (const name of ["space-1", "nothing-on", "", null]) assert.equal(featureCommand(name, config), null);
});

test("changing a feature keeps everything else in the file, and never replaces a broken one", () => {
  assert.deepEqual(JSON.parse(withFeature('{"githubOrg":"acme","mine":1,"features":{"focus":false}}', "tags", false)), { githubOrg: "acme", mine: 1, features: { focus: false, tags: false } });
  assert.deepEqual(JSON.parse(withFeature(null, "tags", false)), { features: { tags: false } });
  assert.equal(withFeature('{"features":', "tags", false), null);
  assert.equal(withFeature("[]", "tags", false), null);
});

const disk = (text) => {
  const io = { text, state: {}, appHome: () => "/app", shared: (k) => io.state[k], setShared: (k, v) => { io.state[k] = v; },
    readTextFile: async () => io.text, writeTextFile: async (_p, next, expected) => { if (expected !== io.text) throw new Error("stale"); io.text = next; } };
  return io;
};

test("a switch is saved and published; a typo in the file changes nothing", async () => {
  const io = disk(null);
  assert.equal(await saveFeature(io, "focus", false), null);
  assert.equal(readConfig(io.text).features.focus, false);
  assert.equal(readConfig(io.state["ops.config"]).features.focus, false);
  io.text = '{"features":{"focus":true,}}';
  assert.match(await loadConfig(io), /not valid JSON/);
  assert.match(await saveFeature(io, "tags", false), /not valid JSON/);
  assert.equal(readConfig(io.state["ops.config"]).features.focus, false);
});

test("each tool opens with its own command, asking permission unless told not to", () => {
  const free = /dangerous/;
  for (const agent of ["claude", "codex", "devin"]) {
    const argv = agentCommand({ agent, model: "m1", unattended: false }, "do it");
    assert.deepEqual([argv[0], argv.slice(1, 3), argv.slice(-2)], [agent, ["--model", "m1"], ["--", "do it"]]);
    assert.doesNotMatch(argv.join(" "), free);
    assert.match(agentCommand({ agent, model: "", unattended: true }, "do it").join(" "), free);
  }
  assert.equal(readConfig({ ai: { pullRequests: { agent: "rm", model: "--x y", unattended: "yes" } } }).ai.pullRequests.unattended, false);
  assert.equal(readConfig({ ai: { pullRequests: { agent: "rm" } } }).ai.pullRequests.agent, "claude");
});

test("a title's card id follows the tracker", () => {
  assert.equal(titleId("[M-123] fix"), "m-123");
  assert.equal(titleId("fix [m-123]"), null);
  assert.equal(titleId("[ABC-12] fix", { ...TRACKER, idPrefix: "", idPattern: "[A-Z]+-\\d+" }), "abc-12");
  assert.equal(titleId("[WEB] fix", { ...TRACKER, idPrefix: "", idPattern: "[A-Z]+-\\d+" }), null);
});

test("an AI reviewer is a bot with one of the names, never a person", () => {
  assert.equal(aiReviewer({ login: "devin-ai-integration", __typename: "Bot" }), true);
  assert.equal(aiReviewer({ login: "claude", __typename: "User" }), false);
  assert.equal(aiReviewer({ login: "dependabot", __typename: "Bot" }), false);
  assert.equal(aiReviewer({ login: "devin", __typename: "Bot" }, ["claude"]), false);
});
