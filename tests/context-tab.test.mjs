import test from "node:test";
import assert from "node:assert/strict";
import { repairs, removable } from "../mods/ops-status/context-tab.js";

const space = (id, tabs, over = {}) => ({ id, machine: null, tabs: tabs.map((t) => ({ id: t })), ...over });
const ctx = (tab) => ({ tab, mod: "context", terminal: null });
const term = (tab) => ({ tab, terminal: "t1" });

test("a space without the tab gets one, one out of place moves first, an extra one goes", () => {
  const spaces = [space("a", ["1"]), space("b", ["2", "3"]), space("c", ["4", "5"]), space("d", ["6", "7", "8"])];
  const panes = [term("1"), term("2"), ctx("3"), ctx("4"), term("5"), ctx("6"), ctx("7"), term("8")];
  assert.deepEqual(repairs(spaces, panes), [{ space: "a", make: true }, { space: "b", move: "3" }, { space: "d", close: "7" }]);
});

test("spaces of other machines, or still without tabs, are left alone", () => {
  assert.deepEqual(repairs([space("a", ["1"], { machine: "vps" }), space("b", [])], [term("1")]), []);
});

test("turning it off never closes a space's only tab", () => {
  assert.deepEqual(removable([space("a", ["1", "2"]), space("b", ["3"])], [ctx("1"), term("2"), ctx("3")]), ["1"]);
});
