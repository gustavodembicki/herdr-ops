// Who owns each open PR: pure logic, no herdr imports, so it can be tested.
// A card id is what the tracker puts in front of a title, "[m-123] ..."; with no
// tracker (null) titles say nothing and only branches decide.
//
// A unit is one stack or one lone PR: { ids: [prId], prs: [{ id, title, head }] }.
// A space is { id, name, branches: [branch names checked out in its panes] }.
// State (kept in shared state by the pull-requests mod):
//   owner  { [prId]: spaceId }                        every owned open PR
//   cards  { [spaceId]: "m-123" }                     card ids learned from branch matches
//   had    { [spaceId]: true }                        spaces that ever owned a PR (for "card complete")
//   notes  { [prId]: { space, card, at } }            PRs orphaned because their space was closed
//   names  { [spaceId]: name }                        last known names, to word the notes

import { TRACKER, titleId } from "./config.js";

export function ownerOfUnit(unit, owner) {
  for (const id of unit.ids) if (owner[id]) return owner[id];
  return null;
}

// PRs owned by a space that no longer exists go back to Orphans, with a note.
export function reclaim(state, aliveIds, now = Date.now()) {
  const owner = { ...state.owner };
  const notes = { ...state.notes };
  const lost = [];
  for (const [id, space] of Object.entries(state.owner)) {
    if (aliveIds.has(space)) continue;
    delete owner[id];
    notes[id] = { space: state.names?.[space] ?? space, card: state.cards?.[space] ?? null, at: now };
    lost.push(id);
  }
  return { ...state, owner, notes, lost };
}

export function move(state, ids, spaceId) {
  const owner = { ...state.owner };
  const notes = { ...state.notes };
  for (const id of ids) { owner[id] = spaceId; delete notes[id]; }
  return { ...state, owner, notes, had: { ...state.had, [spaceId]: true } };
}

export function resolve(units, spaces, state, now = Date.now(), tracker = TRACKER) {
  const cardOf = (title) => (tracker ? titleId(title, tracker) : null);
  const alive = new Set(spaces.map((s) => s.id));
  const base = reclaim(state, alive, now);
  const names = Object.fromEntries(spaces.map((s) => [s.id, s.name]));
  const cards = Object.fromEntries(Object.entries(base.cards ?? {}).filter(([id]) => alive.has(id)));
  const claimed = new Map();

  for (const unit of units) {
    let space = ownerOfUnit(unit, base.owner);
    if (!space) {
      const hits = spaces.filter((s) => unit.prs.some((p) => s.branches.includes(p.head)));
      if (hits.length === 1) {
        space = hits[0].id;
        const card = unit.prs.map((p) => cardOf(p.title)).find(Boolean);
        if (card && !cards[space]) cards[space] = card;
      }
    }
    if (space) claimed.set(unit, space);
  }
  for (const unit of units) {
    if (claimed.has(unit)) continue;
    const ids = unit.prs.map((p) => cardOf(p.title)).filter(Boolean);
    const hits = spaces.filter((s) => ids.includes(cards[s.id]));
    if (hits.length === 1) claimed.set(unit, hits[0].id);
  }

  const siblings = new Map();
  for (const [unit, space] of claimed) {
    for (const p of unit.prs) {
      const card = cardOf(p.title);
      if (card) siblings.set(card, new Set([...(siblings.get(card) ?? []), space]));
    }
  }

  const owner = {};
  const notes = {};
  const suggest = {};
  const had = { ...base.had };
  for (const unit of units) {
    const space = claimed.get(unit);
    if (space) {
      for (const id of unit.ids) owner[id] = space;
      had[space] = true;
      continue;
    }
    for (const id of unit.ids) if (base.notes?.[id]) notes[id] = base.notes[id];
    const cands = new Set(unit.prs.flatMap((p) => [...(siblings.get(cardOf(p.title)) ?? [])]));
    if (cands.size === 1) for (const id of unit.ids) suggest[id] = [...cands][0];
  }
  return { owner, cards, had, notes, names, suggest, lost: base.lost };
}
