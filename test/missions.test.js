const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");
const { validateMission, launchMission } = require("../src/main/missions");

const mission = {
  name: " Atelier ",
  client: "Atelier",
  folder: path.resolve("project"),
  commandId: "dev",
  links: [{ label: "Tickets", url: "https://example.com/tickets" }]
};

test("validates the mission and restricts external links to HTTP(S)", () => {
  assert.equal(validateMission(mission).name, "Atelier");
  assert.throws(() => validateMission({
    ...mission,
    links: [{ label: "Unsafe", url: "file:///test" }]
  }), /http ou https/);
});

test("launches the remaining mission resources after the command fails", async () => {
  const events = [];
  const report = await launchMission(validateMission(mission), {
    commands: [{ id: "dev", name: "Dev", windows: [{ name: "Éditeur" }] }],
    runWorkspace: async (windows) => {
      assert.equal(windows[0].name, "Éditeur");
      throw new Error("Écran déconnecté");
    },
    openFolder: async (folder) => { events.push(folder); },
    openUrl: async (url) => { events.push(url); }
  });
  assert.deepEqual(events, [mission.folder, mission.links[0].url]);
  assert.deepEqual(report.map(({ success }) => success), [false, true, true]);
});
