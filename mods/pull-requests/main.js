import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, Scrollbar, Popup, InputState, Input } from "gpui-base";
import { checking, exec, run, theme, window, openOverlay, spaces, panes, machines, shared, setShared, nextCommand, readTextFile, appHome, notify } from "herdr";
import { groupPullRequests, filterGroups, toUnits, pick, defaultStackName, pruneToOpen, idOf } from "./stacks.js";
import { resolve, move, ownerOfUnit } from "./owners.js";
import { prSearch, FIND_CLONE, noClone } from "./search.js";
import { readConfig, loadConfig, titleId, aiReviewer, agentCommand } from "./config.js";

const config = () => readConfig(shared("ops.config"));
const on = (id) => config().features[id];
const io = { readTextFile, appHome, shared, setShared };

// The last two digits added to these are their strength: a tint, or a line.
const PAL = { ok: "#8fbf9f", warn: "#d3b27a", bad: "#e08b85", human: "#b5a6d6", info: "#96b2d7" };
const LINE = "70", TINT = "29", FILL = "59";
const LENSES = [
  { id: "needs", label: "To do", color: PAL.bad },
  { id: "ready", label: "Ready", color: PAL.ok },
  { id: "waiting", label: "In review", color: PAL.warn },
  { id: "draft", label: "Drafts", color: null },
];
const LENS_RANK = { needs: 0, ready: 1, waiting: 2, draft: 3 };
const GROUP_BYS = [["status", "Status"], ["repo", "Repo"], ["mine", "My groups"]];
const SPACE_GROUP_BY = ["space", "Space"];
const NEW_GROUP = "New group";
const NO_GROUP = "No group";
const SCOPES = [["space", "This space"], ["all", "All"], ["orphans", "Unassigned"]];
const shortName = (name) => ((name ?? "").length > 26 ? `${name.slice(0, 25)}…` : (name ?? ""));
const sharedObject = (key) => {
  const value = shared(key);
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
};
const ownState = () => {
  const s = sharedObject("pr.own");
  return { owner: s.owner ?? {}, cards: s.cards ?? {}, had: s.had ?? {}, notes: s.notes ?? {}, names: s.names ?? {} };
};
const saveOwn = (next) => {
  const state = { owner: next.owner, cards: next.cards, had: next.had, notes: next.notes, names: next.names };
  if (JSON.stringify(state) !== JSON.stringify(sharedObject("pr.own"))) setShared("pr.own", state);
};

async function findClone(repo) {
  const local = config();
  const found = await exec("sh", ["-c", FIND_CLONE, "sh", repo, local.projectsDir], { timeout: 10000 });
  const folder = found.stdout.trim();
  if (found.code !== 0 || !folder) throw new Error(noClone(repo, local));
  return folder;
}

function spaceInfos() {
  const all = panes();
  return spaces().map((s) => {
    const tabs = new Set((s.tabs ?? []).map((tab) => tab.id));
    const branches = new Set(all.filter((p) => tabs.has(p.tab) && p.branch).map((p) => p.branch));
    if (s.branch) branches.add(s.branch);
    return { id: s.id, name: s.name, branches: [...branches] };
  });
}

const PR_FIELDS = `
        id
        number
        title
        url
        author { login }
        state
        isDraft
        createdAt
        headRefName
        baseRefName
        headRepository { nameWithOwner }
        repository { nameWithOwner squashMergeAllowed mergeCommitAllowed rebaseMergeAllowed }
        reviewDecision
        mergeable
        commits(last: 1) { totalCount nodes { commit { statusCheckRollup { state contexts(first: 100) { nodes {
          __typename
          ... on CheckRun { conclusion checkSuite { workflowRun { databaseId } } }
        } } } } } }
        reviews(last: 50) { nodes { state author { login __typename } } }
        reviewThreads(first: 50) { nodes { isResolved comments(first: 1) { nodes { author { login __typename } } } } }
`;

const searchQuery = (search) => `
query($endCursor: String) {
  search(query: "${search}", type: ISSUE, first: 100, after: $endCursor) {
    nodes {
      ... on PullRequest {${PR_FIELDS}      }
    }
    pageInfo { hasNextPage endCursor }
  }
}`;

const PR_NODE_QUERY = `
query($id: ID!) {
  node(id: $id) {
    ... on PullRequest {${PR_FIELDS}    }
  }
}`;

function parsePullRequests(output) {
  const pages = JSON.parse(output);
  if (!Array.isArray(pages)) throw new Error("Unexpected response from GitHub.");
  const errors = pages.flatMap((page) => page.errors ?? []);
  if (errors.length) throw new Error(errors[0].message ?? "GitHub GraphQL request failed.");
  return pages.flatMap((page) => page.data?.search?.nodes ?? [])
    .filter((pullRequest) => pullRequest?.state === "OPEN");
}

const ORIGINS = ["ai", "human", "bot"];
const ORIGIN_LABEL = { ai: "AI", human: "A person", bot: "A bot" };
const ORIGIN_FROM = { ai: "AI", human: "people", bot: "bots" };
const DECISION_LABEL = { REVIEW_REQUIRED: "Needs review", APPROVED: "Approved", CHANGES_REQUESTED: "Changes requested" };
const TOAST_MS = 6000;
const PAL_LINES = new Set(Object.values(PAL));

function originOf(author) {
  if (aiReviewer(author, config().reviewBots)) return "ai";
  return author?.__typename === "Bot" ? "bot" : "human";
}

function reviewSummary(pullRequest) {
  const latest = new Map();
  for (const review of pullRequest.reviews?.nodes ?? []) {
    const login = review?.author?.login;
    if (!login) continue;
    if (review.state === "APPROVED" || review.state === "CHANGES_REQUESTED") latest.set(login, { state: review.state, origin: originOf(review.author) });
    else if (review.state === "DISMISSED") latest.delete(login);
  }
  const byOrigin = {};
  const slot = (origin) => (byOrigin[origin] ??= { approved: 0, changes: 0, comments: 0 });
  for (const { state, origin } of latest.values()) slot(origin)[state === "APPROVED" ? "approved" : "changes"] += 1;
  for (const thread of pullRequest.reviewThreads?.nodes ?? []) {
    if (!thread.isResolved) slot(originOf(thread.comments?.nodes?.[0]?.author)).comments += 1;
  }
  return byOrigin;
}

const FAILED_CONCLUSIONS = new Set(["FAILURE", "TIMED_OUT", "CANCELLED", "STARTUP_FAILURE"]);

function checkRollup(pullRequest) {
  return pullRequest.commits?.nodes?.[0]?.commit?.statusCheckRollup ?? null;
}

function commitCount(pullRequest) {
  return pullRequest.commits?.totalCount ?? null;
}

function ciFailing(pullRequest) {
  return ["FAILURE", "ERROR"].includes(checkRollup(pullRequest)?.state);
}

function failedRunIds(pullRequest) {
  const ids = new Set();
  for (const check of checkRollup(pullRequest)?.contexts?.nodes ?? []) {
    const id = check?.__typename === "CheckRun" && FAILED_CONCLUSIONS.has(check.conclusion) && check.checkSuite?.workflowRun?.databaseId;
    if (id) ids.add(String(id));
  }
  return [...ids];
}

const PERIODS_MIN = [0, 2, 5, 10, 15, 30, 60];
const DEFAULT_PERIOD_MIN = 5;
const periodLabel = (min) => (min === 0 ? "Off" : `${min} min`);

// Whether every pull request must end as one commit. Only the rebase agent can
// make it so: without it, the rule would hide Merge and leave no way to get there.
const singleCommit = () => config().ai.pullRequests.singleCommit && on("prRebaseAgent");

// Rebase squashes, which is what it is for. Fixing conflicts squashes only when
// one commit is mandatory.
function rebasePrompt(pullRequest, folder) {
  const { number, url, headRefName: head, baseRefName: base } = pullRequest;
  const worktree = `/tmp/worktrees/${folder.split("/").pop()}/rebase-pr-${number}`;
  return [
    `Resolve the conflicts (if any) and rebase the PR: ${url} (${head} onto ${base}).`,
    `Fast path, no MCPs, no history or docs lookups, no tests, no CI checks. Leave ${folder} untouched: git fetch origin, then use a detached worktree at ${worktree} from origin/${head} (mkdir -p its parent; reuse if clean).`,
    `git rebase origin/${base}; resolve conflicts keeping the intent of both sides (ask me only if truly ambiguous); git add and git rebase --continue.`,
    pullRequest.mergeable === "CONFLICTING" && !singleCommit()
      ? `Keep the PR's commits as they are: never squash them and never add one. If git rev-list --count origin/${base}..HEAD is ${commitCount(pullRequest) === null ? "higher than it was before the rebase" : `above ${commitCount(pullRequest)}`}, do not push.`
      : `The PR must end as exactly ONE commit, never add extra ones (use --amend --no-edit). If git rev-list --count origin/${base}..HEAD is above 1, squash: git reset --soft origin/${base} then git commit -C <oldest PR commit>. If the count is not 1, do not push.`,
    `Then git push --force-with-lease origin HEAD:${head} and reply with the conflicted files and the final hash only.`,
  ].join(" ");
}

function humanOpenThreads(pullRequest) {
  const own = pullRequest.author?.login;
  return (pullRequest.reviewThreads?.nodes ?? []).filter((thread) => {
    const author = thread.comments?.nodes?.[0]?.author;
    return !thread.isResolved && originOf(author) === "human" && (!own || author?.login !== own);
  }).length;
}

function validatePrompt(pullRequest, folder, repo) {
  const { number, url, headRefName: head, baseRefName: base } = pullRequest;
  const login = pullRequest.author?.login ?? "";
  return [
    `Validate the HUMAN reviewers' unresolved review comments on PR ${url}, judge each one against the intent of the PR, then STOP and let me decide what to do. Do not fix anything yourself.`,
    `READ-ONLY until I answer: do not edit files, commit, amend, push, rebase, create worktrees that change the PR, post replies or comments, resolve or unresolve threads, dismiss reviews, or run code formatters. Only gh reads (gh pr view, gh pr diff, gh api graphql queries) and reading code are allowed. No MCPs, no CI checks. Leave ${folder} untouched; to read code at the PR head use gh api, gh pr diff, or git show on origin/${head} after git fetch origin.`,
    `Read the PR title and body with gh pr view ${number} --json title,body,baseRefName,headRefName and the change with gh pr diff ${number} (run from ${folder}, use gh -R ${repo} or the URL if needed).`,
    `Fetch the review threads with gh api graphql (reviewThreads: id, isResolved, isOutdated, path, line, comments with author login, __typename and body) and keep only the unresolved threads whose first comment was written by a human: author __typename is User, login does not match ${botPattern()}, and login is not the PR author${login ? ` (${login})` : ""}. Include the replies already in the thread as context.`,
    `Human reviewers know things the code does not show: product decisions, history, other systems, team conventions, production behavior. So treat each human comment as probably right and look for what they see before looking for reasons to reject it. Extract the PR intent from its description first (base ${base}), then judge each comment against that intent AND the actual code in the diff (read the referenced files and lines).`,
    `Verdict per thread: VALID (a real defect or gap relative to the intent), INVALID (wrong, already handled, or contradicts the intent; say what evidence refutes it) or OUT OF SCOPE (outside what this PR is meant to do; say where it should go instead). When the answer depends on context you cannot see in the repository, say so explicitly and name what you would need to know, rather than guessing. Give a confidence (high / medium / low), 1-2 sentences of evidence citing file and line, and the action you would recommend (fix / reply / resolve / skip) with what the fix or reply would say.`,
    `Finish with the PR intent in one line, then a table: # | thread (path:line) | reviewer | claim | verdict | confidence | evidence | recommended action. Then ask me, thread by thread or all at once, what to do for each (fix, reply, resolve or skip), and wait for my answer. Only after I answer may you act, and only on what I chose.`,
  ].join(" ");
}

// The AI reviewers, as a regular expression an agent can apply to a login.
const botPattern = () => `/^(${config().reviewBots.join("|")})/i`;

function reviewPrompt(pullRequest, folder, repo) {
  const { number, url, headRefName: head } = pullRequest;
  const fork = pullRequest.headRepository?.nameWithOwner !== repo;
  const worktree = `/tmp/worktrees/${folder.split("/").pop()}/review-pr-${number}`;
  return [
    `Validate the AI reviewers' unresolved comments on PR ${url} against the intent of the PR description, then carry out the recommended action for every thread yourself.`,
    `Never ask me anything and never wait for confirmation: decide, act and report. When unsure between acting on code and only replying, choose the reply. No MCPs, no CI checks. Leave ${folder} untouched and never run the code formatter.`,
    `Read the PR title and body with gh pr view ${number} --json title,body,baseRefName,headRefName and the change with gh pr diff ${number} (run from ${folder}, use gh -R or the URL if needed).`,
    `Fetch the review threads with gh api graphql (reviewThreads: id, isResolved, isOutdated, path, line, comments with author login, __typename and body) and keep only the unresolved threads whose first comment was written by a bot (author __typename is Bot) with a login that matches ${botPattern()}.`,
    `Extract the intent and scope from the PR description first. Then judge each comment against that intent AND the actual code in the diff (read the referenced files and lines).`,
    `Verdict per thread: VALID (a real defect or gap relative to the intent), INVALID (wrong, already handled, or contradicts the intent) or OUT OF SCOPE (outside what this PR is meant to do). Keep 1-2 sentences of evidence citing file and line.`,
    `Recommended action per verdict: VALID -> fix; INVALID or OUT OF SCOPE -> reply and resolve. Apply it immediately.`,
    fork
      ? `This PR comes from a fork: do not edit or push code; treat every VALID thread as reply only (say the fix is needed and why) and leave it unresolved.`
      : `Fixes: git fetch origin, then use a detached worktree at ${worktree} from origin/${head} (mkdir -p its parent; reuse if clean). Fix every VALID thread at its root cause with the smallest complete change and the project's conventions, run only a focused local check relevant to the change when one exists, and fix other instances of the same problem the PR contains. ${singleCommit()
        ? `The PR must stay exactly ONE commit: git commit --amend --no-edit, never add commits; if git rev-list --count origin/${pullRequest.baseRefName}..HEAD is not 1 after the amend, do not push and say so. Then git push --force-with-lease origin HEAD:${head}.`
        : `Leave the PR's commits as they are and put the fixes in one new commit, with a message in the style of the others. Then git push origin HEAD:${head}, never forced; if it is rejected, do not push and say so.`}`,
    `Replies: post one short reply per thread with gh api graphql (addPullRequestReviewThreadReply). VALID -> what changed and the pushed commit hash; INVALID or OUT OF SCOPE -> the evidence. Then resolve the thread (resolveReviewThread) except fork VALID threads and any VALID thread whose fix was not pushed. Keep process notes and internal identifiers out of replies. Never dismiss a review or edit someone else's comment.`,
    `Finish with the PR intent in one line, then a table: thread (path:line), reviewer's claim, verdict, evidence, action taken (fixed / replied and resolved / replied only / skipped), plus the final commit hash or that nothing was pushed.`,
  ].join(" ");
}

function mergeMethod(repository) {
  if (repository?.squashMergeAllowed) return "--squash";
  if (repository?.mergeCommitAllowed) return "--merge";
  if (repository?.rebaseMergeAllowed) return "--rebase";
  return null;
}

function loadJson(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "null");
    return value && typeof value === typeof fallback ? value : fallback;
  } catch { return fallback; }
}

function errorMessage(error) {
  return error?.message ?? String(error);
}

function threadCounts(pullRequest) {
  const summary = reviewSummary(pullRequest);
  return { human: humanOpenThreads(pullRequest), ai: summary.ai?.comments ?? 0, bot: summary.bot?.comments ?? 0 };
}

function lensOf(pullRequest) {
  if (pullRequest.isDraft) return "draft";
  const { human, ai, bot } = threadCounts(pullRequest);
  if (ciFailing(pullRequest) || pullRequest.mergeable === "CONFLICTING" || pullRequest.reviewDecision === "CHANGES_REQUESTED" || human + ai + bot > 0) return "needs";
  return pullRequest.reviewDecision === "APPROVED" ? "ready" : "waiting";
}

function needsReason(pullRequest) {
  if (ciFailing(pullRequest)) return 0;
  if (pullRequest.mergeable === "CONFLICTING") return 1;
  if (pullRequest.reviewDecision === "CHANGES_REQUESTED") return 2;
  return threadCounts(pullRequest).human > 0 ? 3 : 4;
}

const cardOf = (title) => (on("tracker") ? titleId(title, config().tracker) : null);
// A title without the card id in front of it.
const bare = (title) => (cardOf((title ?? "").trim()) ? title.trim().replace(/^\[[^\]]*\]\s*/, "") : (title ?? "").trim());
const cleanTitle = (title) => bare(title) || "(untitled)";
const shortRepo = (repo) => (repo ?? "").split("/").pop();

// What there is to know about a pull request, the most pressing first.
function factsOf(pullRequest) {
  const { human, ai } = threadCounts(pullRequest);
  const commits = commitCount(pullRequest);
  const rollup = checkRollup(pullRequest)?.state;
  const facts = [];
  if (pullRequest.mergeable === "CONFLICTING") facts.push(["Conflicts", "bad"]);
  if (ciFailing(pullRequest)) facts.push(["Checks failed", "bad"]);
  else if (rollup === "PENDING" || rollup === "EXPECTED") facts.push(["Checks running"]);
  if (pullRequest.reviewDecision === "CHANGES_REQUESTED") facts.push(["Changes requested", "bad"]);
  if (human) facts.push([`💬 ${human}`]);
  if (ai) facts.push([`🤖 ${ai}`]);
  if (pullRequest.reviewDecision === "APPROVED") facts.push(["Approved", "ok"]);
  else if (!pullRequest.isDraft && pullRequest.reviewDecision === "REVIEW_REQUIRED") facts.push(["Needs review"]);
  if (commits > 1) facts.push([`${commits} commits`, singleCommit() ? "warn" : undefined]);
  if (pullRequest.isDraft) facts.push(["Draft"]);
  return facts;
}

// What can be done, the next step first. An optional one is never the row's button.
function availableActions(pullRequest) {
  const conflicting = pullRequest.mergeable === "CONFLICTING";
  const several = commitCount(pullRequest) > 1;
  const single = singleCommit();
  const { human, ai } = threadCounts(pullRequest);
  const rebase = on("prRebaseAgent") && several && !conflicting
    && { action: "rebase", label: "Rebase", kind: "info", icon: "commit", hint: "An agent makes it one commit on the latest base, and force-pushes", optional: !single };
  return [
    on("prRebaseAgent") && conflicting && { action: "rebase", label: "Fix conflicts", kind: "bad", icon: "merge", hint: "An agent rebases the branch, and force-pushes" },
    single && rebase,
    ciFailing(pullRequest) && failedRunIds(pullRequest).length > 0 && { action: "rerun", label: "Retry checks", kind: "bad", icon: "refresh", hint: "Runs only the failed checks again" },
    on("prValidateAgent") && human > 0 && { action: "validate", label: "Review comments", kind: "info", icon: "chat", hint: "An agent checks what people said, then asks you" },
    on("prReviewAgent") && ai > 0 && { action: "review", label: "Answer AI", kind: "info", icon: "bot", hint: `An agent fixes, ${single ? "force-pushes" : "pushes"} and replies without asking again` },
    pullRequest.isDraft && { action: "ready", label: "Mark ready", kind: "ok", icon: "eye", hint: "Asks for reviews" },
    !pullRequest.isDraft && pullRequest.reviewDecision === "APPROVED" && !(single && several) && { action: "merge", label: "Merge", kind: "ok", icon: "merge", hint: `Merges into ${pullRequest.baseRefName}` },
    !single && rebase,
  ].filter(Boolean);
}
const CLOSE = { action: "close", label: "Close", kind: "bad", hint: "Closes it without merging" };

function matchesQuery(pullRequest, tokens) {
  const haystack = `${pullRequest.title} #${pullRequest.number} ${pullRequest.headRefName} ${pullRequest.baseRefName} ${pullRequest.repository?.nameWithOwner} ${pullRequest.author?.login}`.toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

export default class PullRequests extends View {
  init(_props, cx) {
    this.pullRequests = [];
    this.groups = [];
    this.loading = false;
    this.hasLoaded = false;
    this.error = null;
    this.notice = null;
    this.confirming = null;
    this.busy = null;
    this.zoom = Math.min(2, Math.max(0.7, Number(localStorage.getItem("zoom")) || 1.2));
    try { this.collapsed = new Set(JSON.parse(localStorage.getItem("collapsed") ?? "[]")); } catch { this.collapsed = new Set(); }
    const savedFilter = loadJson("filter", {});
    this.filter = { repo: savedFilter.repo ?? null, lens: LENSES.some(({ id }) => id === savedFilter.lens) ? savedFilter.lens : "all" };
    this.groupBy = [...GROUP_BYS, SPACE_GROUP_BY].some(([id]) => id === localStorage.getItem("groupBy")) ? localStorage.getItem("groupBy") : "status";
    this.query = "";
    this.expanded = new Set();
    this.names = loadJson("names", {});
    this.userGroups = loadJson("groups", []);
    this.assign = loadJson("assign", {});
    if (!Array.isArray(this.userGroups)) this.userGroups = [];
    this.collapsedGroups = new Set(loadJson("collapsedGroups", []));
    this.handle = cx.focus_handle();
    this.input = InputState.new({});
    this.input.on("submit", (_e, cx) => this.commitEdit(cx));
    this.search = InputState.new({ placeholder: "Search title, #number, branch" });
    this.search.on("change", (_e, cx) => { this.query = this.search.value(); cx.notify(); });
    this.editing = null;
    this.open = null;
    this.page = null;
    this.removingGroup = null;
    this.refreshing = new Set();
    const savedPeriod = Number(localStorage.getItem("period"));
    this.periodMin = localStorage.getItem("period") !== null && PERIODS_MIN.includes(savedPeriod) ? savedPeriod : DEFAULT_PERIOD_MIN;
    this.timer = null;
    this.ownerOn = false;
    this.suggest = {};
    this.spaceSig = "";
    this.pendingSig = "";
    this.scope = SCOPES.some(([id]) => id === localStorage.getItem("scope")) ? localStorage.getItem("scope") : "space";
    if (checking()) return;
    this.refresh(cx);
    this.startTimer(cx);
    cx.timer.every(2000, (cx) => { this.follow(cx); this.watchSpaces(cx); });
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        const scope = /^scope-(space|all|orphans)$/.exec(command)?.[1];
        if (scope && this.ownerOn) this.setScope(scope, cx);
      }
    });
  }

  // The configuration may change while the panel is open: a new organization or the
  // panel turned on again is a new search.
  follow(cx) {
    const search = on("prPanel") ? prSearch(config()) : null;
    if (search && search !== this.searched && !this.loading) this.refresh(cx, true);
    this.searched = search;
    this.readOwnership(cx);
  }

  readOwnership(cx) {
    const own = on("prOwnership");
    if (!own && this.groupBy === "space") this.groupBy = "repo";
    if (own === this.ownerOn) return;
    this.ownerOn = own;
    if (own) this.syncOwners();
    cx.notify();
  }

  activeSpaceId() {
    return spaces().find((s) => s.active)?.id ?? null;
  }

  setScope(scope, cx) {
    this.scope = scope;
    this.open = null;
    localStorage.setItem("scope", scope);
    cx.notify();
  }

  syncOwners() {
    if (!this.ownerOn || !this.hasLoaded || !spaces().length || !machines().every((m) => m.layout === "ready")) return;
    const units = toUnits(this.groups).map((unit) => {
      const members = unit.stacked ? unit.group.members : [unit.member];
      return { ids: unit.ids, prs: members.map((m) => ({ id: idOf(m.pullRequest), title: m.pullRequest.title, head: m.pullRequest.headRefName })) };
    });
    const next = resolve(units, spaceInfos(), ownState(), Date.now(), on("tracker") ? config().tracker : null);
    this.suggest = next.suggest;
    saveOwn(next);
    const opened = next.lost.filter((id) => sharedObject("pr.snap")[id]);
    if (opened.length) notify({ title: "Space closed with open pull requests", body: `${opened.length} PR${opened.length > 1 ? "s" : ""} from \u201c${next.notes[opened[0]]?.space ?? "a closed space"}\u201d ${opened.length > 1 ? "are" : "is"} now unassigned.`, level: "warning" });
    const snap = Object.fromEntries(this.pullRequests.map((pr) => [idOf(pr), { n: pr.number, r: shortRepo(pr.repository?.nameWithOwner), t: cleanTitle(pr.title) }]));
    if (JSON.stringify(snap) !== JSON.stringify(sharedObject("pr.snap"))) setShared("pr.snap", snap);
  }

  watchSpaces(cx) {
    if (!this.ownerOn || !this.hasLoaded) return;
    const sig = JSON.stringify(spaceInfos());
    if (sig !== this.pendingSig) { this.pendingSig = sig; return; }
    if (sig === this.spaceSig) return;
    this.spaceSig = sig;
    this.syncOwners();
    cx.notify();
  }

  moveToSpace(ids, spaceId, cx) {
    saveOwn(move(ownState(), ids, spaceId));
    this.suggest = Object.fromEntries(Object.entries(this.suggest).filter(([id]) => !ids.includes(id)));
    this.open = null;
    cx.notify();
  }

  ownerOfIds(ids) {
    return ownerOfUnit({ ids }, ownState().owner);
  }

  scopeCounts() {
    const active = this.activeSpaceId();
    const owner = ownState().owner;
    const counts = { space: 0, all: this.pullRequests.length, orphans: 0 };
    for (const pr of this.pullRequests) {
      const space = owner[idOf(pr)];
      if (!space) counts.orphans += 1;
      else if (space === active) counts.space += 1;
    }
    return counts;
  }

  cardComplete() {
    const active = this.activeSpaceId();
    if (!this.ownerOn || this.scope !== "space" || !this.hasLoaded || !active || !ownState().had[active]) return null;
    const owner = ownState().owner;
    return this.pullRequests.some((pr) => owner[idOf(pr)] === active) ? null : active;
  }

  renderScope(t) {
    const counts = this.scopeCounts();
    const segment = (id, label) => {
      const on = this.scope === id;
      return h_flex().id(`scope-${id}`).flex_1().min_w(0).h(this.fs(22)).gap(5).items_center().justify_center().rounded(6)
        .text_size(this.fs(10.5)).text_color(on ? t.foreground : t.muted).when(on, (el) => el.bg(t.hover))
        .when(!on, (el) => el.hover((style) => style.text_color(t.foreground))).cursor_pointer()
        .on_click((_event, cx) => { cx.stop_propagation(); this.setScope(id, cx); })
        .child(label).child(div().text_color(t.dim).child(`${counts[id]}`));
    };
    return h_flex().w_full().flex_none().p(2).rounded(8).border_1().border_color(t.border).bg(t.chrome)
      .children(SCOPES.map(([id, label]) => segment(id, label)));
  }

  inScope(ids) {
    if (!this.ownerOn) return true;
    const owner = this.ownerOfIds(ids);
    if (this.scope === "orphans") return !owner;
    return this.scope === "all" || owner === this.activeSpaceId();
  }

  // A message at the bottom of the panel. It goes away by itself; an error waits to be closed.
  say(cx, text, { error = false, tab = null } = {}) {
    const notice = { text, error, tab };
    this.notice = notice;
    if (!error) cx.timer.after(TOAST_MS, (cx) => { if (this.notice === notice) { this.notice = null; cx.notify(); } });
    cx.notify();
  }

  showTab(name, cx) {
    this.notice = null;
    for (const space of spaces()) {
      const tab = (space.tabs ?? []).find((x) => x.name === name);
      if (!tab) continue;
      run("space.select", { id: space.id });
      run("tab.select", { id: tab.id });
    }
    cx.notify();
  }

  startTimer(cx) {
    this.timer?.cancel();
    this.timer = null;
    if (this.periodMin <= 0) return;
    this.timer = cx.timer.every(this.periodMin * 60 * 1000, (cx) => {
      if (window()?.visible !== false) this.refresh(cx, true);
    });
  }

  setPeriod(min, cx) {
    if (!PERIODS_MIN.includes(min)) return;
    this.periodMin = min;
    this.open = null;
    localStorage.setItem("period", String(min));
    this.startTimer(cx);
    cx.notify();
  }

  fs(n) {
    return Math.round(n * this.zoom * 10) / 10;
  }

  setZoom(delta, cx) {
    this.zoom = Math.min(2, Math.max(0.7, Math.round((this.zoom + delta) * 10) / 10));
    localStorage.setItem("zoom", String(this.zoom));
    cx.notify();
  }

  saveCollapsed() {
    localStorage.setItem("collapsed", JSON.stringify([...this.collapsed]));
  }

  toggleStack(key, cx) {
    if (!this.collapsed.delete(key)) this.collapsed.add(key);
    this.saveCollapsed();
    cx.notify();
  }

  setFilter(patch, cx) {
    this.filter = { ...this.filter, ...patch };
    localStorage.setItem("filter", JSON.stringify(this.filter));
    cx.notify();
  }

  setGroupBy(groupBy, cx) {
    this.groupBy = groupBy;
    this.open = null;
    localStorage.setItem("groupBy", groupBy);
    cx.notify();
  }

  toggleMenu(key, cx) {
    this.open = this.open === key ? null : key;
    this.page = null;
    cx.notify();
  }

  toggleExpanded(id, cx) {
    this.open = null;
    if (!this.expanded.delete(id)) this.expanded.add(id);
    cx.notify();
  }

  toggleAllStacks(cx) {
    const keys = this.groups.filter((group) => group.stacked && (!this.filter.repo || group.root.repository?.nameWithOwner === this.filter.repo)).map((group) => group.key);
    if (keys.every((key) => this.collapsed.has(key))) keys.forEach((key) => this.collapsed.delete(key));
    else keys.forEach((key) => this.collapsed.add(key));
    this.saveCollapsed();
    cx.notify();
  }

  saveStore() {
    localStorage.setItem("names", JSON.stringify(this.names));
    localStorage.setItem("groups", JSON.stringify(this.userGroups));
    localStorage.setItem("assign", JSON.stringify(this.assign));
    localStorage.setItem("collapsedGroups", JSON.stringify([...this.collapsedGroups]));
  }

  pruneStore() {
    const open = new Set(this.pullRequests.map(idOf));
    this.names = pruneToOpen(this.names, open);
    this.assign = pruneToOpen(this.assign, open);
    const known = new Set(this.userGroups.map((g) => g.id));
    this.assign = Object.fromEntries(Object.entries(this.assign).filter(([, gid]) => known.has(gid)));
    this.saveStore();
  }

  stackName(unit) {
    return pick(this.names, unit.ids) ?? defaultStackName(unit.group);
  }

  startEdit(target, current, cx) {
    this.editing = target;
    this.open = null;
    this.input.set_value(current);
    this.input.focus();
    this.input.set_selected_range({ start: 0, end: current.length });
    cx.timer.after(300, () => this.input.focus());
    cx.notify();
  }

  commitEdit(cx) {
    const edit = this.editing;
    if (!edit) return;
    const text = this.input.value().trim();
    if (edit.kind === "stack") {
      for (const id of edit.ids) delete this.names[id];
      if (text) for (const id of edit.ids) this.names[id] = text;
    } else if (text) {
      const group = this.userGroups.find((g) => g.id === edit.id);
      if (group) group.name = text;
    }
    this.editing = null;
    this.saveStore();
    cx.notify();
  }

  cancelEdit(cx) {
    this.editing = null;
    cx.notify();
  }

  addGroup(cx, unit = null) {
    const id = `g${Date.now().toString(36)}`;
    this.userGroups.push({ id, name: NEW_GROUP });
    if (unit) this.moveUnit(unit, id, cx, true);
    if (this.groupBy !== "mine") this.setGroupBy("mine", cx);
    this.collapsedGroups.delete(id);
    this.saveStore();
    this.startEdit({ kind: "group", id }, NEW_GROUP, cx);
  }

  moveUnit(unit, groupId, cx, silent = false) {
    for (const id of unit.ids) delete this.assign[id];
    if (groupId) for (const id of unit.ids) this.assign[id] = groupId;
    this.open = null;
    this.saveStore();
    if (!silent) cx.notify();
  }

  removeGroup(id, cx) {
    this.userGroups = this.userGroups.filter((g) => g.id !== id);
    this.assign = Object.fromEntries(Object.entries(this.assign).filter(([, gid]) => gid !== id));
    this.collapsedGroups.delete(id);
    this.removingGroup = null;
    this.saveStore();
    cx.notify();
  }

  toggleGroup(id, cx) {
    if (!this.collapsedGroups.delete(id)) this.collapsedGroups.add(id);
    this.saveStore();
    cx.notify();
  }

  refresh(cx, silent = false, repo = null) {
    if (this.loading || (silent && this.busy)) return;
    this.loading = true;
    this.error = null;
    if (!silent) this.notice = null;
    cx.notify();

    cx.spawn(async (cx) => {
      try {
        await loadConfig(io);
        if (!on("prPanel")) return;
        this.readOwnership(cx);
        const search = prSearch(config(), repo);
        if (!repo) this.searched = search;
        const result = await exec("gh", [
          "api",
          "graphql",
          "--paginate",
          "--slurp",
          "-f",
          `query=${searchQuery(search)}`,
        ], { timeout: 45000 });
        if (result.code !== 0) {
          throw new Error((result.stderr || result.stdout || `gh exited ${result.code}`).trim());
        }

        const fetched = parsePullRequests(result.stdout);
        const pullRequests = repo
          ? [...this.pullRequests.filter((pr) => pr.repository?.nameWithOwner !== repo), ...fetched]
          : fetched;
        this.pullRequests = pullRequests;
        this.groups = groupPullRequests(pullRequests);
        this.pruneStore();
        this.syncOwners();
        if (this.filter.repo && !pullRequests.some((pr) => pr.repository?.nameWithOwner === this.filter.repo)) {
          this.setFilter({ repo: null }, cx);
        }
        this.hasLoaded = true;
      } catch (error) {
        this.error = `Could not load open PRs: ${errorMessage(error)}`;
      } finally {
        this.loading = false;
        cx.notify();
      }
    });
  }

  refreshOne(pullRequest, cx) {
    const id = pullRequest.id;
    if (this.refreshing.has(id)) return;
    this.refreshing.add(id);
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const result = await exec("gh", ["api", "graphql", "-f", `query=${PR_NODE_QUERY}`, "-f", `id=${id}`], { timeout: 30000 });
        if (result.code !== 0) throw new Error((result.stderr || result.stdout || `gh exited ${result.code}`).trim());
        const body = JSON.parse(result.stdout);
        if (body.errors?.length) throw new Error(body.errors[0].message ?? "GitHub GraphQL request failed.");
        const node = body.data?.node;
        const open = node?.state === "OPEN";
        this.pullRequests = this.pullRequests.flatMap((pr) => (pr.id !== id ? [pr] : open ? [node] : []));
        this.groups = groupPullRequests(this.pullRequests);
        this.syncOwners();
        if (!open) this.say(cx, `#${pullRequest.number} is no longer open.`);
      } catch (error) {
        this.say(cx, `Could not refresh #${pullRequest.number}: ${errorMessage(error)}`, { error: true });
      }
      this.refreshing.delete(id);
      cx.notify();
    });
  }

  openPullRequest(pullRequest, cx) {
    const url = pullRequest.url ?? "";
    if (!/^https:\/\/[^/\s]+\/.+/i.test(url)) {
      this.say(cx, "This pull request does not have a valid HTTPS link.", { error: true });
      cx.notify();
      return;
    }

    try {
      cx.open_url(url);
      this.notice = null;
    } catch (error) {
      this.say(cx, `Could not open PR: ${errorMessage(error)}`, { error: true });
    }
    cx.notify();
  }

  copyLink(pullRequest, cx) {
    const title = bare(pullRequest.title);
    const text = `${pullRequest.url ?? ""} - ${title}`;
    try {
      cx.write_to_clipboard(text);
      this.say(cx, `Copied the link of #${pullRequest.number}`);
    } catch (error) {
      this.say(cx, `Could not copy link: ${errorMessage(error)}`, { error: true });
    }
    cx.notify();
  }

  // `at` says where the question goes: the row, or the table of the opened row.
  askAction(pullRequest, action, cx, at = "row") {
    this.confirming = { id: pullRequest.id, action, at };
    cx.notify();
  }

  spawnRebase(pullRequest, cx) {
    const repo = pullRequest.repository?.nameWithOwner;
    this.confirming = null;
    if (pullRequest.headRepository?.nameWithOwner !== repo) {
      this.say(cx, `#${pullRequest.number} comes from a fork; rebase it by hand.`, { error: true });
      cx.notify();
      return;
    }
    this.busy = pullRequest.id;
    this.notice = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const folder = await findClone(repo);
        run("tab.new", {
          name: `rebase #${pullRequest.number}`, folder, focus: false,
          argv: agentCommand(config().ai.pullRequests, rebasePrompt(pullRequest, folder)),
        });
        this.say(cx, `${pullRequest.mergeable === "CONFLICTING" ? "Fixing the conflicts of" : "Rebasing"} #${pullRequest.number} in a new tab`, { tab: `rebase #${pullRequest.number}` });
      } catch (error) {
        this.say(cx, `Could not start rebase agent for #${pullRequest.number}: ${errorMessage(error)}`, { error: true });
      }
      this.busy = null;
      cx.notify();
    });
  }

  spawnReview(pullRequest, cx) {
    const repo = pullRequest.repository?.nameWithOwner;
    this.confirming = null;
    this.busy = pullRequest.id;
    this.notice = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const folder = await findClone(repo);
        run("tab.new", {
          name: `ai reviews #${pullRequest.number}`, folder, focus: false,
          argv: agentCommand(config().ai.pullRequests, reviewPrompt(pullRequest, folder, repo)),
        });
        this.say(cx, `Answering the AI reviews of #${pullRequest.number} in a new tab`, { tab: `ai reviews #${pullRequest.number}` });
      } catch (error) {
        this.say(cx, `Could not start the AI review agent for #${pullRequest.number}: ${errorMessage(error)}`, { error: true });
      }
      this.busy = null;
      cx.notify();
    });
  }

  spawnValidate(pullRequest, cx) {
    const repo = pullRequest.repository?.nameWithOwner;
    this.confirming = null;
    this.busy = pullRequest.id;
    this.notice = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const folder = await findClone(repo);
        run("tab.new", {
          name: `validate #${pullRequest.number}`, folder, focus: false,
          argv: agentCommand(config().ai.pullRequests, validatePrompt(pullRequest, folder, repo)),
        });
        this.say(cx, `Reviewing the comments on #${pullRequest.number} in a new tab`, { tab: `validate #${pullRequest.number}` });
      } catch (error) {
        this.say(cx, `Could not start the validation for #${pullRequest.number}: ${errorMessage(error)}`, { error: true });
      }
      this.busy = null;
      cx.notify();
    });
  }

  rerunFailedChecks(pullRequest, cx) {
    const repo = pullRequest.repository?.nameWithOwner;
    const ids = failedRunIds(pullRequest);
    this.confirming = null;
    this.busy = pullRequest.id;
    this.notice = null;
    cx.notify();
    cx.spawn(async (cx) => {
      const failures = [];
      for (const id of ids) {
        const result = await exec("gh", ["run", "rerun", id, "--failed", "-R", repo], { timeout: 30000 })
          .catch((error) => ({ code: 1, stderr: errorMessage(error) }));
        if (result.code !== 0) failures.push(`run ${id}: ${(result.stderr || result.stdout || `gh exited ${result.code}`).trim()}`);
      }
      this.busy = null;
      if (failures.length < ids.length) this.refresh(cx);
      if (failures.length) this.say(cx, `Could not retry ${failures.length} of ${ids.length} failed runs of #${pullRequest.number}: ${failures.join("; ")}`, { error: true });
      else this.say(cx, `Retrying ${ids.length} failed ${ids.length === 1 ? "run" : "runs"} of #${pullRequest.number}`);
      cx.notify();
    });
  }

  runAction(pullRequest, action, cx) {
    if (action === "rebase") return this.spawnRebase(pullRequest, cx);
    if (action === "rerun") return this.rerunFailedChecks(pullRequest, cx);
    if (action === "review") return this.spawnReview(pullRequest, cx);
    if (action === "validate") return this.spawnValidate(pullRequest, cx);
    const repository = pullRequest.repository;
    const method = action === "merge" ? mergeMethod(repository) : null;
    if (action === "merge" && !method) {
      this.say(cx, `${repository?.nameWithOwner} allows no merge method.`, { error: true });
      this.confirming = null;
      cx.notify();
      return;
    }
    const args = {
      merge: ["pr", "merge", pullRequest.url, method],
      close: ["pr", "close", pullRequest.url],
      ready: ["pr", "ready", pullRequest.url],
    }[action];
    const done = { merge: "Merged", close: "Closed", ready: "Marked ready" }[action];
    this.confirming = null;
    this.busy = pullRequest.id;
    this.notice = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        let ghArgs = args;
        if (action === "merge") {
          const configured = await exec("git", ["config", "--global", "user.email"], { timeout: 5000 });
          const email = configured.code === 0 ? (configured.stdout || "").trim() : "";
          if (email) ghArgs = [...args, "--author-email", email];
        }
        const result = await exec("gh", ghArgs, { timeout: 60000 });
        if (result.code !== 0) throw new Error((result.stderr || result.stdout || `gh exited ${result.code}`).trim());
        this.busy = null;
        this.refresh(cx);
        this.say(cx, `${done}: ${shortRepo(repository?.nameWithOwner)} #${pullRequest.number}`);
      } catch (error) {
        this.busy = null;
        this.say(cx, `Could not ${action} #${pullRequest.number}: ${errorMessage(error)}`, { error: true });
      }
      cx.notify();
    });
  }

  badge(label, kind, t) {
    const fg = PAL[kind] ?? t.muted;
    const bd = ["bad", "ok", "info"].includes(kind) ? `${PAL[kind]}${LINE}` : t.border;
    return div().flex_none().px(5).py(1).rounded(9).border_1().border_color(bd).bg(t.chrome)
      .text_size(this.fs(9)).text_color(fg).child(label);
  }

  lensColor(lens, t) {
    return LENSES.find((entry) => entry.id === lens)?.color ?? t.dim;
  }

  icon(name, size, color) {
    return svg(`mods/pull-requests/${name}.svg`).size(this.fs(size)).flex_none().text_color(color);
  }

  // An outline in the color of what it does; `solid` is the answer to a question.
  button(id, label, color, t, onClick, { hint = null, solid = false } = {}) {
    return div().id(id).h(this.fs(20)).px(8).flex().items_center().flex_none().rounded(5).border_1()
      .border_color(solid ? t.solid : PAL_LINES.has(color) ? `${color}${LINE}` : t.border)
      .text_size(this.fs(10)).text_color(solid ? t.solid_foreground : color).cursor_pointer()
      .when(solid, (el) => el.bg(t.solid).hover((style) => style.opacity(0.88)))
      .when(!solid, (el) => el.hover((style) => style.bg(PAL_LINES.has(color) ? `${color}${TINT}` : t.hover)))
      .when(Boolean(hint), (el) => el.tooltip(hint))
      .on_click((_event, cx) => { cx.stop_propagation(); onClick(cx); }).child(label);
  }

  iconTrigger(id, name, hint, t, active, onClick) {
    return div().id(id).size(this.fs(24)).flex().items_center().justify_center().flex_none().rounded(6)
      .when(active, (el) => el.bg(t.hover)).hover((style) => style.bg(t.hover)).cursor_pointer().tooltip(hint)
      .on_click((_event, cx) => { cx.stop_propagation(); onClick(cx); })
      .child(this.icon(name, 13, active ? t.foreground : t.muted));
  }

  menuItem(id, label, color, action, t, on, icon = null, more = false) {
    return h_flex().id(id).w_full().h(this.fs(24)).px(8).gap(6).items_center().flex_none().rounded(4)
      .text_size(this.fs(11)).text_color(color).hover((style) => style.bg(t.hover)).cursor_pointer()
      .on_click((_event, cx) => { cx.stop_propagation(); this.open = null; action(cx); cx.notify(); })
      .when(on !== undefined, (el) => el.child(div().w(10).flex_none().text_color(PAL.ok).child(on ? "✓" : "")))
      .when(Boolean(icon), (el) => el.child(this.icon(icon, 11.5, color === t.foreground ? t.muted : color)))
      .child(div().flex_1().min_w(0).truncate().child(label))
      .when(more, (el) => el.child(this.icon("right", 11, t.dim)));
  }

  menuSeparator(t) {
    return div().w_full().h(1).flex_none().bg(t.border);
  }

  menuLabel(text, t) {
    return div().w_full().px(8).pt(4).flex_none().text_size(this.fs(9)).text_color(t.dim).child(text);
  }

  groupItems(unit, prefix, t) {
    const current = pick(this.assign, unit.ids);
    return [
      this.menuItem(`${prefix}-none`, NO_GROUP, t.foreground, (cx) => this.moveUnit(unit, null, cx), t, !current),
      ...this.userGroups.map((g) => this.menuItem(`${prefix}-${g.id}`, g.name, t.foreground, (cx) => this.moveUnit(unit, g.id, cx), t, current === g.id)),
      this.menuItem(`${prefix}-new`, "New group…", PAL.info, (cx) => this.addGroup(cx, unit), t, false),
    ];
  }

  spaceItems(ids, prefix, t) {
    const current = this.ownerOfIds(ids);
    return spaces().map((s) => this.menuItem(`${prefix}-sp-${s.id}`, shortName(s.name), t.foreground, (cx) => this.moveToSpace(ids, s.id, cx), t, current === s.id));
  }

  // The two "Move to" lines of a menu, and the page each one opens in its place.
  moveItems(key, id, t) {
    const go = (page, label, icon) => this.menuItem(`menu-to-${page}-${id}`, label, t.foreground, () => { this.open = key; this.page = page; }, t, undefined, icon, true);
    return [...(this.ownerOn ? [go("space", "Move to space", "space")] : []), go("group", "Move to group", "folder")];
  }

  movePage(key, id, unit, spaceIds, t) {
    if (this.open !== key || !this.page) return null;
    return [
      this.menuItem(`menu-back-${id}`, this.page === "space" ? "Move to space" : "Move to group", t.muted, () => { this.open = key; this.page = null; }, t, undefined, "left"),
      this.menuSeparator(t),
      ...(this.page === "space" ? this.spaceItems(spaceIds, `spc-${id}`, t) : this.groupItems(unit, `grp-${id}`, t)),
    ];
  }

  spaceBadge(ids, t) {
    const space = spaces().find((s) => s.id === this.ownerOfIds(ids));
    return space ? this.badge(shortName(space.name), "info", t) : this.badge("Unassigned", "warn", t);
  }

  closedNote(ids) {
    const notes = ownState().notes;
    return notes[ids.find((id) => notes[id])]?.space ?? null;
  }

  // The link that gives a space to what has none: the likely one, or a list.
  addToSpace(ids, t) {
    const key = `assign:${ids.join(",")}`;
    const suggested = spaces().find((s) => s.id === this.suggest[ids[0]]);
    const link = (label, onClick) => div().id(`add-${ids.join(",")}`).flex_none().text_color(PAL.info).cursor_pointer()
      .hover((style) => style.text_color(t.foreground))
      .on_click((_event, cx) => { cx.stop_propagation(); onClick(cx); }).child(label);
    if (suggested) return link(`Add to ${shortName(suggested.name)}`, (cx) => this.moveToSpace(ids, suggested.id, cx));
    const items = spaces().map((s) => this.menuItem(`dd-${key}-${s.id}`, shortName(s.name), t.foreground, (cx) => this.moveToSpace(ids, s.id, cx), t));
    return this.popup(key, link("Add to space", (cx) => this.toggleMenu(key, cx)), items, t);
  }

  popup(key, trigger, items, t, width = 200, height = 420) {
    const list = v_flex().id(`popup-list-${key}`).min_w(this.fs(width) / 1.2).max_h(height).overflow_y_scroll().p(4).gap(2)
      .rounded(8).border_1().border_color(t.input).bg(t.popover).children(items);
    return Popup.new(`popup-${key}`, trigger).anchor("top_left").when(this.open === key, (el) => el.content(list));
  }

  menuPopup(key, t, items) {
    const open = this.open === key;
    const trigger = div().id(`more-${key}`).flex_none().h(this.fs(18)).px(5).flex().items_center().rounded(4)
      .text_size(this.fs(13)).text_color(open ? t.foreground : t.dim).when(open, (el) => el.bg(t.hover))
      .hover((style) => style.bg(t.hover).text_color(t.foreground)).cursor_pointer()
      .on_click((_event, cx) => { cx.stop_propagation(); this.toggleMenu(key, cx); }).child("⋯");
    return this.popup(key, trigger, items, t);
  }

  renderRowMenu(pullRequest, primary, t, stackIds = null) {
    const id = String(pullRequest.id);
    const key = `row:${id}`;
    const unit = { key: id, ids: [idOf(pullRequest)] };
    const item = (name, label, color, icon, action) => this.menuItem(`menu-${name}-${id}`, label, color, action, t, undefined, icon);
    const extra = availableActions(pullRequest).filter((entry) => entry.action !== primary?.action);
    return this.menuPopup(key, t, this.movePage(key, id, unit, stackIds ?? unit.ids, t) ?? [
      ...extra.map((entry) => item(`act-${entry.action}`, entry.label, t.foreground, entry.icon, (cx) => this.askAction(pullRequest, entry.action, cx)).tooltip(entry.hint)),
      ...(extra.length ? [this.menuSeparator(t)] : []),
      item("open", "Open in browser", t.foreground, "open", (cx) => this.openPullRequest(pullRequest, cx)),
      item("copy", "Copy link", t.foreground, "link", (cx) => this.copyLink(pullRequest, cx)),
      item("refresh", this.refreshing.has(pullRequest.id) ? "Refreshing…" : "Refresh", t.foreground, "refresh", (cx) => this.refreshOne(pullRequest, cx)),
      this.menuSeparator(t),
      ...this.moveItems(key, id, t),
      this.menuSeparator(t),
      item("close", "Close pull request", PAL.bad, "close", (cx) => this.askAction(pullRequest, "close", cx)),
    ]);
  }

  renderStackMenu(unit, t) {
    const id = unit.group.key;
    const key = `stack:${id}`;
    return this.menuPopup(key, t, this.movePage(key, id, unit, unit.ids, t) ?? [
      this.menuItem(`rename-stack-${id}`, "Rename stack", t.foreground, (cx) => this.startEdit({ kind: "stack", ids: unit.ids }, this.stackName(unit), cx), t, undefined, "pen"),
      this.menuSeparator(t),
      ...this.moveItems(key, id, t),
    ]);
  }

  renderGroupMenu(group, t) {
    return this.menuPopup(`group:${group.id}`, t, [
      this.menuItem(`rename-group-${group.id}`, "Rename group", t.foreground, (cx) => this.startEdit({ kind: "group", id: group.id }, group.name, cx), t, undefined, "pen"),
      this.menuItem(`remove-group-${group.id}`, "Remove group", PAL.bad, (cx) => { this.removingGroup = group.id; cx.notify(); }, t, undefined, "close"),
    ]);
  }

  // The question that takes the place of what was clicked.
  renderConfirm(pullRequest, t) {
    const id = String(pullRequest.id);
    const { action } = this.confirming;
    const { label, hint } = [...availableActions(pullRequest), CLOSE].find((entry) => entry.action === action) ?? { label: action, hint: null };
    return h_flex().flex_none().gap(5)
      .child(this.button(`no-${id}`, "Cancel", t.muted, t, (cx) => { this.confirming = null; cx.notify(); }))
      .child(this.button(`yes-${id}`, `${label}?`, t.foreground, t, (cx) => this.runAction(pullRequest, action, cx), { hint, solid: true }));
  }

  renderActions(pullRequest, t) {
    const id = String(pullRequest.id);
    const row = h_flex().w_full().min_w(0).gap(5).items_center().flex_wrap();
    if (this.busy === pullRequest.id) return row.child(div().text_size(this.fs(10)).text_color(t.dim).child("Working…"));
    if (this.confirming?.id === pullRequest.id && this.confirming.at === "table") return row.child(this.renderConfirm(pullRequest, t));
    const ask = (key, entry) => this.button(key, entry.label, PAL[entry.kind], t, (cx) => this.askAction(pullRequest, entry.action, cx, "table"), { hint: entry.hint });
    return row
      .children(availableActions(pullRequest).map((entry) => ask(`act-${entry.action}-${id}`, entry)))
      .child(this.button(`open-${id}`, "Open", t.foreground, t, (cx) => this.openPullRequest(pullRequest, cx), { hint: "Open in the browser" }))
      .child(this.button(`copy-${id}`, "Copy link", t.foreground, t, (cx) => this.copyLink(pullRequest, cx)))
      .child(this.button(`refresh-${id}`, this.refreshing.has(pullRequest.id) ? "Refreshing…" : "Refresh", t.foreground, t, (cx) => this.refreshOne(pullRequest, cx)))
      .child(ask(`close-${id}`, CLOSE));
  }

  reviewText(pullRequest) {
    const summary = reviewSummary(pullRequest);
    const said = ORIGINS.flatMap((origin) => [
      summary[origin]?.approved ? `${ORIGIN_LABEL[origin]} approved` : null,
      summary[origin]?.changes ? `${ORIGIN_LABEL[origin]} asked for changes` : null,
    ]);
    return [DECISION_LABEL[pullRequest.reviewDecision], ...said].filter(Boolean).join(" · ") || "Not required";
  }

  renderDetails(pullRequest, t) {
    const ids = [idOf(pullRequest)];
    const state = checkRollup(pullRequest)?.state;
    const summary = reviewSummary(pullRequest);
    const note = this.closedNote(ids);
    const line = (label, value) => h_flex().w_full().min_w(0).gap(8)
      .child(div().w(this.fs(58)).flex_none().text_color(t.dim).child(label))
      .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(value));
    return v_flex().w_full().min_w(0).gap(4).pt(9).border_t(1).border_color(t.border).text_size(this.fs(10))
      .child(line("Repository", pullRequest.repository?.nameWithOwner ?? "Unknown"))
      .child(line("Branch", `${pullRequest.headRefName} → ${pullRequest.baseRefName}`))
      .child(line("Checks", ciFailing(pullRequest) ? "Failed" : ["PENDING", "EXPECTED"].includes(state) ? "Running" : state === "SUCCESS" ? "Passed" : "None"))
      .child(line("Review", this.reviewText(pullRequest)))
      .child(line("Comments", ORIGINS.filter((origin) => summary[origin]?.comments).map((origin) => `${summary[origin].comments} from ${ORIGIN_FROM[origin]}`).join(" · ") || "None open"))
      .when(this.ownerOn, (el) => el.child(line("Space", spaces().find((s) => s.id === this.ownerOfIds(ids))?.name ?? (note ? `Unassigned, was in “${note}”` : "Unassigned"))))
      .when(Boolean(cardOf(pullRequest.title)), (el) => el.child(line("Card", cardOf(pullRequest.title))))
      .child(div().w_full().pt(5).child(this.renderActions(pullRequest, t)));
  }

  // Text with a dot between its parts. The dot follows a part, so no line starts with one.
  renderLine(parts, t) {
    return h_flex().w_full().min_w(0).gap_x(5).gap_y(1).pl(15).flex_wrap().items_center().text_size(this.fs(10)).text_color(t.muted)
      .children(parts.map((part, i) => h_flex().flex_none().gap(5).child(part)
        .when(i < parts.length - 1, (el) => el.child(div().text_color(t.dim).child("·")))));
  }

  renderRow(member, t, inStack = false, prevId = null, stackIds = null) {
    const pullRequest = member.pullRequest;
    const id = String(pullRequest.id);
    const ids = [idOf(pullRequest)];
    const expanded = this.expanded.has(id);
    const busy = this.busy === pullRequest.id;
    const asking = this.confirming?.id === pullRequest.id && !(expanded && this.confirming.at === "table");
    const primary = availableActions(pullRequest).find((entry) => !entry.optional);
    const parent = member.parent;
    const parts = factsOf(pullRequest).map(([label, kind]) => div().text_color(PAL[kind] ?? t.muted).child(label));
    if (this.ownerOn && !inStack && this.scope !== "space") {
      const space = spaces().find((s) => s.id === this.ownerOfIds(ids));
      const note = this.closedNote(ids);
      parts.unshift(...(space ? [div().child(shortName(space.name))] : [
        div().id(`unassigned-${id}`).text_color(PAL.warn).when(Boolean(note), (el) => el.tooltip(`Its space, “${note}”, was closed`)).child("Unassigned"),
        this.addToSpace(ids, t),
      ]));
    }
    if (parent && !(inStack && prevId === idOf(parent))) parts.push(div().child(`depends on #${parent.number}`));
    const prefix = this.multiRepo && this.groupBy !== "repo"
      ? `${shortRepo(pullRequest.repository?.nameWithOwner)} #${pullRequest.number}` : `#${pullRequest.number}`;
    return v_flex().id(`pr-${id}`).w_full().min_w(0).gap(7).px(11).py(12).rounded(8).bg(`${t.raised.slice(0, 7)}${FILL}`)
      .hover((style) => style.bg(t.raised)).cursor_pointer()
      .on_click((_event, cx) => this.toggleExpanded(id, cx))
      .child(h_flex().w_full().min_w(0).gap(7).items_center()
        .child(div().w(8).h(8).flex_none().rounded(4).bg(this.lensColor(lensOf(pullRequest), t)))
        .child(div().flex_none().text_size(this.fs(10)).text_color(t.dim).child(prefix))
        .child(div().flex_1().min_w(0).truncate().font_medium().text_size(this.fs(12)).child(cleanTitle(pullRequest.title)))
        .when(busy, (el) => el.child(div().flex_none().text_size(this.fs(10)).text_color(t.dim).child("Working…")))
        .when(asking && !busy, (el) => el.child(this.renderConfirm(pullRequest, t)))
        .when(Boolean(primary) && !asking && !busy, (el) => el.child(this.button(`cta-${id}`, primary.label, PAL[primary.kind], t, (cx) => this.askAction(pullRequest, primary.action, cx), { hint: primary.hint })))
        .child(this.renderRowMenu(pullRequest, primary, t, stackIds)))
      .when(parts.length > 0, (el) => el.child(this.renderLine(parts, t)))
      .when(expanded, (el) => el.child(this.renderDetails(pullRequest, t)));
  }

  renderStack(entry, t) {
    const { unit, lens } = entry;
    const group = unit.group;
    const key = group.key;
    const collapsed = this.collapsed.has(key);
    const editing = this.editing?.kind === "stack" && this.editing.ids[0] === unit.ids[0];
    const prs = group.members.map((member) => member.pullRequest);
    const total = (fn) => prs.reduce((sum, pr) => sum + fn(pr), 0);
    const approved = total((pr) => (pr.reviewDecision === "APPROVED" ? 1 : 0));
    const failing = total((pr) => (ciFailing(pr) ? 1 : 0));
    const conflicts = total((pr) => (pr.mergeable === "CONFLICTING" ? 1 : 0));
    const human = total((pr) => threadCounts(pr).human);
    const ai = total((pr) => threadCounts(pr).ai);
    const badges = [];
    if (conflicts) badges.push([`Conflicts ${conflicts}`, "bad"]);
    if (failing) badges.push([`Checks failed ${failing}`, "bad"]);
    if (human) badges.push([`💬 ${human}`, "human"]);
    if (ai) badges.push([`🤖 ${ai}`, "info"]);
    if (approved) badges.push([`✓ ${approved}/${prs.length}`, "ok"]);
    const header = h_flex().id(`stack-header-${key}`).w_full().min_w(0).h(this.fs(24)).gap(7).items_center().cursor_pointer()
      .on_click((_event, cx) => this.toggleStack(key, cx))
      .child(div().w(10).flex_none().text_size(this.fs(10)).text_color(PAL.info).child(collapsed ? "▸" : "▾"))
      .when(editing, (el) => el.child(this.renderEditor(t)))
      .when(!editing, (el) => el
        .child(div().flex_1().min_w(0).truncate().font_semibold().text_size(this.fs(12)).child(this.stackName(unit)))
        .child(this.badge(`stack · ${prs.length}`, "dim", t))
        .children(this.ownerOn && this.scope !== "space" ? [this.spaceBadge(unit.ids, t)] : [])
        .children(badges.map(([label, kind]) => this.badge(label, kind, t)))
        .child(this.renderStackMenu(unit, t)));
    return h_flex().id(`stack-${key}`).w_full().min_w(0).rounded(8).border_1().border_color(t.border).bg(t.chrome).overflow_hidden()
      .child(div().w(3).flex_none().bg(this.lensColor(lens, t)))
      .child(v_flex().flex_1().min_w(0).gap(6).p(7)
        .child(header)
        .when(this.ownerOn && !this.ownerOfIds(unit.ids), (el) => el.child(this.renderLine([this.addToSpace(unit.ids, t)], t)))
        .when(!collapsed, (el) => el.child(
          v_flex().w_full().min_w(0).ml(6).border_l(2).border_color(`${PAL.info}${LINE}`).gap(6)
            .children(group.members.map((member, i) => h_flex().w_full().min_w(0).items_start()
              .child(div().w(10).h(2).flex_none().mt(this.fs(20)).bg(`${PAL.info}${LINE}`))
              .child(v_flex().flex_1().min_w(0)
                .child(this.renderRow(member, t, true, i > 0 ? idOf(group.members[i - 1].pullRequest) : null, unit.ids)))))),
        ));
  }

  tinyButton(id, label, color, action) {
    const t = theme();
    return div().id(id).h(this.fs(18)).px(6).flex().items_center().flex_none().rounded(4).border_1().border_color(t.border)
      .bg(t.chrome).text_size(this.fs(9)).text_color(color).hover((style) => style.bg(t.hover)).cursor_pointer()
      .on_click((_event, cx) => { cx.stop_propagation(); action(cx); }).child(label);
  }

  renderEditor(t) {
    return h_flex().flex_1().min_w(0).gap(4).items_center()
      .on_click((_event, cx) => cx.stop_propagation())
      .child(Input.new(this.input).flex_1().min_w(0).h(this.fs(20)).px(6).rounded(4).border_1().border_color(t.accent)
        .bg(t.background).text_size(this.fs(11)).text_color(t.foreground))
      .child(this.tinyButton("edit-save", "Save", PAL.ok, (cx) => this.commitEdit(cx)))
      .child(this.tinyButton("edit-cancel", "Cancel", t.muted, (cx) => this.cancelEdit(cx)));
  }

  renderGroupBy(t) {
    const options = this.ownerOn ? [...GROUP_BYS, SPACE_GROUP_BY] : GROUP_BYS;
    return this.popup("groupby", this.iconTrigger("group-by", "group", "Group by", t, this.open === "groupby", (cx) => this.toggleMenu("groupby", cx)), [
      this.menuLabel("Group by", t),
      ...options.map(([id, label]) => this.menuItem(`dd-groupby-${id}`, label, t.foreground, (cx) => this.setGroupBy(id, cx), t, this.groupBy === id)),
    ], t, 170);
  }

  renderFilters(t, { repos, repoCounts, labelOf, stacks, total, counts }) {
    const currentRepo = this.filter.repo;
    const item = (id, label, on, action) => this.menuItem(`flt-${id}`, label, t.foreground, action, t, on);
    const allCollapsed = stacks.every((group) => this.collapsed.has(group.key));
    const lens = (id, label) => item(`lens-${id}`, `${label} ${counts[id]}`, this.filter.lens === id, (cx) => this.setFilter({ lens: id }, cx));
    return this.popup("filters", this.iconTrigger("filters", "filter", "Filters and view", t, this.open === "filters", (cx) => this.toggleMenu("filters", cx)), [
      this.menuLabel("Status", t),
      lens("all", "All"),
      ...LENSES.map(({ id, label }) => lens(id, label)),
      this.menuSeparator(t),
      this.menuLabel("Repository", t),
      item("repo-all", `All ${total}`, !currentRepo, (cx) => this.setFilter({ repo: null }, cx)),
      ...repos.map((repo, i) => item(`repo-${repo}`, `${labelOf(repo, i)} ${repoCounts.get(repo)}`, currentRepo === repo, (cx) => this.setFilter({ repo }, cx))),
      ...(currentRepo ? [this.menuItem("flt-refresh-repo", `Refresh ${shortRepo(currentRepo)} only`, PAL.info, (cx) => this.refresh(cx, false, currentRepo), t, false)] : []),
      this.menuSeparator(t),
      this.menuLabel("View", t),
      ...(stacks.length ? [this.menuItem("flt-stacks", allCollapsed ? "Expand all stacks" : "Collapse all stacks", t.foreground, (cx) => this.toggleAllStacks(cx), t, false)] : []),
      h_flex().w_full().px(8).py(3).gap(6).items_center().flex_none()
        .child(div().flex_1().text_size(this.fs(11)).text_color(t.foreground).child("Text size"))
        .child(this.tinyButton("zoom-out", "A-", t.muted, (cx) => this.setZoom(-0.1, cx)))
        .child(this.tinyButton("zoom-in", "A+", t.muted, (cx) => this.setZoom(0.1, cx))),
      this.menuSeparator(t),
      this.menuLabel("Refresh every", t),
      ...PERIODS_MIN.map((min) => item(`period-${min}`, periodLabel(min), this.periodMin === min, (cx) => this.setPeriod(min, cx))),
    ], t, 220, 620);
  }

  // Search, with the filters behind its icon; what they hide is named below it.
  renderSearch(t, view) {
    const hasQuery = this.query.trim().length > 0;
    const { repo, lens } = this.filter;
    const chip = (id, label, patch) => h_flex().id(id).h(this.fs(20)).px(8).gap(5).items_center().flex_none().rounded(10)
      .border_1().border_color(`${PAL.info}${LINE}`).text_size(this.fs(10)).text_color(t.foreground)
      .hover((style) => style.bg(t.hover)).cursor_pointer().on_click((_event, cx) => this.setFilter(patch, cx))
      .child(label).child(this.icon("close", 9, t.muted));
    const field = h_flex().w_full().h(this.fs(28)).pl(9).pr(2).gap(6).items_center().rounded(8).border_1().border_color(t.border).bg(t.chrome)
      .child(this.icon("search", 12, t.dim))
      .child(Input.new(this.search).flex_1().min_w(0).text_size(this.fs(11)).text_color(t.foreground))
      .when(hasQuery, (el) => el.child(this.iconTrigger("search-clear", "close", "Clear", t, false, (cx) => { this.search.set_value(""); this.query = ""; cx.notify(); })))
      .child(this.renderFilters(t, view));
    return v_flex().w_full().gap(8).child(field)
      .when(Boolean(repo) || lens !== "all", (el) => el.child(h_flex().w_full().gap(6).flex_wrap()
        .when(lens !== "all", (e) => e.child(chip("lens-chip", LENSES.find((x) => x.id === lens).label, { lens: "all" })))
        .when(Boolean(repo), (e) => e.child(chip("repo-chip", shortRepo(repo), { repo: null })))));
  }

  renderToast(t) {
    const { text, error, tab } = this.notice;
    return h_flex().id("toast").absolute().left(10).right(10).bottom(10).gap(8).px(11).py(9).items_center().rounded(8).border_1().border_color(t.input).bg(t.popover).shadow_lg()
      .text_size(this.fs(11)).on_click((_event, cx) => cx.stop_propagation())
      .child(this.icon(error ? "warn" : "check", 13, error ? PAL.bad : PAL.ok))
      .child(div().flex_1().min_w(0).child(text))
      .when(Boolean(tab), (el) => el.child(div().id("toast-tab").flex_none().text_color(PAL.info).cursor_pointer().on_click((_event, cx) => { cx.stop_propagation(); this.showTab(tab, cx); }).child("Show tab")))
      .child(div().id("toast-close").flex_none().p(3).rounded(4).hover((style) => style.bg(t.hover)).cursor_pointer()
        .on_click((_event, cx) => { cx.stop_propagation(); this.notice = null; cx.notify(); }).child(this.icon("close", 11, t.dim)));
  }

  renderDone(t, space) {
    return v_flex().id("prs-done").size_full().items_center().justify_center().gap(6).p(24).text_center().text_size(this.fs(11))
      .child(this.icon("check", 22, PAL.ok))
      .child(div().text_size(this.fs(13)).font_medium().child("All finished"))
      .child(div().text_color(t.muted).child("Every pull request of this space is merged or closed."))
      .child(div().pt(8).child(this.button("card-close", "Close space", t.foreground, t, () => {
        if (on("spaceGuard")) openOverlay({ mod: "space-guard", kind: "dialog", width: 480, height: 280, props: { space } });
        else run("space.close", { id: space });
      })));
  }

  computeView() {
    const tokens = this.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    let entries = toUnits(filterGroups(this.groups, { repo: this.filter.repo })).map((unit) => {
      const members = unit.stacked ? unit.group.members : [unit.member];
      const lens = members.reduce((best, m) => (LENS_RANK[lensOf(m.pullRequest)] < LENS_RANK[best] ? lensOf(m.pullRequest) : best), "draft");
      const reason = lens === "needs" ? Math.min(...members.filter((m) => lensOf(m.pullRequest) === "needs").map((m) => needsReason(m.pullRequest))) : 0;
      return { unit, members, lens, reason, count: members.length, repo: unit.repo, number: Number(members[0].pullRequest.number ?? 0) };
    }).filter((entry) => this.inScope(entry.unit.ids));
    if (tokens.length) entries = entries.filter((entry) => entry.members.some((m) => matchesQuery(m.pullRequest, tokens)));
    const counts = { all: 0, needs: 0, ready: 0, waiting: 0, draft: 0 };
    for (const entry of entries) {
      counts.all += entry.count;
      counts[entry.lens] += entry.count;
    }
    if (this.filter.lens !== "all") entries = entries.filter((entry) => entry.lens === this.filter.lens);
    entries.sort((a, b) => LENS_RANK[a.lens] - LENS_RANK[b.lens] || a.reason - b.reason || a.repo.localeCompare(b.repo) || a.number - b.number);
    return { entries, counts, shown: entries.reduce((n, entry) => n + entry.count, 0) };
  }

  buildSections(entries, narrowed) {
    if (this.groupBy === "status") {
      return LENSES.map((lens) => ({ key: `s:${lens.id}`, label: lens.label, color: lens.color, units: entries.filter((e) => e.lens === lens.id) }))
        .filter((section) => section.units.length);
    }
    if (this.groupBy === "space") {
      const sections = spaces().map((s) => ({ key: `sp:${s.id}`, label: s.name, color: null, units: entries.filter((e) => this.ownerOfIds(e.unit.ids) === s.id) }));
      sections.push({ key: "sp:orphans", label: "Unassigned", color: PAL.warn, units: entries.filter((e) => !this.ownerOfIds(e.unit.ids)) });
      return sections.filter((section) => section.units.length);
    }
    if (this.groupBy === "repo") {
      const byRepo = new Map();
      for (const entry of entries) byRepo.set(entry.repo, [...(byRepo.get(entry.repo) ?? []), entry]);
      return [...byRepo.entries()].sort(([a], [b]) => a.localeCompare(b))
        .map(([repo, units]) => ({ key: `r:${repo}`, label: shortRepo(repo) || "Unknown repository", color: null, units }));
    }
    const sections = this.userGroups.map((group) => ({ key: group.id, group, label: group.name, color: null, units: [] }));
    const none = { key: "none", group: null, label: NO_GROUP, color: null, units: [] };
    for (const entry of entries) {
      const gid = pick(this.assign, entry.unit.ids);
      (sections.find((s) => s.group.id === gid) ?? none).units.push(entry);
    }
    return [...sections, none].filter((section) => section.units.length || (section.group && !narrowed));
  }

  renderSection(section, t) {
    const key = section.key;
    const g = section.group ?? null;
    const collapsed = this.collapsedGroups.has(key);
    const count = section.units.reduce((n, entry) => n + entry.count, 0);
    const editing = g && this.editing?.kind === "group" && this.editing.id === g.id;
    const removing = g && this.removingGroup === g.id;
    const header = h_flex().id(`section-header-${key}`).h(this.fs(24)).w_full().min_w(0).px(2).gap(6).items_center()
      .cursor_pointer().on_click((_event, cx) => this.toggleGroup(key, cx))
      .child(div().w(10).flex_none().text_size(this.fs(10)).text_color(t.dim).child(collapsed ? "▸" : "▾"))
      .when(editing, (el) => el.child(this.renderEditor(t)))
      .when(!editing, (el) => el
        .child(div().flex_1().min_w(0).truncate().font_semibold().text_size(this.fs(11)).text_color(section.color ?? t.muted).child(g ? section.label : section.label.toUpperCase()))
        .child(this.badge(`${count}`, "dim", t)))
      .when(removing, (el) => el
        .child(div().flex_none().text_size(this.fs(10)).text_color(PAL.bad).child("Remove group? Its pull requests stay."))
        .child(this.tinyButton(`remove-yes-${key}`, "Confirm", PAL.bad, (cx) => this.removeGroup(g.id, cx)))
        .child(this.tinyButton(`remove-no-${key}`, "Cancel", t.muted, (cx) => { this.removingGroup = null; cx.notify(); })))
      .when(Boolean(g) && !editing && !removing, (el) => el.child(this.renderGroupMenu(g, t)));
    const body = section.units.map((entry) => (entry.unit.stacked ? this.renderStack(entry, t) : this.renderRow(entry.unit.member, t)));
    return v_flex().id(`section-${key}`).w_full().min_w(0).gap(8)
      .child(header)
      .when(!collapsed, (el) => el.children(body.length ? body : [div().px(6).py(4).text_size(this.fs(10)).text_color(t.dim).child("Nothing in this group yet. Use the ⋯ menu of a pull request to move it here.")]));
  }

  render(cx) {
    const t = theme();
    if (!on("prPanel")) return div().size_full().p(14).text_size(12.5).text_color(t.muted).child("The pull request panel is off. Turn it on in Settings.");
    const { entries, counts, shown } = this.computeView();
    const scoped = this.pullRequests.filter((pr) => this.inScope([idOf(pr)]));
    const total = scoped.length;
    const hasQuery = this.query.trim().length > 0;
    const narrowed = Boolean(this.filter.repo || this.filter.lens !== "all" || hasQuery);
    const repoCounts = new Map();
    for (const pr of scoped) {
      const repo = pr.repository?.nameWithOwner ?? "Unknown repository";
      repoCounts.set(repo, (repoCounts.get(repo) ?? 0) + 1);
    }
    const repos = [...repoCounts.keys()].sort((a, b) => a.localeCompare(b));
    this.multiRepo = repos.length > 1;
    const shortNames = repos.map((repo) => shortRepo(repo));
    const labelOf = (repo, i) => shortNames.filter((name) => name === shortNames[i]).length > 1 ? repo : shortNames[i];
    const currentRepo = this.filter.repo;
    const stacks = this.groups.filter((group) => group.stacked && (!currentRepo || group.root.repository?.nameWithOwner === currentRepo));

    const sections = this.buildSections(entries, narrowed);
    const contents = sections.length
      ? sections.map((section) => this.renderSection(section, t))
      : [div().id("prs-empty").p(12).text_color(t.dim).child(
        this.loading ? "Loading your pull requests…" :
          !this.hasLoaded ? "Your open pull requests will appear here." :
            this.ownerOn && this.groups.length && !total && !narrowed ? (this.scope === "orphans" ? "Nothing unassigned: every open pull request has a space." : "No open pull requests in this space.") :
              this.groups.length ? "No pull requests match these filters." : "No open pull requests.",
      )];
    if (this.groupBy === "mine") {
      contents.unshift(h_flex().w_full().justify_end().child(this.tinyButton("add-group", "+ New group", PAL.info, (cx) => this.addGroup(cx))));
    }

    const finished = this.cardComplete();

    return v_flex().id("pull-requests").track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        if (this.editing) this.cancelEdit(cx);
        else if (this.open) { this.open = null; cx.notify(); }
        else return;
        cx.stop_propagation();
      })
      .size_full().min_h(0).relative().rounded(10).overflow_hidden()
      .bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(this.fs(13))
      .child(h_flex().h(this.fs(40)).flex_none().pl(14).pr(10).gap(8).items_center()
        .child(div().font_semibold().child("Pull requests"))
        .child(div().text_color(t.dim).child(narrowed ? `${shown} of ${total}` : `${total}`))
        .child(div().flex_1())
        .child(this.renderGroupBy(t))
        .child(this.iconTrigger("refresh-prs", "refresh", this.loading ? "Refreshing…" : "Refresh", t, this.loading, (cx) => this.refresh(cx))))
      .when(this.ownerOn || total > 0, (el) => el.child(v_flex().w_full().flex_none().gap(8).px(10).pb(10).border_b(1).border_color(t.border)
        .when(this.ownerOn, (e) => e.child(this.renderScope(t)))
        .when(total > 0, (e) => e.child(this.renderSearch(t, { repos, repoCounts, labelOf, stacks, total, counts })))))
      .when(Boolean(this.error), (element) => element.child(
        h_flex().px(10).py(6).gap(8).items_center().text_size(this.fs(11)).text_color(PAL.bad)
          .child(div().flex_1().min_w(0).child(this.error))
          .child(div().cursor_pointer().on_click((_event, cx) => this.refresh(cx)).child("Retry")),
      ))
      .when(Boolean(finished), (el) => el.child(div().flex_1().min_h(0).child(this.renderDone(t, finished))))
      .when(!finished, (el) => el.child(div().flex_1().min_h(0).relative()
        .child(v_flex().id("my-prs-list").absolute().inset_0().overflow_y_scroll().p(8).gap(14)
          .on_click((_event, cx) => { if (this.open) { this.open = null; cx.notify(); } })
          .children(contents))
        .child(Scrollbar.vertical("my-prs-list").absolute().inset_0())))
      .when(Boolean(this.notice), (el) => el.child(this.renderToast(t)));
  }
}
