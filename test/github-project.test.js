const assert = require("node:assert/strict");
const test = require("node:test");
const { parseGitHubRepository, getMissionRepository, readGitHubRepository } = require("../src/main/github-project");

test("accepts GitHub repository URLs and reuses a saved mission link", () => {
  const repository = { owner: "octocat", repo: "Hello-World", url: "https://github.com/octocat/Hello-World" };
  assert.deepEqual(parseGitHubRepository(repository.url + ".git"), repository);
  for (const url of ["https://github.com.evil.test/octocat/repo", repository.url + "/issues", "https://github.com/octocat/%2e%2e"]) {
    assert.equal(parseGitHubRepository(url), null);
  }
  assert.deepEqual(getMissionRepository({ links: [{ url: repository.url }] }), repository);
});

test("reads and summarizes public repository metadata, README and commits", async (t) => {
  const data = {
    "/repos/octocat/Hello-World": { full_name: "octocat/Hello-World", language: "JavaScript" },
    "/repos/octocat/Hello-World/readme": { content: Buffer.from("# Démo").toString("base64"), encoding: "base64" },
    "/repos/octocat/Hello-World/commits?per_page=6": [{ sha: "7".repeat(40), commit: { message: "Add API\nDetails" } }],
    "/repos/octocat/Hello-World/pulls?state=open&per_page=6": [{ number: 42, title: "Review API" }]
  };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const target = new URL(url);
    assert.equal(target.host, "api.github.com");
    assert.equal(options.headers.Authorization, undefined);
    const key = target.pathname + target.search;
    assert.ok(Object.hasOwn(data, key));
    return Response.json(data[key]);
  });
  const result = await readGitHubRepository(parseGitHubRepository("https://github.com/octocat/Hello-World"));
  assert.equal(result.language, "JavaScript");
  assert.equal(result.readme, "# Démo");
  assert.equal(result.commits[0].title, "Add API");
  assert.deepEqual(result.openPullRequests, [{ number: 42, title: "Review API" }]);
});
