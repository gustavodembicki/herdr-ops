// Where the PR panel looks, from config.json: which pull requests, and where the
// clones are. Pure: no imports from "herdr", so node can test it.

export function prSearch(config, repo = null) {
  const scope = repo ? ` repo:${repo}` : config.githubOrg ? ` org:${config.githubOrg}` : "";
  return `is:pr is:open author:@me${scope}`;
}

// sh script: $1 is owner/name, $2 is projectsDir. Prints the clone's folder.
export const FIND_CLONE = '[ -n "$2" ] || exit 1; case "$2" in "~") r=$HOME;; "~/"*) r=$HOME/${2#"~/"};; *) r=$2;; esac; '
  + 'for d in "${r%/}"/*/; do u=$(git -C "$d" remote get-url origin 2>/dev/null) || continue; '
  + 'case "$u" in *[:/]"$1".git|*[:/]"$1") printf %s "${d%/}"; exit 0;; esac; done; exit 1';

export const noClone = (repo, config) => (config.projectsDir
  ? `no local clone of ${repo} under ${config.projectsDir}`
  : "set projectsDir in config.json to the folder that holds your clones");
