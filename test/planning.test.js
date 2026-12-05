const assert = require("node:assert/strict");
const test = require("node:test");
const { answerPlanning, isPlanningQuestion, nextMissionEntry } = require("../src/main/planning");
const now = new Date(2026, 11, 4, 8, 0);
const entries = [
  { date: "2026-12-04", title: "Démo", start: "09:00", end: "10:00", missionId: "bot" },
  { date: "2026-12-04", title: "Correctif", start: "09:30", end: "11:00", missionId: "bot" },
  { date: "2026-12-04", title: "Relire les notes", start: "", end: "", missionId: "other" },
  { date: "2026-12-05", title: "Tests", start: "09:00", end: "10:15", missionId: "bot" },
  { date: "2026-12-05", title: "Rendez-vous", start: "11:00", end: "17:45", missionId: "other" }
];

test("summarizes the day and reports overlapping and untimed entries", () => {
  const prompt = "qu est ce que j ai prevu aujourd hui";
  assert.ok(isPlanningQuestion(prompt));
  const result = answerPlanning(prompt, entries, { now });
  assert.match(result, /Chevauchement : Démo et Correctif/);
  assert.match(result, /Sans horaire · Relire les notes/);
});

test("filters a weekly recap to its mission", () => {
  const result = answerPlanning("planning cette semaine pour le bot", entries, { now, mission: { id: "bot", name: "Le bot" } });
  assert.match(result, /Correctif/);
  assert.match(result, /Tests/);
  assert.doesNotMatch(result, /Relire les notes/);
  assert.equal(nextMissionEntry(entries, "bot", now)?.title, "Démo");
});

test("finds 45 minutes tomorrow across all missions", () => {
  const result = answerPlanning("quand est ce que j ai 45 minutes de libre demain", entries, { now });
  assert.match(result, /10:15–11:00/);
  assert.doesNotMatch(result, /17:45–18:00/);
});

test("builds a day card for tomorrow and recognizes a common dictation spelling", () => {
  const { planningDayCard } = require("../src/main/planning");
  assert.ok(isPlanningQuestion("venom planing pour demain"));
  assert.ok(isPlanningQuestion("venom planique pour demain"));
  assert.equal(isPlanningQuestion("anime pour demain"), false);
  const card = planningDayCard("planing pour demain", entries, { now });
  assert.equal(card.date, "2026-12-05");
  assert.deepEqual(card.entries.map(({ title }) => title), ["Tests", "Rendez-vous"]);
  assert.ok(planningDayCard("planning aujourd hui", entries, { now }).conflicts.length);
  assert.equal(planningDayCard("planning cette semaine", entries, { now }), null);
});
