// Workspaces: named groups of spaces the sidebar shows one at a time. The pure
// part: no imports from "herdr", so node can test it (tests/workspaces.test.mjs in
// this repository). Herdr knows nothing of them: every space and terminal keeps
// running whichever is shown.
//
// State (shared "ops.workspaces") is { list, active, last, of }:
//   list    [{ id, name, color }]    never empty
//   active  a workspace id, or ALL
//   last    { [workspace id]: space id }   the space last used there
//   of      { [space id]: workspace id }

export const ALL = "all";
const COLORS = ["#22817a", "#7a68d8", "#b0663c", "#3f73c4", "#3a8a58", "#b34f7d"];
const NAME_MAX = 24;
// Closed spaces stay in `of` until this many pile up: dropping them while a
// machine's list is still loading would lose where its spaces belong.
const STALE_MAX = 200;

const object = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const clean = (name) => [...String(name ?? "").trim()].slice(0, NAME_MAX).join("").trim();

export function read(raw) {
  const v = object(raw), seen = new Set([ALL]);
  const list = (Array.isArray(v.list) ? v.list : []).filter((w) => typeof w?.id === "string" && w.id && clean(w.name) && !seen.has(w.id) && seen.add(w.id));
  if (!list.length) list.push({ id: "main", name: "Main", color: COLORS[0] });
  return { list, active: v.active === ALL || list.some((w) => w.id === v.active) ? v.active : list[0].id, last: object(v.last), of: object(v.of) };
}

export const homeOf = (st, space) => (st.list.some((w) => w.id === st.of[space]) ? st.of[space] : st.list[0].id);

// spaces: ids in the order the list shows them.
export const visible = (st, spaces) => (st.active === ALL ? spaces : spaces.filter((id) => homeOf(st, id) === st.active));

// Called whenever the spaces or the shown one may have changed: gives new spaces
// a workspace and, when another space is shown (`before` was), follows it.
export function sync(st, spaces, shown, before) {
  let next = st;
  const fresh = spaces.filter((id) => !st.of[id]);
  if (fresh.length) {
    const born = st.active === ALL ? homeOf(st, before) : st.active;
    const keep = Object.keys(st.of).length > STALE_MAX ? Object.fromEntries(Object.entries(st.of).filter(([id]) => spaces.includes(id))) : st.of;
    next = { ...st, of: { ...keep, ...Object.fromEntries(fresh.map((id) => [id, born])) } };
  }
  if (!shown || shown === before) return next;
  const home = homeOf(next, shown);
  if (next.last[home] !== shown) next = { ...next, last: { ...next.last, [home]: shown } };
  return next.active === ALL || next.active === home ? next : { ...next, active: home };
}

// Which space to show there: the last one used, else the first, else none.
export function go(st, id, spaces) {
  const state = { ...st, active: id };
  if (id === ALL) return { state, select: null };
  const there = visible(state, spaces);
  return { state, select: there.includes(st.last[id]) ? st.last[id] : there[0] ?? null };
}

export function step(ids, shown, by) {
  if (!ids.length) return null;
  const at = ids.indexOf(shown);
  return at < 0 ? ids[0] : ids[(at + by + ids.length) % ids.length];
}

export function add(st, name) {
  const text = clean(name);
  if (!text) return null;
  let n = st.list.length + 1;
  while (st.list.some((w) => w.id === `w${n}`)) n += 1;
  const color = COLORS.find((c) => !st.list.some((w) => w.color === c)) ?? COLORS[n % COLORS.length];
  return { ...st, list: [...st.list, { id: `w${n}`, name: text, color }], active: `w${n}` };
}

export function rename(st, id, name) {
  const text = clean(name);
  return text ? { ...st, list: st.list.map((w) => (w.id === id ? { ...w, name: text } : w)) } : null;
}

// Where the spaces of a removed workspace go: the first of the others.
export const heir = (st, id) => st.list.find((w) => w.id !== id) ?? null;

export function remove(st, id) {
  const to = heir(st, id);
  if (!to) return null;
  const { [id]: _gone, ...last } = st.last;
  const of = Object.fromEntries(Object.entries(st.of).map(([space, home]) => [space, home === id ? to.id : home]));
  return { list: st.list.filter((w) => w.id !== id), active: st.active === id ? to.id : st.active, last, of };
}

export function assign(st, space, id, shown) {
  const next = { ...st, of: { ...st.of, [space]: id } };
  if (space !== shown) return next;
  return { ...next, last: { ...next.last, [id]: space }, active: st.active === ALL ? ALL : id };
}
