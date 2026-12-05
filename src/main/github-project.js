function parseGitHubRepository(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.host !== "github.com" || url.username || url.password) return null;
    const match = /^\/([a-z0-9][a-z0-9-]{0,38})\/([a-z0-9_.-]{1,100})\/?$/i.exec(url.pathname);
    if (!match) return null;
    const owner = match[1];
    const repo = match[2].replace(/\.git$/i, "");
    if (!repo || repo === "." || repo === "..") return null;
    return { owner, repo, url: `https://github.com/${owner}/${repo}` };
  } catch {
    return null;
  }
}

function getMissionRepository(mission) {
  if (mission.githubUrl) return parseGitHubRepository(mission.githubUrl);
  return (mission.links || []).map(({ url }) => parseGitHubRepository(url)).find(Boolean) || null;
}

async function githubJson(endpoint, { signal, acceptMissing = [] } = {}) {
  const timeout = AbortSignal.timeout(12000);
  const response = await fetch("https://api.github.com" + endpoint, {
    headers: {
      "Accept": "application/vnd.github+json",
      "User-Agent": "Venom",
      "X-GitHub-Api-Version": "2022-11-28"
    },
    redirect: "error",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout
  });
  if (acceptMissing.includes(response.status)) return null;
  if (response.status === 404) throw new Error("Dépôt GitHub introuvable ou privé. Venom peut lire les dépôts publics.");
  if (response.status === 429 || (response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0")) {
    throw new Error("La limite de requêtes GitHub est atteinte. Réessaie plus tard.");
  }
  if (!response.ok) throw new Error(`GitHub n’a pas pu lire le dépôt (HTTP ${response.status}).`);
  return response.json();
}

const snapshots = new Map();

async function readGitHubRepository(repository, signal) {
  signal?.throwIfAborted();
  const key = repository.url.toLowerCase();
  const cached = snapshots.get(key);
  if (cached && Date.now() - cached.at < 120000) return cached.value;

  const path = `/repos/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.repo)}`;
  const metadata = await githubJson(path, { signal });
  const [readme, commits, pulls] = await Promise.all([
    githubJson(path + "/readme", { signal, acceptMissing: [404] }),
    githubJson(path + "/commits?per_page=6", { signal, acceptMissing: [404, 409] }),
    githubJson(path + "/pulls?state=open&per_page=6", { signal, acceptMissing: [404, 410] }).catch(() => null)
  ]);
  const result = {
    name: metadata.full_name || repository.owner + "/" + repository.repo,
    url: repository.url,
    description: metadata.description || "",
    language: metadata.language || "",
    defaultBranch: metadata.default_branch || "",
    pushedAt: metadata.pushed_at || "",
    topics: Array.isArray(metadata.topics) ? metadata.topics.slice(0, 12) : [],
    openPullRequests: Array.isArray(pulls) ? pulls.map(({ number, title }) => ({
      number, title: String(title || "").slice(0, 200)
    })) : null,
    readme: readme?.encoding === "base64" && typeof readme.content === "string"
      ? Buffer.from(readme.content, "base64").toString("utf8").slice(0, 10500)
      : "",
    commits: (Array.isArray(commits) ? commits : []).slice(0, 6).map((commit) => ({
      sha: String(commit.sha || "").slice(0, 10),
      title: String(commit.commit?.message || "").split("\n")[0].slice(0, 200),
      date: commit.commit?.author?.date || ""
    }))
  };
  if (snapshots.size >= 16) snapshots.delete(snapshots.keys().next().value);
  snapshots.set(key, { value: result, at: Date.now() });
  return result;
}

module.exports = { parseGitHubRepository, getMissionRepository, readGitHubRepository };
