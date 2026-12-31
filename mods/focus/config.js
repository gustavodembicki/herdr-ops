// The configuration every mod reads: config.json in the app's folder, published
// as shared "ops.config" by ops-status and by the Settings window. Mods cannot
// import each other, so each has a copy of this file: edit shared/config.js, then
// run "./ops.py share". Pure: no imports from "herdr", so node can test it.

export const CONFIG_FILE = "config.json";

// Every feature: its default, the feature it needs, and what the Settings window says.
export const FEATURES = [
  { id: "workspaces", group: "Spaces", on: true, name: "Workspaces", hint: "Named groups of spaces in the sidebar" },
  { id: "statuses", group: "Spaces", on: true, name: "Priorities", hint: "Priority labels, grouping and sorting by them" },
  { id: "tags", group: "Spaces", on: true, name: "Tags", hint: "What kind of work a space is" },
  { id: "needsYouBar", group: "Spaces", on: true, name: "Needs you bar", hint: "Every agent that waits for you, above the tabs" },
  { id: "newSpaceDialog", group: "Spaces", on: true, name: "New space dialog", hint: "Name, tag, workspace and folder; off makes a plain space" },
  { id: "focus", group: "Focus", on: true, name: "Focus", hint: "Why you left a space and what comes next" },
  { id: "briefings", group: "Focus", on: false, needs: "focus", name: "AI briefings", hint: "Sends terminal text to the AI you chose" },
  { id: "contextTab", group: "Focus", on: true, name: "Context tab", hint: "The session history, as each space's first tab" },
  { id: "sessionSummaries", group: "Focus", on: false, needs: "contextTab", name: "AI session summaries", hint: "Sends conversations to the AI you chose" },
  { id: "prPanel", group: "Pull requests", on: true, name: "Pull request panel", hint: "Your open pull requests, through gh" },
  { id: "prOwnership", group: "Pull requests", on: true, needs: "prPanel", name: "Pull requests by space", hint: "Each pull request belongs to a space" },
  { id: "spaceGuard", group: "Pull requests", on: true, needs: "prOwnership", name: "Close guard", hint: "Asks before closing a space with open pull requests" },
  { id: "prRebaseAgent", group: "Pull request agents", on: false, needs: "prPanel", name: "Rebase agent", hint: "Rebases and force-pushes the branch" },
  { id: "prReviewAgent", group: "Pull request agents", on: false, needs: "prPanel", name: "AI review agent", hint: "Fixes and answers AI reviews; can force-push" },
  { id: "prValidateAgent", group: "Pull request agents", on: false, needs: "prPanel", name: "Human review agent", hint: "Judges people's comments, then asks you; can push" },
  { id: "tracker", group: "Connectors", on: false, name: "Task tracker", hint: "Links spaces to the cards of your tracker" },
];

export const AGENTS = ["claude", "codex", "devin"];
export const TRACKER = {
  name: "Monday",
  idPattern: "\\d{8,}",
  idPrefix: "m-",
  urlPattern: "monday\\.com/\\S*/pulses/(\\d{8,})",
  command: ["monday", "card", "show", "{id}", "--no-updates", "--no-description", "--json"],
  nameField: "name",
};
export const REVIEW_BOTS = ["devin", "claude", "copilot", "codex", "coderabbit", "cursor", "gemini"];

const object = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const text = (v, fallback = "") => (typeof v === "string" && v.trim() ? v.trim() : fallback);
const compiles = (pattern) => { try { new RegExp(pattern); return true; } catch { return false; } };
const role = (v) => ({ agent: AGENTS.includes(object(v).agent) ? v.agent : "claude", model: /^[\w.:/@[\]-]+$/.test(object(v).model ?? "") ? v.model : "" });

// What is written in config.json (an object, its text, or nothing), made complete.
// A value that makes no sense reads as its default. `features` is what is in force:
// a feature whose `needs` is off is off too; `chosen` is what the person picked.
export function readConfig(raw) {
  let v = raw;
  if (typeof raw === "string") { try { v = JSON.parse(raw); } catch { v = null; } }
  v = object(v);
  const picked = object(v.features), chosen = {}, features = {};
  for (const f of FEATURES) chosen[f.id] = typeof picked[f.id] === "boolean" ? picked[f.id] : f.on;
  for (const f of FEATURES) features[f.id] = chosen[f.id] && (!f.needs || features[f.needs]);
  const ai = object(v.ai), t = object(v.tracker);
  const pattern = (key) => (compiles(text(t[key], TRACKER[key])) ? text(t[key], TRACKER[key]) : TRACKER[key]);
  return {
    features, chosen,
    githubOrg: /^[a-z\d][a-z\d-]*$/i.test(text(v.githubOrg)) ? text(v.githubOrg) : "",
    projectsDir: text(v.projectsDir),
    ai: { summaries: role(ai.summaries), pullRequests: { ...role(ai.pullRequests), unattended: object(ai.pullRequests).unattended === true, singleCommit: object(ai.pullRequests).singleCommit === true } },
    reviewBots: Array.isArray(v.reviewBots) ? v.reviewBots.filter((b) => /^[a-z\d-]+$/i.test(b)) : REVIEW_BOTS,
    tracker: {
      name: text(t.name, TRACKER.name), nameField: text(t.nameField, TRACKER.nameField),
      idPattern: pattern("idPattern"), urlPattern: pattern("urlPattern"),
      idPrefix: typeof t.idPrefix === "string" ? t.idPrefix : TRACKER.idPrefix,
      command: Array.isArray(t.command) && t.command.length && t.command.every((x) => typeof x === "string") ? t.command : TRACKER.command,
    },
  };
}

const kebab = (id) => id.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

// "briefings-off", "pr-panel-on", "tracker-toggle": which feature becomes what; null for any other name.
export function featureCommand(name, config) {
  const m = /^(.+)-(on|off|toggle)$/.exec(name ?? "");
  const f = m && FEATURES.find((x) => kebab(x.id) === m[1]);
  return f ? { id: f.id, on: m[2] === "toggle" ? !config.chosen[f.id] : m[2] === "on" } : null;
}

// The text of config.json with one feature changed and everything else kept; null when
// the file holds something that is not a JSON object, which must not be overwritten.
export function withFeature(before, id, on) {
  let v = {};
  if (before != null && before.trim()) {
    try { v = JSON.parse(before); } catch { return null; }
    if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  }
  return `${JSON.stringify({ ...v, features: { ...object(v.features), [id]: on } }, null, 2)}\n`;
}

// An id with its prefix, as in "[m-123] title" and in shared "pr.own".
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const titleId = (title, tracker = TRACKER) => new RegExp(`^\\[(${escape(tracker.idPrefix)}${tracker.idPrefix ? "[^\\]\\s]+" : tracker.idPattern})\\]`, "i").exec(title ?? "")?.[1]?.toLowerCase() ?? null;

// The command that opens an interactive agent on a prompt. Unattended skips its
// permission questions, which only the person's own config can ask for.
export function agentCommand({ agent, model, unattended }, prompt) {
  const pick = model ? ["--model", model] : [];
  if (agent === "codex") return ["codex", ...pick, ...(unattended ? ["--dangerously-bypass-approvals-and-sandbox"] : []), "--", prompt];
  if (agent === "devin") return ["devin", ...pick, ...(unattended ? ["--permission-mode", "dangerous"] : []), "--", prompt];
  return ["claude", ...pick, ...(unattended ? ["--dangerously-skip-permissions"] : []), "--", prompt];
}

// Whether a review comes from an AI reviewer (a bot whose login starts with one of the names).
export const aiReviewer = (author, bots = REVIEW_BOTS) => author?.__typename === "Bot"
  && bots.some((b) => new RegExp(`^${b}(?![a-z\\d])`, "i").test(author.login ?? ""));

// ---- the file; io is { readTextFile, writeTextFile, appHome, shared, setShared } of "herdr" ----

const fileOf = (io) => `${io.appHome()}/${CONFIG_FILE}`;
const publish = (io, value) => { if (JSON.stringify(io.shared("ops.config") ?? null) !== JSON.stringify(value)) io.setShared("ops.config", value); };

// Publishes what the file says. A file that is not valid JSON changes nothing: what
// was in force stays, so a typo never turns a feature on. Returns a problem or null.
export async function loadConfig(io) {
  let before;
  try { before = await io.readTextFile(fileOf(io)); } catch { return `${CONFIG_FILE} could not be read.`; }
  if (before == null || !before.trim()) { publish(io, null); return null; }
  let value;
  try { value = JSON.parse(before); } catch { return `${CONFIG_FILE} is not valid JSON.`; }
  if (!value || typeof value !== "object" || Array.isArray(value)) return `${CONFIG_FILE} is not a JSON object.`;
  publish(io, value);
  return null;
}

// Turns one feature on or off in the file, keeping the rest. Returns a problem or null.
export async function saveFeature(io, id, on) {
  try {
    const before = await io.readTextFile(fileOf(io));
    const after = withFeature(before, id, on);
    if (after === null) return `${CONFIG_FILE} is not valid JSON, so nothing was changed.`;
    await io.writeTextFile(fileOf(io), after, before);
    publish(io, JSON.parse(after));
    return null;
  } catch (e) { return `${CONFIG_FILE} was not saved: ${e?.message ?? e}`; }
}
