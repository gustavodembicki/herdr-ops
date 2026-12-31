// What Focus remembers, kept in shared state so every mod sees it:
//   focus.spaces  { [space id]: { monitored, prio, next, leave, park } }
//   focus.ui      { open }        whether the context strip is expanded
//   focus.log     [{ t, s, x }]   what happened in each space, newest last
//   focus.agents  { [terminal]: { prompt, at } }   each agent's last request
//   focus.briefs  { [space id]: brief }   the latest briefing focus.py summarize
//                 wrote under briefs/, plus seen: whether it was shown
//   focus.jobs    [{ id, space, kind, model, at, done, ok, took, headline, error }]
//                 background summarizer runs, newest first
//   focus.known   [space id]   spaces that existed when automatic monitoring began;
//                 a space not in it is new and starts monitored
// No longer used (left in shared.json, which cannot drop a key): focus.asking,
// focus.stack, focus.excuse.
// leave is { reason, note, at, returnedAt, auto }: reason inferred when the space
// is left (auto) and editable in the context column. Older exits may also carry
// back, wait and reminded from the planned returns, which nothing reads now.
// park is { goal, state, next, at }, written by an
// agent's /park.

import { shared, setShared } from "herdr";
import { readConfig } from "./config.js";

export const config = () => readConfig(shared("ops.config"));
export const on = (id) => config().features[id];

// A priority is a label only: it never turns monitoring on or off. It is the id of
// one of the person's statuses (shared "ops.statuses", most critical first; the
// four built-in ones until they edit them). Same reading as operations/groups.js.
const BUILTIN = [
  { id: "critical", name: "Critical", color: "ansi1" },
  { id: "high", name: "High", color: "ansi3" },
  { id: "medium", name: "Medium", color: "ansi4" },
  { id: "low", name: "Low", color: "muted" },
];
export const statuses = () => {
  if (!on("statuses")) return [];
  const raw = shared("ops.statuses");
  if (!Array.isArray(raw)) return BUILTIN;
  const seen = new Set();
  return raw.filter((s) => typeof s?.id === "string" && s.id && typeof s.name === "string" && s.name.trim() && !seen.has(s.id) && seen.add(s.id))
    .map((s) => ({ id: s.id, name: s.name.trim(), color: typeof s.color === "string" && s.color ? s.color : "muted" }));
};
// The status a priority names, or null (blank, or a status that was deleted).
export const labelOf = (prio) => statuses().find((s) => s.id === prio) ?? null;
// What writes the briefings, as said in the column.
export const writer = () => { const { agent, model } = config().ai.summaries; return model ? `${agent} ${model}` : agent; };
export const REASONS = ["Waiting on agent", "Interruption", "Done for now", "Just looking"];
export const color = (t, prio) => {
  const c = labelOf(prio)?.color ?? "muted";
  return /^#[0-9a-f]{6}$/i.test(c) ? c : (t[c] ?? t.muted);
};

const object = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const array = (v) => (Array.isArray(v) ? v : []);
export const records = () => object(shared("focus.spaces"));
export const record = (id) => records()[id] ?? null;
export const isOpen = () => object(shared("focus.ui")).open !== false;
export const setOpen = (open) => setShared("focus.ui", { ...object(shared("focus.ui")), open });
export const requests = () => object(shared("focus.agents"));
export const briefs = () => object(shared("focus.briefs"));
export const jobs = () => array(shared("focus.jobs"));

const BLANK = { monitored: false, prio: "", next: "", leave: null };
export const merged = (all, id, patch) => ({ ...all, [id]: { ...BLANK, ...all[id], ...patch } });
export const update = (id, patch) => setShared("focus.spaces", merged(records(), id, patch));

const KEEP = 400;
const entries = () => array(shared("focus.log"));
export const logged = (added) => [...entries(), ...added].slice(-KEEP);
// The exit logged at `t` gets its reason once the dialog is answered.
export const relabel = (space, t, text) => setShared("focus.log", entries().map((e) => (e.s === space && e.t === t ? { ...e, x: text } : e)));
const midnight = (now) => new Date(now).setHours(0, 0, 0, 0);
export const today = (space) => entries().filter((e) => e.s === space && e.t >= midnight(Date.now()));

export function duration(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h${m % 60 ? ` ${m % 60}m` : ""}` : `${Math.floor(h / 24)}d`;
}
export const clock = (ms) => {
  const d = new Date(ms);
  return [d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, "0")).join(":");
};
export const why = (l) => `${l.reason ?? "no reason given"}${l.note ? `: ${l.note}` : ""}`;
