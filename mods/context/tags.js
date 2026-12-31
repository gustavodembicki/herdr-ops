// The tags a space can have (what kind of work it is) and every rule about them. Mods
// can't import each other, so "./ops.py share" copies this file into the ones that use it.
//
// A tag is { id, name, icon, button, history }, kept in shared "ops.tags" in the person's
// order; until they pick theirs it is missing, and STARTERS stand in. focus.spaces[].tag
// holds the id; one that is not in the list reads as "No tag". `button`: it has one of the
// three buttons of the New space dialog and the space menu. `history`: its spaces keep AI
// session summaries unless the space says otherwise (agent/focus_history.py reads it too).
// A space tagged "card" takes its name from the task tracker, whatever the tag is called.

const tag = (id, name, icon = id, over = {}) => ({ id, name, icon, button: false, history: false, ...over });
export const STARTERS = [
  tag("card", "Card", "card", { button: true, history: true }),
  tag("review", "Review", "review", { button: true }),
  tag("poc", "PoC", "poc", { button: true, history: true }),
];
// Offered, and saved only when picked.
export const SUGGESTIONS = [tag("bug", "Bug"), tag("docs", "Docs"), tag("research", "Research"), tag("release", "Release"), tag("support", "Support")];
export const CATALOG = [...STARTERS, ...SUGGESTIONS];
export const NO_TAG = tag("", "No tag", "none");
// Each has a file: mods/operations/tag-<icon>.svg.
export const ICONS = ["card", "review", "poc", "terminal", "bug", "docs", "research", "release", "support", "move", "study", "star", "tag"];
export const BUTTONS = 3;
export const NAME_MAX = 24;
// The id of the old Local environment: spaces may still hold it, and must not join a new tag.
const RETIRED = ["env"];

export const iconOf = (t) => `mods/operations/tag-${t.icon}.svg`;
const clean = (name) => [...String(name ?? "").trim()].slice(0, NAME_MAX).join("").trim();
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

export function tagList(raw) {
  if (!Array.isArray(raw)) return STARTERS.map((t) => ({ ...t }));
  const seen = new Set(), out = [];
  for (const t of raw) {
    const id = typeof t?.id === "string" ? t.id : "", name = typeof t?.name === "string" ? clean(t.name) : "";
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    out.push(tag(id, name, ICONS.includes(t.icon) ? t.icon : "tag", { button: t.button === true, history: t.history === true }));
  }
  return out;
}

export const tagOf = (list, id) => list.find((t) => t.id === id) ?? NO_TAG;
export const buttons = (list) => list.filter((t) => t.button).slice(0, BUTTONS);
export const suggestions = (list) => CATALOG.filter((c) => !list.some((t) => t.id === c.id || same(t.name, c.name)));

const slug = (name) => name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "tag";

// { list, id }: the tag that already has this name, or the list with a new one at its end.
export function addTag(list, name, icon) {
  const text = clean(name);
  if (!text) return { list, id: null };
  const there = list.find((t) => same(t.name, text));
  if (there) return { list, id: there.id };
  const known = CATALOG.find((t) => same(t.name, text));
  const base = known?.id ?? slug(text);
  let id = base;
  for (let n = 2; RETIRED.includes(id) || list.some((t) => t.id === id); n += 1) id = `${base}-${n}`;
  return { id, list: [...list, tag(id, known?.name ?? text, ICONS.includes(icon) ? icon : known?.icon ?? "tag", { history: known?.history ?? false })] };
}

// The first list: what was picked, by name and in that order; the first three get a button.
export const fromPicks = (names) => names.reduce((list, name) => addTag(list, name).list, []).map((t, i) => ({ ...t, button: i < BUTTONS }));

export const changeTag = (list, id, { name, icon, history } = {}) => list.map((t) => {
  if (t.id !== id) return t;
  const text = clean(name), free = text && !list.some((x) => x.id !== id && same(x.name, text));
  return { ...t, name: free ? text : t.name, icon: ICONS.includes(icon) ? icon : t.icon, history: typeof history === "boolean" ? history : t.history };
});

export const buttonFits = (list) => buttons(list).length < BUTTONS;
export const toggleButton = (list, id) => list.map((t) => (t.id === id && (t.button || buttonFits(list)) ? { ...t, button: !t.button } : t));
export const removeTag = (list, id) => list.filter((t) => t.id !== id);

export function moveTag(list, from, to) {
  const out = [...list], [moved] = out.splice(from, 1);
  if (moved) out.splice(Math.max(0, Math.min(out.length, to)), 0, moved);
  return out;
}

// focus.spaces without a tag that is gone.
export const dropTag = (records, id) => Object.fromEntries(Object.entries(records).map(([space, r]) => [space, r?.tag === id ? { ...r, tag: "" } : r]));

export const historyOn = (list, rec) => (typeof rec?.hist === "boolean" ? rec.hist : tagOf(list, rec?.tag).history);
