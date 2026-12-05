const formatDay = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" });

function dateKey(date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, "0")).join("-");
}

function shiftDay(date, days) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

function timeInMinutes(value) {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function formattedTime(value) {
  return [Math.floor(value / 60), value % 60].map((part) => String(part).padStart(2, "0")).join(":");
}

function nextMissionEntry(entries, missionId, now = new Date()) {
  const today = dateKey(now);
  const time = formattedTime(now.getHours() * 60 + now.getMinutes());
  return entries.filter((entry) => entry.missionId === missionId && (
    entry.date > today || (entry.date === today && (!entry.start || (entry.end || entry.start) >= time))
  )).sort((a, b) => a.date.localeCompare(b.date) ||
    (a.start || "99:99").localeCompare(b.start || "99:99"))[0] || null;
}

function todaysMissionIds(entries, now = new Date()) {
  const today = sortedEntries(entries, dateKey(now)).filter(({ missionId }) => missionId);
  const ids = (items) => [...new Set(items.map(({ missionId }) => missionId))];
  const time = now.getHours() * 60 + now.getMinutes();
  const timed = timedEntries(today);
  const ongoing = timed.filter(({ from, to }) => from <= time && time < to);
  if (ongoing.length) return ids(ongoing.map(({ entry }) => entry));
  const next = timed.find(({ from }) => from >= time);
  if (next) return ids(timed.filter(({ from }) => from === next.from).map(({ entry }) => entry));
  const untimed = today.filter(({ start }) => !start);
  return ids(untimed.length ? untimed : today);
}

function isPlanningQuestion(prompt) {
  return /\b(planning|planing|planignez|planique|agenda|creneaux?|disponibilites|chevauchements?)\b/.test(prompt) ||
    /\b(?:prevu|planifie|programme|mes rendez vous)\b.*\b(?:aujourd hui|demain|cette semaine|semaine prochaine)\b/.test(prompt) ||
    /\b(?:libre|disponible)\b.*\b(?:aujourd hui|demain|cette semaine)\b/.test(prompt);
}

function planningPeriod(prompt, now) {
  const week = /\b(?:cette semaine|semaine prochaine)\b/.test(prompt);
  const monday = shiftDay(now, -((now.getDay() + 6) % 7));
  const first = week ? shiftDay(monday, prompt.includes("semaine prochaine") ? 7 : 0)
    : shiftDay(now, /\bdemain\b/.test(prompt) ? 1 : 0);
  return Array.from({ length: week ? 7 : 1 }, (_, index) => shiftDay(first, index));
}

function sortedEntries(entries, key, mission) {
  return entries.filter((entry) => entry.date === key && (!mission || entry.missionId === mission.id))
    .sort((a, b) => (a.start || "99:99").localeCompare(b.start || "99:99"));
}

function timedEntries(entries) {
  return entries.filter(({ start }) => start).map((entry) => ({
    entry,
    from: timeInMinutes(entry.start),
    to: entry.end ? timeInMinutes(entry.end) : Math.min(1440, timeInMinutes(entry.start) + 30)
  }));
}

function conflictsFor(timed) {
  return timed.flatMap((first, index) => timed.slice(index + 1)
    .filter((second) => second.from < first.to)
    .map((second) => `Chevauchement : ${first.entry.title} et ${second.entry.title}.`)).slice(0, 8);
}

function planningDayCard(prompt, entries, { mission, now = new Date() } = {}) {
  const days = planningPeriod(prompt, now);
  if (days.length !== 1 || /\b(?:libre|disponible|disponibilites)\b/.test(prompt)) return null;
  const day = days[0];
  const date = dateKey(day);
  const daily = sortedEntries(entries, date, mission);
  return {
    date,
    label: formatDay.format(day),
    mission: mission?.name || "",
    conflicts: conflictsFor(timedEntries(daily)),
    entries: daily.map(({ id, title, start, end, details }) =>
      ({ id, title, start, end, details }))
  };
}

function answerPlanning(prompt, entries, { mission, now = new Date() } = {}) {
  const days = planningPeriod(prompt, now);
  const availability = /\b(?:libre|disponible|disponibilites)\b/.test(prompt);
  const hours = Number(/\b(\d{1,2})\s*(?:h|heure|heures)\b/.exec(prompt)?.[1] || 0);
  const minutes = Number(/\b(\d{1,3})\s*(?:min|minute|minutes)\b/.exec(prompt)?.[1] || 0);
  const duration = hours * 60 + minutes || 30;
  const lines = availability
    ? [`Créneaux d’au moins ${duration} min, entre 09:00 et 18:00.`, "Les entrées sans horaire ne bloquent pas de créneau. Une entrée sans heure de fin réserve 30 min."]
    : [mission ? `Planning de ${mission.name}` : "Ton planning"];
  let shown = 0;

  for (const day of days) {
    const key = dateKey(day);
    const daily = sortedEntries(entries, key, availability ? null : mission);
    const timed = timedEntries(daily);

    if (availability) {
      if (key < dateKey(now)) continue;
      let cursor = key === dateKey(now) ? Math.max(540, now.getHours() * 60 + now.getMinutes()) : 540;
      const openings = [];
      for (const { from, to } of [...timed, { from: 1080, to: 1080 }]) {
        if (from > 1080) continue;
        if (from - cursor >= duration) openings.push(`${formattedTime(cursor)}–${formattedTime(from)}`);
        cursor = Math.max(cursor, to);
      }
      if (openings.length) {
        shown++;
        lines.push(`**${formatDay.format(day)}** — ${openings.slice(0, 5).join(", ")}`);
      }
      continue;
    }

    if (!daily.length) continue;
    shown++;
    lines.push("", `**${formatDay.format(day)}**`);
    for (const entry of daily) {
      const time = [entry.start, entry.end].filter(Boolean).join("–") || "Sans horaire";
      lines.push(`- ${time} · ${entry.title}${entry.details ? " — " + entry.details : ""}`);
    }
    lines.push(...conflictsFor(timed).map((conflict) => "- " + conflict));
  }

  if (!shown) lines.push(availability ? "Aucun créneau trouvé pour cette durée." : "Aucune entrée prévue sur cette période.");
  return lines.join("\n");
}

module.exports = { answerPlanning, isPlanningQuestion, nextMissionEntry, planningDayCard, todaysMissionIds };
