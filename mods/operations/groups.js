// The pure part of Operations: which statuses exist, how the list is grouped and
// sorted, and what collapsing does. No imports from "herdr", so node can test it
// (tests/groups.test.mjs).
//
// A status is { id, name, color }, kept in shared "ops.statuses" (a list, most
// critical first). color is a theme token ("ansi1", "muted") or "#rrggbb". The
// four built-in ids are what focus.spaces[].prio has always held; a prio that
// names no status (deleted, or blank) means "no label" and ranks after them all.
// Shared "ops.ui" holds { group, sort, pinTop, bar, collapsed }.

import { STARTERS, NO_TAG, tagOf } from "./tags.js";

export const BUILTIN = [
  { id: "critical", name: "Critical", color: "ansi1" },
  { id: "high", name: "High", color: "ansi3" },
  { id: "medium", name: "Medium", color: "ansi4" },
  { id: "low", name: "Low", color: "muted" },
];
export const SWATCHES = ["#d9649a", "#e3814f", "#e5b567", "#3fae6a", "#22a99a", "#5b8def", "#8b7cf6", "#9c9d9f"];

const TOKENS = ["ansi1", "ansi2", "ansi3", "ansi4", "ansi5", "ansi6", "muted"];
const HEX = /^#[0-9a-f]{6}$/i;
const NAME_MAX = 24;

const GROUPS = ["tag", "section", "criticality", "none"];
const SORTS = ["desc", "asc"];

export function statusList(raw) {
  if (!Array.isArray(raw)) return BUILTIN.map((s) => ({ ...s }));
  const seen = new Set();
  const out = [];
  for (const s of raw) {
    const id = typeof s?.id === "string" ? s.id : "";
    const name = typeof s?.name === "string" ? s.name.trim() : "";
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name, color: typeof s.color === "string" && s.color ? s.color : "muted" });
  }
  return out;
}

export const rankOf = (list, id) => {
  const i = list.findIndex((s) => s.id === id);
  return i < 0 ? list.length : i;
};

export const colorOf = (t, color) => (HEX.test(color) ? color : (t[color] ?? t.muted));

export function uiState(raw) {
  const v = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const collapsed = v.collapsed && typeof v.collapsed === "object" && !Array.isArray(v.collapsed) ? v.collapsed : {};
  return {
    group: GROUPS.includes(v.group) ? v.group : "section",
    sort: SORTS.includes(v.sort) ? v.sort : "desc",
    pinTop: v.pinTop !== false,
    bar: v.bar === true,
    collapsed: Object.fromEntries(Object.entries(collapsed).filter(([, on]) => typeof on === "boolean")),
  };
}

// spaces: [{ id, name }] in model order; prio: { [id]: status id }; monitored: { [id]: bool };
// pinned: Set of ids; tags: { [id]: tag id }; tagList: the person's tags, in order. Groups come back in the order they are shown, empty ones left out.
export function buildGroups({ spaces, prio, monitored, pinned, statuses, ui, tags = {}, tagList = STARTERS }) {
  const at = new Map(spaces.map((s, i) => [s.id, i]));
  const rank = (s) => rankOf(statuses, prio[s.id]);
  const dir = ui.sort === "asc" ? -1 : 1;
  const sort = (list) => [...list].sort((a, b) => dir * (rank(a) - rank(b)) || at.get(a.id) - at.get(b.id));
  const group = (id, name, list, extra = {}) => ({ id, name, color: null, status: null, ...extra, spaces: sort(list) });
  let out;
  if (ui.group === "none") {
    out = [group("all", "Operations", spaces)];
  } else if (ui.group === "section") {
    out = [
      group("sec:pinned", "Pinned", spaces.filter((s) => pinned.has(s.id))),
      group("sec:monitored", "Monitored", spaces.filter((s) => !pinned.has(s.id) && monitored[s.id])),
      group("sec:unmonitored", "Unmonitored", spaces.filter((s) => !pinned.has(s.id) && !monitored[s.id])),
    ];
  } else {
    const rest = spaces.filter((s) => !(ui.pinTop && pinned.has(s.id)));
    const byStatus = ui.group === "tag" ? [...tagList, NO_TAG].map((tag) => group(`tag:${tag.id}`, tag.name, rest.filter((s) => tagOf(tagList, tags[s.id]).id === tag.id), { tag })) : [
      ...statuses.map((st, i) => group(`st:${st.id}`, st.name, rest.filter((s) => rank(s) === i), { color: st.color, status: st.id })),
      group("st:", "No label", rest.filter((s) => rank(s) === statuses.length), { status: "" }),
    ];
    if (ui.sort === "asc" && ui.group === "criticality") byStatus.reverse();
    out = [...(ui.pinTop ? [group("sec:pinned", "Pinned", spaces.filter((s) => pinned.has(s.id)))] : []), ...byStatus];
  }
  return out.filter((g) => g.spaces.length);
}

export const order = (groups) => groups.flatMap((g) => g.spaces.map((s) => s.id));

// Without a row of its own (the flat list, or a `bare` group) nothing could unfold a group, so it never folds.
const foldable = (g) => g.id !== "all" && !g.bare;

export const collapseAll = (groups, value) => Object.fromEntries(groups.filter(foldable).map((g) => [g.id, value]));

export function collapseKeepCritical(groups, statuses, prio) {
  const rank = (s) => rankOf(statuses, prio[s.id]);
  const some = groups.filter(foldable);
  const worst = Math.min(...some.flatMap((g) => g.spaces.map(rank)));
  return Object.fromEntries(some.map((g) => [g.id, !g.spaces.some((s) => rank(s) === worst)]));
}

export const toggle = (collapsed, id) => ({ ...collapsed, [id]: !collapsed[id] });

function slug(name) {
  return name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "status";
}

// Appends a status below the others (least critical, before "no label"); null when the name is blank.
export function addStatus(list, name, color) {
  const clean = String(name ?? "").trim().slice(0, NAME_MAX).trim();
  if (!clean) return null;
  const base = slug(clean);
  let id = base;
  for (let n = 2; list.some((s) => s.id === id); n++) id = `${base}-${n}`;
  return [...list, { id, name: clean, color: HEX.test(color) || TOKENS.includes(color) ? color : "muted" }];
}

export function moveStatus(list, i, delta) {
  const j = i + delta;
  if (i < 0 || i >= list.length || j < 0 || j >= list.length) return list;
  const out = [...list];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

export const removeStatus = (list, id) => list.filter((s) => s.id !== id);

// focus.spaces without the statuses that are gone: those spaces go back to no label.
export const dropPrio = (records, keepIds) => {
  const keep = new Set(keepIds);
  return Object.fromEntries(Object.entries(records).map(([id, rec]) => [id, rec?.prio && !keep.has(rec.prio) ? { ...rec, prio: "" } : rec]));
};

export const isFolded = (collapsed, g) => foldable(g) && collapsed[g.id] === true;

// The spaces a group lists: folded, only the one you are in.
export const inSight = (collapsed, g) => (isFolded(collapsed, g) ? g.spaces.filter((s) => s.active) : g.spaces);

// With Focus off nothing is monitored, so "Unmonitored" would say nothing: those spaces are the
// ones not pinned, or, with no pinned ones, the whole list, which needs no row under the title.
export const withoutFocus = (groups) => groups.map((g) => (g.id === "sec:unmonitored" ? { ...g, name: "Not pinned", bare: groups.length === 1 } : g));
