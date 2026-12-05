(() => {
  const api = window.launchAI;
  const form = document.getElementById("mission-form");
  const list = document.getElementById("missions-list");
  const status = document.getElementById("missions-status");
  const formError = document.getElementById("mission-form-error");
  const title = document.getElementById("mission-editor-title");
  const nameInput = document.getElementById("mission-name");
  const clientInput = document.getElementById("mission-client");
  const folderInput = document.getElementById("mission-folder");
  const noteInput = document.getElementById("mission-note");
  const githubInput = document.getElementById("mission-github");
  const commandSelect = document.getElementById("mission-command");
  const links = document.getElementById("mission-links");
  const addLink = document.getElementById("add-mission-link");
  const create = document.getElementById("new-mission");
  let missions = [];
  let commands = [];
  let editingId = null;
  let saving = false;

  function errorText(error) {
    return error.message.replace(/^Error invoking remote method '[^']+': Error: /, "");
  }

  function addLinkRow(link = {}) {
    const row = document.createElement("div");
    row.className = "mission-link-row";
    row.innerHTML = `
      <label>Libellé<input class="mission-link-label" maxlength="100" placeholder="Dépôt Git, maquettes, tickets…"></label>
      <label>Adresse web<input class="mission-link-url" type="url" required maxlength="2048" placeholder="https://"></label>
      <button type="button" class="secondary-button">Retirer</button>
    `;
    row.querySelector(".mission-link-label").value = link.label || "";
    const url = row.querySelector(".mission-link-url");
    url.value = link.url || "";
    row.querySelector("button").addEventListener("click", () => {
      row.remove();
      addLink.disabled = false;
    });
    links.append(row);
    addLink.disabled = links.children.length >= 12;
    return url;
  }

  function openEditor(mission) {
    editingId = mission?.id ?? null;
    title.textContent = mission ? "Modifier la mission" : "Nouvelle mission";
    nameInput.value = mission?.name || "";
    clientInput.value = mission?.client || "";
    folderInput.value = mission?.folder || "";
    noteInput.value = mission?.note || "";
    githubInput.value = mission?.githubUrl || "";
    commandSelect.replaceChildren(new Option("Aucune commande", ""));
    for (const command of commands) commandSelect.add(new Option(command.name, command.id));
    if (mission?.commandId && !commands.some(({ id }) => id === mission.commandId)) {
      commandSelect.add(new Option("Commande supprimée", mission.commandId));
    }
    commandSelect.value = mission?.commandId || "";
    links.replaceChildren();
    addLink.disabled = false;
    mission?.links.forEach(addLinkRow);
    formError.textContent = "";
    form.hidden = false;
    nameInput.focus();
  }

  function closeEditor() {
    editingId = null;
    form.hidden = true;
    create.focus();
  }

  function button(label, callback, secondary = true) {
    const element = document.createElement("button");
    element.type = "button";
    element.className = secondary ? "secondary-button" : "";
    element.textContent = label;
    element.addEventListener("click", callback);
    return element;
  }

  const missionDate = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" });

  function formatNext(entry) {
    if (!entry) return "Aucun créneau à venir";
    const date = missionDate.format(new Date(entry.date + "T12:00:00"));
    return [date, entry.start, entry.title].filter(Boolean).join(" · ");
  }

  const timers = new Map();

  function formatElapsed(milliseconds) {
    const seconds = Math.max(0, Math.floor(milliseconds / 1000));
    return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
      .map((part) => String(part).padStart(2, "0")).join(":");
  }

  function paintTimer(panel) {
    const { completed, startedAt, weekStart } = panel.state;
    const active = startedAt !== null;
    const ongoing = active ? Math.max(0, Date.now() - Math.max(startedAt, weekStart)) : 0;
    panel.total.textContent = "Cette semaine · " + formatElapsed(completed + ongoing);
    panel.toggle.textContent = active ? "Arrêter le chrono" : "Démarrer le chrono";
  }

  window.setInterval(() => {
    for (const panel of timers.values()) {
      if (panel.state.startedAt !== null) paintTimer(panel);
    }
  }, 1000);

  function renderWorkTools(container, recap, mission) {
    const git = document.createElement("section");
    git.className = "mission-work-block";
    const gitTitle = document.createElement("h4");
    gitTitle.textContent = "Dépôt Git local";
    const gitState = document.createElement("p");
    const local = recap.local;
    gitState.textContent = local.error || [
      local.branch,
      local.changedCount ? `${local.changedCount} entrée(s) modifiée(s) ou non suivie(s)` : "Aucune modification locale",
      local.commits[0]?.title
    ].filter(Boolean).join(" · ");
    git.append(gitTitle, gitState);
    if (local.files?.length) {
      const fileList = document.createElement("details");
      const summary = document.createElement("summary");
      summary.textContent = "Voir les fichiers";
      const paths = document.createElement("ul");
      for (const item of local.files) {
        const path = document.createElement("li");
        path.textContent = item.code + " · " + item.path;
        paths.append(path);
      }
      fileList.append(summary, paths);
      git.append(fileList);
    }
    if (mission.folder) git.append(button("Ouvrir le dossier", async () => {
      try { await api.openMissionFolder(mission.id); }
      catch (error) { gitState.textContent = errorText(error); }
    }));

    const timer = document.createElement("section");
    timer.className = "mission-work-block";
    const timerHeading = document.createElement("h4");
    timerHeading.textContent = "Temps de travail";
    const total = document.createElement("p");
    const timerError = document.createElement("p");
    timerError.className = "form-error";
    timerError.hidden = true;
    const toggle = button("", async () => {
      toggle.disabled = true;
      timerError.hidden = true;
      try {
        panel.state = await api.toggleMissionTimer(mission.id);
        paintTimer(panel);
        for (const [id, other] of timers) {
          if (id !== mission.id && other.state.startedAt !== null) {
            other.state = await api.getMissionTimer(id);
            paintTimer(other);
          }
        }
      } catch (error) {
        timerError.textContent = errorText(error);
        timerError.hidden = false;
      } finally {
        toggle.disabled = false;
      }
    });
    const panel = { state: recap.timer, total, toggle };
    timers.set(mission.id, panel);
    paintTimer(panel);
    timer.append(timerHeading, total, toggle, timerError);

    const draft = document.createElement("details");
    draft.className = "mission-work-block";
    const draftHeading = document.createElement("summary");
    draftHeading.textContent = "Brouillon de bilan client";
    const text = document.createElement("textarea");
    text.value = recap.draft;
    text.rows = 8;
    text.setAttribute("aria-label", "Brouillon du bilan client");
    const copy = button("Copier le brouillon", async () => {
      try {
        await navigator.clipboard.writeText(text.value);
        copy.textContent = "Brouillon copié";
      } catch {
        text.select();
        copy.textContent = "Sélectionné · Ctrl+C";
      }
    });
    draft.append(draftHeading, text, copy);
    container.append(git, timer, draft);
  }

  function renderRecap(container, recap, mission) {
    const heading = document.createElement("h3");
    heading.textContent = "Reprendre la mission";
    const note = document.createElement("p");
    note.className = "mission-recap-note";
    note.textContent = recap.note || "Aucune note de reprise.";
    const next = document.createElement("p");
    next.textContent = recap.next ? "Prochain créneau · " + formatNext(recap.next) : formatNext();
    container.replaceChildren(heading, note, next);
    renderWorkTools(container, recap, mission);
    if (!recap.hasRepository) return;
    const commitHeading = document.createElement("h4");
    commitHeading.textContent = "Derniers commits GitHub";
    container.append(commitHeading);
    if (recap.commits.length) {
      const commits = document.createElement("ul");
      for (const commit of recap.commits) {
        const row = document.createElement("li");
        row.textContent = [commit.date?.slice(0, 10), commit.title].filter(Boolean).join(" · ");
        commits.append(row);
      }
      container.append(commits);
    } else {
      const hint = document.createElement("p");
      hint.textContent = recap.githubError || "Aucun commit à afficher.";
      container.append(hint);
    }
  }

  let focusMissionId = null;

  function renderMissions() {
    timers.clear();
    list.replaceChildren();
    if (!missions.length) {
      const empty = document.createElement("p");
      empty.className = "form-hint";
      empty.textContent = "Aucune mission enregistrée.";
      list.append(empty);
      return;
    }
    for (const mission of missions) {
      const card = document.createElement("article");
      card.className = "mission-card";
      card.tabIndex = -1;
      card.dataset.missionId = mission.id;
      const heading = document.createElement("h2");
      heading.textContent = mission.name;
      const identity = document.createElement("div");
      identity.className = "mission-identity";
      identity.append(heading);
      if (mission.client) {
        const client = document.createElement("p");
        client.textContent = mission.client;
        identity.append(client);
      }
      const next = document.createElement("p");
      next.className = "mission-next";
      next.textContent = mission.nextEntry ? "À venir · " + formatNext(mission.nextEntry) : formatNext();
      const note = document.createElement("p");
      note.className = "mission-preview-note";
      note.textContent = mission.note || "";
      note.hidden = !mission.note;
      const details = document.createElement("ul");
      const repository = mission.githubUrl || mission.links.find(({ url }) =>
        /^https:\/\/github\.com\/[a-z0-9-]+\/[a-z0-9_.-]+\/?(?:[?#].*)?$/i.test(url)
      )?.url;
      const lines = [
        repository,
        mission.folder,
        mission.commandId && (commands.find(({ id }) => id === mission.commandId)?.name || "Commande supprimée"),
        ...mission.links.map(({ label }) => label)
      ];
      for (const line of lines.filter(Boolean)) {
        const item = document.createElement("li");
        item.textContent = line;
        details.append(item);
      }

      const result = document.createElement("ul");
      result.className = "mission-results";
      result.setAttribute("aria-live", "polite");
      const actions = document.createElement("div");
      actions.className = "mission-card-actions";
      const launch = button("Lancer la mission", async () => {
        launch.disabled = true;
        result.textContent = "Ouverture de la mission…";
        try {
          const report = await api.runMission(mission.id);
          result.replaceChildren(...report.map(({ name, success, error }) => {
            const item = document.createElement("li");
            item.textContent = success ? `${name} ouvert.` : `${name} — ${error}`;
            item.classList.toggle("form-error", !success);
            return item;
          }));
        } catch (error) {
          result.textContent = errorText(error);
        } finally {
          launch.disabled = false;
        }
      }, false);
      const edit = button("Modifier", () => openEditor(mission));
      const remove = button("Supprimer", async () => {
        if (!window.confirm(`Supprimer la mission « ${mission.name} » ?`)) return;
        remove.disabled = true;
        try {
          missions = await api.deleteMission(mission.id);
          if (editingId === mission.id) closeEditor();
          renderMissions();
          status.textContent = "Mission supprimée.";
        } catch (error) {
          status.textContent = errorText(error);
        } finally {
          remove.disabled = false;
        }
      });
      const recap = document.createElement("section");
      recap.className = "mission-recap";
      recap.hidden = true;
      const recapButton = button("Reprendre le développement", async () => {
        if (!recap.hidden) {
          recap.hidden = true;
          timers.delete(mission.id);
          recapButton.setAttribute("aria-expanded", "false");
          recapButton.textContent = "Reprendre le développement";
          return;
        }
        recap.hidden = false;
        recapButton.setAttribute("aria-expanded", "true");
        recap.textContent = "Chargement du récap…";
        recapButton.disabled = true;
        try {
          renderRecap(recap, await api.getMissionRecap(mission.id), mission);
        } catch (error) {
          recap.textContent = errorText(error);
        } finally {
          recapButton.disabled = false;
          recapButton.textContent = "Fermer le récap";
        }
      });
      recapButton.setAttribute("aria-expanded", "false");
      const plan = button("Planifier", () => {
        document.dispatchEvent(new CustomEvent("venom:plan-mission", { detail: mission.id }));
      });
      actions.append(launch, plan, recapButton);
      if (repository) actions.append(button("Analyser le dépôt", () => openMissionChat(mission)));
      actions.append(edit, remove);
      const resources = document.createElement("details");
      resources.className = "mission-resources";
      const label = document.createElement("summary");
      label.textContent = "Ressources";
      resources.append(label, details);
      card.append(identity, next, note, actions, result, resources, recap);
      list.append(card);
    }
  }

  create.addEventListener("click", () => openEditor());
  document.getElementById("cancel-mission").addEventListener("click", closeEditor);
  addLink.addEventListener("click", () => addLinkRow().focus());
  document.getElementById("browse-mission-folder").addEventListener("click", async () => {
    try {
      const folder = await api.pickMissionFolder();
      if (folder) folderInput.value = folder;
    } catch (error) {
      formError.textContent = errorText(error);
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (saving) return;
    saving = true;
    event.submitter.disabled = true;
    formError.textContent = "";
    try {
      missions = await api.saveMission({
        id: editingId,
        name: nameInput.value,
        client: clientInput.value,
        folder: folderInput.value,
        githubUrl: githubInput.value,
        note: noteInput.value,
        commandId: commandSelect.value,
        links: [...links.children].map((row) => ({
          label: row.querySelector(".mission-link-label").value,
          url: row.querySelector(".mission-link-url").value
        }))
      });
      closeEditor();
      renderMissions();
      status.textContent = "Mission enregistrée.";
    } catch (error) {
      formError.textContent = errorText(error);
    } finally {
      saving = false;
      event.submitter.disabled = false;
    }
  });

  const missionsNav = document.querySelector('[data-view="missions"]');
  document.addEventListener("venom:open-mission", ({ detail }) => {
    focusMissionId = detail;
    missionsNav.click();
  });

  missionsNav.addEventListener("click", async () => {
    try {
      [missions, commands] = await Promise.all([api.getMissions(), api.getCommands()]);
      create.disabled = false;
      renderMissions();
      if (focusMissionId) {
        const card = [...list.children].find((item) => item.dataset.missionId === focusMissionId);
        card?.focus();
        card?.scrollIntoView({ block: "nearest" });
        focusMissionId = null;
      }
    } catch (error) {
      status.textContent = errorText(error);
    }
  });
})();
