function idOf(pullRequest) {
  return String(pullRequest.id ?? `${pullRequest.repository?.nameWithOwner ?? ""}#${pullRequest.number}`);
}

function comparePullRequests(a, b) {
  return String(a.repository?.nameWithOwner ?? "").localeCompare(String(b.repository?.nameWithOwner ?? "")) ||
    Number(a.number ?? 0) - Number(b.number ?? 0);
}

export function groupPullRequests(pullRequests) {
  const seen = new Set();
  const open = [];
  for (const pullRequest of pullRequests ?? []) {
    if (!pullRequest || pullRequest.state !== "OPEN") continue;
    const id = idOf(pullRequest);
    if (seen.has(id)) continue;
    seen.add(id);
    open.push(pullRequest);
  }

  const byHead = new Map();
  for (const pullRequest of open) {
    const headRepository = pullRequest.headRepository?.nameWithOwner;
    if (!headRepository || !pullRequest.headRefName) continue;
    const key = `${headRepository}\0${pullRequest.headRefName}`;
    const matches = byHead.get(key) ?? [];
    matches.push(pullRequest);
    byHead.set(key, matches);
  }

  const parentById = new Map();
  const childrenById = new Map();
  for (const child of open) {
    const baseRepository = child.repository?.nameWithOwner;
    if (!baseRepository || !child.baseRefName) continue;

    // A child is stacked only when its base branch is the unique head branch of another PR.
    const candidates = (byHead.get(`${baseRepository}\0${child.baseRefName}`) ?? [])
      .filter((parent) => idOf(parent) !== idOf(child));
    if (candidates.length !== 1) continue;

    const parent = candidates[0];
    const parentId = idOf(parent);
    const childId = idOf(child);
    parentById.set(childId, parent);
    const children = childrenById.get(parentId) ?? [];
    children.push(child);
    childrenById.set(parentId, children);
  }

  const visited = new Set();
  const groups = [];
  const addGroup = (root) => {
    const members = [];
    const visit = (pullRequest, depth, parent) => {
      const id = idOf(pullRequest);
      if (visited.has(id)) return;
      visited.add(id);
      members.push({ pullRequest, depth, parent });
      for (const child of (childrenById.get(id) ?? []).slice().sort(comparePullRequests)) {
        visit(child, depth + 1, pullRequest);
      }
    };

    visit(root, 0, null);
    if (members.length) {
      groups.push({
        key: idOf(root),
        root,
        members,
        stacked: members.length > 1,
      });
    }
  };

  for (const pullRequest of open.filter((pr) => !parentById.has(idOf(pr))).sort(comparePullRequests)) {
    addGroup(pullRequest);
  }
  // Keep malformed or cyclic dependency graphs visible rather than dropping their PRs.
  for (const pullRequest of open.slice().sort(comparePullRequests)) {
    if (!visited.has(idOf(pullRequest))) addGroup(pullRequest);
  }

  const stacks = groups.filter((group) => group.stacked).sort((a, b) => comparePullRequests(a.root, b.root));
  const byRepo = new Map();
  for (const { root } of groups.filter((group) => !group.stacked)) {
    const repo = root.repository?.nameWithOwner ?? "";
    byRepo.set(repo, [...(byRepo.get(repo) ?? []), root]);
  }
  const unstacked = [...byRepo.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([repo, pullRequests]) => {
    const members = pullRequests.sort(compareCreatedDesc).map((pullRequest) => ({ pullRequest, depth: 0, parent: null }));
    return { key: `unstacked:${repo}`, root: members[0].pullRequest, members, stacked: false };
  });
  return [...stacks, ...unstacked];
}

function compareCreatedDesc(a, b) {
  return Date.parse(b.createdAt ?? "") - Date.parse(a.createdAt ?? "") || comparePullRequests(a, b);
}

export function filterGroups(groups, { repo = null, kind = "all" } = {}) {
  return groups.filter((group) =>
    (!repo || group.root.repository?.nameWithOwner === repo) &&
    (kind === "all" || (kind === "stacked") === group.stacked));
}

export { idOf };

export function toUnits(groups) {
  return groups.flatMap((group) => group.stacked
    ? [{ key: group.key, stacked: true, group, ids: group.members.map((m) => idOf(m.pullRequest)), repo: group.root.repository?.nameWithOwner ?? "" }]
    : group.members.map((member) => ({
      key: idOf(member.pullRequest), stacked: false, member, ids: [idOf(member.pullRequest)],
      repo: member.pullRequest.repository?.nameWithOwner ?? "",
    })));
}

export function pick(map, ids) {
  for (const id of ids) if (map[id] !== undefined) return map[id];
  return undefined;
}

export function defaultStackName(group) {
  return (group.root.title ?? "").trim().replace(/^\[m-[^\]\s]+\]\s*/i, "");
}

export function unstackedBlocks(units, scope) {
  const byRepo = new Map();
  for (const unit of units.filter((u) => !u.stacked)) byRepo.set(unit.repo, [...(byRepo.get(unit.repo) ?? []), unit.member]);
  return [...byRepo.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([repo, members]) => {
    members.sort((a, b) => compareCreatedDesc(a.pullRequest, b.pullRequest));
    return { key: `unstacked:${scope}:${repo}`, root: members[0].pullRequest, members, stacked: false };
  });
}

export function pruneToOpen(map, openIds) {
  return Object.fromEntries(Object.entries(map).filter(([id]) => openIds.has(id)));
}
