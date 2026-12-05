const assert = require("node:assert/strict");
const test = require("node:test");
const { missionTime, toggleMissionTimer, draftMissionUpdate } = require("../src/main/mission-work");
const monday = new Date(2026, 11, 7, 0).valueOf();

test("a timer switch records the earlier mission and counts only this week", () => {
  const started = toggleMissionTimer({ active: null, sessions: [] }, "a", monday - 3600000);
  const switched = toggleMissionTimer(started, "b", monday + 1800000);
  assert.equal(missionTime(switched, "a", monday + 1800000).completed, 1800000);
  assert.equal(missionTime(switched, "b", monday + 1800000).startedAt, monday + 1800000);
  const stopped = toggleMissionTimer(switched, "b", monday + 3600000);
  assert.equal(missionTime(stopped, "b", monday + 3600000).completed, 1800000);
  assert.equal(stopped.active, null);
});

test("a local client draft includes recent commits, a note and the next step", () => {
  const draft = draftMissionUpdate({ name: "Atelier", note: "Vérifier la démo" }, {
    commits: [{ title: "Corriger le formulaire", date: new Date(monday).toISOString() },
      { title: "Ancienne modification", date: "2025-01-01" }]
  }, { title: "Tester avec le client" }, monday);
  for (const phrase of ["Corriger le formulaire", "Vérifier la démo", "Tester avec le client"]) assert.ok(draft.includes(phrase));
  assert.doesNotMatch(draft, /Ancienne modification/);
});
