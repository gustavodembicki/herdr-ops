import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readConfig } from "../mods/pull-requests/config.js";
import { prSearch, FIND_CLONE, noClone } from "../mods/pull-requests/search.js";

test("the organization of config.json narrows the PR search", () => {
  assert.equal(prSearch(readConfig('{"githubOrg":"acme"}')), "is:pr is:open author:@me org:acme");
});

test("without an organization, or with a broken file, the search covers every one", () => {
  for (const text of [null, "", "{", "[]", "null", "{}", '{"githubOrg":""}', '{"githubOrg":7}', JSON.stringify({ githubOrg: 'x" repo:y' })])
    assert.equal(prSearch(readConfig(text)), "is:pr is:open author:@me", String(text));
});

test("a repo search does not depend on the organization", () => {
  assert.equal(prSearch(readConfig('{"githubOrg":"acme"}'), "other/app"), "is:pr is:open author:@me repo:other/app");
});

test("a clone is found by its remote under projectsDir, ~ included", { skip: process.platform === "win32" && "runs inside WSL on Windows" }, (t) => {
  const home = mkdtempSync(join(tmpdir(), "herdr-local-"));
  t.after(() => rmSync(home, { recursive: true }));
  const clone = join(home, "my code", "app");
  mkdirSync(clone, { recursive: true });
  execFileSync("git", ["init", "-q", clone]);
  execFileSync("git", ["-C", clone, "remote", "add", "origin", "git@github.com:acme/app.git"]);
  const find = (repo, dir) => execFileSync("sh", ["-c", FIND_CLONE, "sh", repo, dir], { env: { ...process.env, HOME: home }, encoding: "utf8" });
  assert.equal(find("acme/app", "~/my code"), clone);
  assert.equal(find("acme/app", join(home, "my code")), clone);
  assert.throws(() => find("acme/other", "~/my code"));
  assert.throws(() => find("acme/app", ""));
});

test("a missing clone says which setting to change", () => {
  assert.match(noClone("acme/app", readConfig(null)), /projectsDir.*config\.json/);
  assert.match(noClone("acme/app", readConfig('{"projectsDir":"~/code"}')), /acme\/app under ~\/code/);
});
