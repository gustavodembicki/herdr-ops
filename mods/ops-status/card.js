// The switches on the card of the ops layout (Settings > Look). Herdr keeps what is
// picked there in settings.json; the features live in config.json. This keeps the two
// the same: whichever changed since the last look is copied to the other. On the first
// look config.json wins, so starting or installing never changes a choice.
// layouts/ops.json holds cardOptions(); tests/card.test.mjs compares them.

import { FEATURES, saveFeature, readConfig } from "./config.js";

const LAYOUT = "ops", SETTINGS = "settings.json";
const object = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});

// "needsYouBar" -> "needs_you_bar": Herdr takes no capitals in an option's key.
export const optionKey = (id) => id.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

export const cardOptions = () => Object.fromEntries(FEATURES.map((f) => [optionKey(f.id), {
  kind: "switch", label: f.name, default: f.on,
  description: f.needs ? `${f.hint}. Needs ${FEATURES.find((x) => x.id === f.needs).name}` : f.hint,
}]));

const parse = (text) => {
  if (text == null || !text.trim()) return {};
  try { const v = JSON.parse(text); return v && typeof v === "object" && !Array.isArray(v) ? v : null; } catch { return null; }
};

// One look. `last` is what both said at the end of the look before (null: none yet).
// Returns { last, problem }. io is the one of config.js, with layoutOptions.
export async function syncCard(io, last) {
  // A layout without these switches has nothing to keep.
  if (!FEATURES.some((f) => optionKey(f.id) in io.layoutOptions())) return { last: null, problem: null };
  const file = `${io.appHome()}/${SETTINGS}`;
  let before;
  try { before = await io.readTextFile(file); } catch { return { last, problem: `${SETTINGS} could not be read.` }; }
  const settings = parse(before);
  if (!settings) return { last, problem: `${SETTINGS} is not valid JSON.` };
  const saved = object(object(settings.layouts)[LAYOUT]), chosen = readConfig(io.shared("ops.config")).chosen;
  const next = {}, write = {};
  for (const f of FEATURES) {
    const key = optionKey(f.id), card = typeof saved[key] === "boolean" ? saved[key] : f.on;
    next[f.id] = chosen[f.id];
    if (card === chosen[f.id]) continue;
    if (last && card !== last[f.id]) {
      const problem = await saveFeature(io, f.id, card);
      if (problem) return { last, problem };
      next[f.id] = card;
    } else write[key] = chosen[f.id];
  }
  if (Object.keys(write).length) {
    const after = { ...settings, layouts: { ...object(settings.layouts), [LAYOUT]: { ...saved, ...write } } };
    // Refused when Herdr saved in between: the next look tries again.
    try { await io.writeTextFile(file, `${JSON.stringify(after, null, 2)}\n`, before); } catch { return { last, problem: null }; }
  }
  return { last: next, problem: null };
}
