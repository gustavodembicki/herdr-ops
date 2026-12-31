// The pure part of the New space dialog: no imports from "herdr", so node can test
// it (tests/newspace.test.mjs).

export const SHORT_MAX = 32;

import { TRACKER } from "./config.js";

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// The card a text names: an id, a prefixed id (as in PR titles) or a link of the tracker.
export function cardId(text, tracker = TRACKER) {
  const s = String(text ?? "").trim();
  const id = new RegExp(`^\\[?(?:${escape(tracker.idPrefix)})?(${tracker.idPattern})\\]?$`, "i").exec(s);
  return (id ?? new RegExp(`^https?://[^\\s/]*${tracker.urlPattern}`, "i").exec(s))?.[1] ?? null;
}

// The command that prints a card as JSON, with its id in place.
export const showCard = (tracker, id) => tracker.command.map((part) => part.replaceAll("{id}", id));

// A short name to start from: the card's without its [area], up to a whole word
// and not ending in a loose "from" or "the".
export function shortName(name) {
  const text = name.replace(/^\[[^\]]*\]\s*(?:-\s*)?/, "").trim() || name.trim();
  if ([...text].length <= SHORT_MAX) return text;
  const cut = [...text].slice(0, SHORT_MAX + 1).join("");
  const space = cut.lastIndexOf(" ");
  return (space > 0 ? cut.slice(0, space) : [...cut].slice(0, SHORT_MAX).join("")).replace(/(\s+(a|an|and|as|at|by|for|from|in|into|of|on|or|the|to|with))+$/i, "").trim();
}

// The open spaces already on a card: linked when they were made (records, shared
// "focus.spaces") or learned by the PR panel (cards, shared "pr.own").
export const spacesWith = (id, spaces, records, cards, tracker = TRACKER) => (id ? spaces.filter((s) => records[s.id]?.card === id || cards[s.id] === `${tracker.idPrefix}${id}`.toLowerCase()) : []);

// Why the card could not be read: the CLI's error output, or what exec threw.
export function failure({ stderr, thrown }, tracker = TRACKER) {
  const [tool] = tracker.command;
  const text = String(thrown ?? stderr ?? "").trim();
  if (/timed? ?out|took longer than/i.test(text)) return `${tracker.name} took too long to answer. Try again.`;
  if (thrown && /no such file|not found|cannot find|os error 2/i.test(text)) return `The ${tool} command is not installed on this computer.`;
  if (/not logged in|unauthori[sz]ed|\b401\b/i.test(text)) return `Not logged in to ${tracker.name}. Run ${tool} login in a terminal, then try again.`;
  if (/no card .* found/i.test(text)) return "Card not found, or you don't have access to it.";
  return text.split("\n")[0].replace(/^error:\s*/i, "") || `Could not read the card from ${tracker.name}.`;
}

// Whether the card's exact name is worth offering for a space.
export const renames = (space, card) => Boolean(card) && String(space ?? "").trim() !== card.trim();

// The PR panel's state with the space linked to the card, so its PRs come to it.
export const linked = (own, space, id, tracker = TRACKER) => ({ owner: {}, had: {}, notes: {}, names: {}, ...own, cards: { ...own?.cards, [space]: `${tracker.idPrefix}${id}`.toLowerCase() } });

export function unlinked(own, space) {
  const { [space]: _gone, ...cards } = own?.cards ?? {};
  return { owner: {}, had: {}, notes: {}, names: {}, ...own, cards };
}
