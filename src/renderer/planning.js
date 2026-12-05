(() => {
  const api = window.launchAI;
  const byId = (name) => document.getElementById("planning-" + name);
  const form = byId("form");
  const panel = byId("panel");
  const summary = byId("summary");
  const dateInput = byId("date");
  const status = byId("status");
  const week = byId("week");
  const dayFormat = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const weekday = new Intl.DateTimeFormat("fr-FR", { weekday: "short" });
  const weekRange = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" });
  let entries = [];
  let missions = [];
  const missionSelect = byId("mission");
  let selected = new Date();
  let editingId = null;
  let selectedEntry = null;
  let saving = false;

  function key(date) {
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
      .map((value, index) => String(value).padStart(index === 0 ? 4 : 2, "0")).join("-");
  }

  function shifted(date, days) {
    const next = new Date(date);
    next.setDate(next.getDate() + days);
    return next;
  }

  function button(label, click) {
    const element = document.createElement("button");
    element.type = "button";
    element.className = "secondary-button";
    element.textContent = label;
    element.addEventListener("click", click);
    return element;
  }

  function showError(error) {
    status.textContent = error.message.replace(/^Error invoking remote method '[^']+': Error: /, "");
  }

  function closeEditor() {
    editingId = null;
    selectedEntry = null;
    panel.hidden = true;
    form.hidden = true;
    summary.hidden = true;
  }

  function updateMissionActions() {
    const linked = Boolean(missions.some(({ id }) => id === selectedEntry?.missionId));
    byId("open-mission").hidden = !linked;
    byId("launch-mission").hidden = !linked;
  }

  function showDetails(entry) {
    selectedEntry = entry;
    byId("editor-title").textContent = entry.title;
    const time = [entry.start, entry.end].filter(Boolean).join(" – ") || "Sans horaire";
    byId("time-summary").textContent = dayFormat.format(selected) + " · " + time;
    const mission = missions.find(({ id }) => id === entry.missionId);
    byId("mission-summary").textContent = mission?.name || "";
    byId("notes-summary").textContent = entry.details || "";
    updateMissionActions();
    form.hidden = true;
    summary.hidden = false;
    panel.hidden = false;
    byId("editor-title").focus();
  }

  function edit(entry) {
    if (saving) return;
    selectedEntry = entry?.id ? entry : null;
    editingId = entry?.id ?? null;
    byId("delete").hidden = !entry?.id;
    missionSelect.replaceChildren(new Option("Aucune mission", ""));
    for (const mission of missions) missionSelect.add(new Option(mission.name, mission.id));
    if (entry?.missionId && !missions.some(({ id }) => id === entry.missionId)) {
      missionSelect.add(new Option("Mission supprimée", entry.missionId));
    }
    missionSelect.value = entry?.missionId || "";
    byId("entry-date").value = entry?.date || key(selected);
    updateMissionActions();
    byId("editor-title").textContent = editingId ? "Modifier l’entrée" : "Nouvelle entrée";
    for (const field of ["title", "start", "end", "details"]) byId(field).value = entry?.[field] || "";
    status.textContent = "";
    summary.hidden = true;
    panel.hidden = false;
    form.hidden = false;
    byId("title").focus();
  }

  function selectDay(date) {
    if (saving) return;
    selected = date;
    closeEditor();
    status.textContent = "";
    render();
  }

  function minutes(time) {
    const [hour, minute] = time.split(":").map(Number);
    return hour * 60 + minute;
  }

  function cell(className, text) {
    const element = document.createElement("div");
    element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  function eventButton(entry, day) {
    const element = button(entry.title, () => {
      if (saving) return;
      selected = day;
      render();
      showDetails(entry);
    });
    element.classList.add("planning-event");
    const time = [entry.start, entry.end].filter(Boolean).join(" – ");
    if (time) {
      const caption = document.createElement("small");
      caption.textContent = time;
      element.prepend(caption);
    }
    const mission = missions.find(({ id }) => id === entry.missionId);
    if (mission) {
      const badge = document.createElement("small");
      badge.className = "planning-event-mission";
      const colorIndex = [...mission.id].reduce((hash, character) => (hash * 31 + character.charCodeAt(0)) >>> 0, 0) % 5;
      element.dataset.missionColor = colorIndex;
      badge.textContent = mission.name;
      element.append(badge);
    }
    element.title = [time, entry.title, mission?.name, entry.details].filter(Boolean).join("\n");
    element.setAttribute("aria-label", element.title.replaceAll("\n", ", "));
    return element;
  }

  function positionEvents(dayEntries) {
    const placed = dayEntries.filter(({ start }) => start).map((entry) => {
      const start = minutes(entry.start);
      const end = entry.end ? minutes(entry.end) : start + 35;
      return { entry, start, end: Math.max(end, start + 35) };
    }).sort((a, b) => a.start - b.start);
    let cluster = [];
    let lanes = [];
    let clusterEnd = 0;
    for (const event of placed) {
      if (event.start >= clusterEnd) {
        for (const previous of cluster) previous.lanes = lanes.length;
        cluster = [];
        lanes = [];
        clusterEnd = 0;
      }
      const freeLane = lanes.findIndex((end) => end <= event.start);
      event.lane = freeLane === -1 ? lanes.length : freeLane;
      lanes[event.lane] = event.end;
      clusterEnd = Math.max(clusterEnd, event.end);
      cluster.push(event);
    }
    for (const event of cluster) event.lanes = lanes.length;
    return placed;
  }

  function render() {
    const selectedKey = key(selected);
    const today = new Date();
    const todayKey = key(today);
    dateInput.value = selectedKey;
    byId("day").textContent = dayFormat.format(selected);
    const monday = shifted(selected, -((selected.getDay() + 6) % 7));
    byId("range").textContent = weekRange.formatRange(monday, shifted(monday, 6));
    const days = Array.from({ length: 7 }, (_, index) => {
      const date = shifted(monday, index);
      const dateKey = key(date);
      const daily = entries.filter((entry) => entry.date === dateKey);
      return { date, dateKey, allDay: daily.filter(({ start }) => !start), timed: positionEvents(daily) };
    });
    const timed = days.flatMap((day) => day.timed);
    const firstHour = Math.floor(Math.min(8 * 60, ...timed.map(({ start }) => start)) / 60);
    const lastHour = Math.ceil(Math.max(19 * 60, ...timed.map(({ end }) => end)) / 60);
    const hours = lastHour - firstHour;
    const highlight = (day) => [
      day.dateKey === selectedKey ? "planning-selected" : "",
      day.date.getDay() % 6 === 0 ? "planning-weekend" : ""
    ].filter(Boolean).join(" ");

    const head = cell("planning-grid-row planning-grid-head");
    head.append(cell("planning-grid-label"));
    const allDay = cell("planning-grid-row planning-all-day");
    allDay.append(cell("planning-grid-label", "Sans heure"));
    const timeline = cell("planning-grid-row planning-timeline");
    timeline.style.setProperty("--hours", hours);
    const times = cell("planning-times");
    for (let hour = firstHour; hour < lastHour; hour++) {
      times.append(cell("planning-grid-label", String(hour % 24).padStart(2, "0") + ":00"));
    }
    timeline.append(times);

    for (const day of days) {
      const header = button("", () => selectDay(day.date));
      header.append(cell("planning-weekday", weekday.format(day.date)), cell("planning-day-number", String(day.date.getDate())));
      if (day.dateKey === todayKey) header.setAttribute("aria-current", "date");
      header.setAttribute("aria-label", dayFormat.format(day.date));
      header.setAttribute("aria-pressed", String(day.dateKey === selectedKey));
      head.append(header);

      const untimed = cell("planning-untimed " + highlight(day));
      untimed.append(...day.allDay.map((entry) => eventButton(entry, day.date)));
      allDay.append(untimed);
      const column = cell("planning-column " + highlight(day));
      for (const { entry, start, end, lane, lanes } of day.timed) {
        const card = eventButton(entry, day.date);
        if (lanes > 1) card.querySelector("small").textContent = entry.start;
        card.style.setProperty("--event-start", (start / 60 - firstHour) / hours * 100 + "%");
        card.style.setProperty("--event-length", (end - start) / (hours * 60) * 100 + "%");
        card.style.setProperty("--event-offset", lane / lanes * 100 + "%");
        card.style.setProperty("--event-width", 100 / lanes + "%");
        column.append(card);
      }
      const currentMinute = today.getHours() * 60 + today.getMinutes();
      if (day.dateKey === todayKey && currentMinute >= firstHour * 60 && currentMinute < lastHour * 60) {
        const marker = cell("planning-now");
        marker.style.top = (currentMinute / 60 - firstHour) / hours * 100 + "%";
        marker.setAttribute("aria-hidden", "true");
        column.append(marker);
      }
      timeline.append(column);
    }
    week.replaceChildren(head, allDay, timeline);
  }

  byId("prev").addEventListener("click", () => selectDay(shifted(selected, -7)));
  byId("next").addEventListener("click", () => selectDay(shifted(selected, 7)));
  byId("today").addEventListener("click", () => selectDay(new Date()));
  dateInput.addEventListener("change", () => {
    if (!dateInput.value || !dateInput.checkValidity()) return;
    selectDay(new Date(dateInput.value + "T12:00:00"));
  });
  byId("add").addEventListener("click", () => edit());
  byId("cancel").addEventListener("click", () => selectedEntry ? showDetails(selectedEntry) : closeEditor());
  byId("close").addEventListener("click", () => { closeEditor(); byId("add").focus(); });
  byId("edit").addEventListener("click", () => edit(selectedEntry));

  byId("open-mission").addEventListener("click", () => {
    document.dispatchEvent(new CustomEvent("venom:open-mission", { detail: selectedEntry?.missionId }));
  });
  byId("launch-mission").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    status.textContent = "Ouverture de la mission…";
    try {
      const result = await api.runMission(selectedEntry?.missionId);
      status.textContent = result.map(({ name, success, error }) => success ? `${name} ouvert.` : `${name} — ${error}`).join(" ");
    } catch (error) {
      showError(error);
    } finally {
      button.disabled = false;
    }
  });

  byId("delete").addEventListener("click", async () => {
    if (saving || !editingId || !window.confirm(`Supprimer « ${byId("title").value} » ?`)) return;
    saving = true;
    try {
      entries = await api.deletePlanningEntry(editingId);
      closeEditor();
      render();
    } catch (error) {
      showError(error);
    } finally {
      saving = false;
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (saving) return;
    saving = true;
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    status.textContent = "";
    try {
      const entry = { id: editingId, date: byId("entry-date").value, missionId: missionSelect.value };
      for (const field of ["title", "start", "end", "details"]) entry[field] = byId(field).value;
      entries = await api.savePlanningEntry(entry);
      selected = new Date(entry.date + "T12:00:00");
      closeEditor();
      render();
      status.textContent = "Entrée enregistrée.";
    } catch (error) {
      showError(error);
    } finally {
      saving = false;
      submit.disabled = false;
    }
  });

  const nav = document.querySelector('[data-view="planning"]');
  let requestedEntryId = null;
  let requestedDate = null;
  document.addEventListener("venom:open-planning-date", ({ detail }) => {
    requestedDate = detail;
    nav.click();
  });
  let requestedMissionId = null;
  document.addEventListener("venom:plan-mission", ({ detail }) => {
    requestedMissionId = detail;
    nav.click();
  });
  document.addEventListener("venom:open-planning-entry", ({ detail }) => {
    requestedEntryId = detail;
    nav.click();
  });

  nav.addEventListener("click", async () => {
    try {
      [entries, missions] = await Promise.all([api.getPlanning(), api.getMissions()]);
      const entry = entries.find(({ id }) => id === requestedEntryId);
      const mission = missions.find(({ id }) => id === requestedMissionId);
      const date = requestedDate;
      requestedDate = null;
      requestedEntryId = null;
      requestedMissionId = null;
      if (entry && !saving) {
        selectDay(new Date(entry.date + "T12:00:00"));
        showDetails(entry);
      } else if (date && !saving) {
        selectDay(new Date(date + "T12:00:00"));
      } else if (mission && !saving) {
        render();
        edit({ title: mission.name, missionId: mission.id });
      } else {
        render();
      }
    } catch (error) {
      showError(error);
    }
  });
  render();
})();
