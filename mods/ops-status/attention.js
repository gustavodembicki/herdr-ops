// Who waits for the person, in every space: the pure part of the Needs you bar.
// No imports from "herdr", so node can test it (tests/attention.test.mjs).
//
// State (shared "ops.attention") is { [agent address]: { s, kind, at, held, miss } }:
//   s     the status last seen
//   kind  "blocked" (it asks something) or "done" (it finished): it waits; absent, it doesn't
//   at    since when (ms)
//   held  it finished while its space was shown: it waits only once that space is left
//   miss  ticks it has been missing from the list
// Looking never clears an entry (Herdr turns done into idle then); the agent
// working again, ending, or a dismiss does.

const GONE = 5;

function step(prev, { status, space }, shown, now) {
  if (prev?.s === status) {
    if (!prev.miss && !(prev.held && shown !== space)) return prev;
    const { miss, held, ...rest } = prev;
    return held && shown === space ? { ...rest, held } : rest;
  }
  if (status === "blocked") return { s: status, kind: "blocked", at: now };
  if (status === "done") return { s: status, kind: "done", at: prev?.kind === "done" ? prev.at : now };
  if (status === "idle" && prev?.s === "working") return { s: status, kind: "done", at: now, ...(shown === space ? { held: true } : {}) };
  if (status === "idle" && prev?.s === "done") {
    const { miss, ...rest } = prev;
    return { ...rest, s: status };
  }
  return { s: status };
}

// agents: [{ address, space, status }]; shown: the shown space's id. The same
// state comes back when nothing changed.
export function track(state, agents, shown, now) {
  const next = {};
  let dirty = false;
  for (const a of agents) {
    next[a.address] = step(state[a.address], a, shown, now);
    if (next[a.address] !== state[a.address]) dirty = true;
  }
  for (const [address, prev] of Object.entries(state)) {
    if (next[address]) continue;
    dirty = true;
    const miss = (prev.miss ?? 0) + 1;
    if (miss < GONE) next[address] = { ...prev, miss };
  }
  return dirty ? next : state;
}

// Those waiting: blocked first, then whoever waits the longest.
export const pending = (state) => Object.entries(state)
  .filter(([, e]) => e?.kind && !e.held)
  .map(([address, e]) => ({ address, kind: e.kind, at: e.at }))
  .sort((a, b) => (a.kind === "done") - (b.kind === "done") || a.at - b.at);

export const dismiss = (state, address) => (state[address] ? { ...state, [address]: { s: state[address].s } } : state);
