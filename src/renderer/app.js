const navButtons = document.querySelectorAll(".nav-button");
const views = document.querySelectorAll(".view");
const messages = document.getElementById("messages");
const chatForm = document.getElementById("chat-form");
const chatInput = document.getElementById("chat-input");
const assistantOrbs = document.querySelectorAll(".assistant-orb");
const assistantPresenceLabels = document.querySelectorAll(".assistant-presence-label");

let activeChatRequests = 0;

const modeSelect = document.getElementById("venom-mode");
const modeStatus = document.getElementById("mode-status");
const modeBackgrounds = [...document.querySelectorAll(".mode-background")];
let currentMode;
let modeAnimations = [];
let modeThemeTimer;
let workBriefingSession;

function applyMode(value, animate = true) {
  if (value !== "bureau" && value !== "travail") return;
  const mode = value;
  const previous = currentMode;
  const changed = previous !== mode;
  const orb = document.getElementById("assistant-orb-center");
  const startHue = changed && animate ? getComputedStyle(orb).getPropertyValue("--orb-hue") : "";
  currentMode = mode;
  modeSelect.value = mode;
  if (!changed) return;
  workBriefingSession = null;
  clearTimeout(modeThemeTimer);
  const root = document.documentElement;
  const background = modeBackgrounds.find((layer) => layer.dataset.theme === mode);
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const reveal = animate && root.dataset.mode && root.dataset.mode !== mode &&
    !reduced && document.getElementById("chat").classList.contains("active");
  if (!reveal) {
    root.dataset.mode = mode;
    showWorkspace(mode);
  }
  for (const layer of modeBackgrounds) {
    layer.hidden = layer !== background && !reveal;
    layer.style.zIndex = layer === background ? "-1" : "-2";
  }
  if (!animate) return;
  modeStatus.textContent = mode === "travail" ? "Mode Travail activé." : "Mode Bureau activé.";
  const work = mode === "travail";
  const accent = work ? "#ff315d" : "#bb9af8";
  const duration = reduced ? 180 : work ? 1300 : 1550;
  const orbStyle = getComputedStyle(orb);
  const start = {
    scale: orbStyle.scale === "none" ? 1 : orbStyle.scale,
    rotate: orbStyle.rotate === "none" ? "0deg" : orbStyle.rotate,
    easing: "ease-in-out"
  };
  modeAnimations.forEach((animation) => animation.cancel());
  const frame = orb.closest(".chat-visualizer");
  const wave = orb.querySelector(".orb-mode-ring");
  modeAnimations = [modeSelect, frame].map((element) => element.animate([
    { outline: "2px solid transparent", outlineOffset: "2px" },
    { outline: `2px solid ${accent}`, outlineOffset: reduced ? "2px" : "5px", offset: 0.22 },
    { outline: "2px solid transparent", outlineOffset: reduced ? "2px" : "9px" }
  ], { duration, easing: "ease-out" }));
  if (!reduced) {
    const release = work ? 520 : 640;
    const changeColor = release / duration;
    const targetHue = work ? "0deg" : "-79deg";
    modeAnimations.push(orb.animate([
      { ...start, "--orb-hue": startHue },
      { scale: 0.9, rotate: work ? "40deg" : "-32deg", "--orb-hue": targetHue, offset: changeColor, easing: "cubic-bezier(.16,1,.3,1)" },
      { scale: 1, rotate: "0deg", "--orb-hue": targetHue }
    ], { duration, fill: "backwards" }));
    if (reveal) {
      const bounds = background.getBoundingClientRect();
      const orbBounds = orb.getBoundingClientRect();
      const x = orbBounds.left + orbBounds.width / 2 - bounds.left;
      const y = orbBounds.top + orbBounds.height / 2 - bounds.top;
      const radius = Math.hypot(Math.max(x, bounds.width - x), Math.max(y, bounds.height - y));
      const circle = (size) => `circle(${size}px at ${x}px ${y}px)`;
      const propagation = background.animate([
        { clipPath: circle(0) },
        { clipPath: circle(radius + 2) }
      ], { delay: release, duration: duration - release, fill: "backwards", easing: "cubic-bezier(.35,0,.25,1)" });
      modeThemeTimer = setTimeout(() => { root.dataset.mode = mode; }, release);
      propagation.finished.then(() => {
        if (currentMode !== mode) return;
        root.dataset.mode = mode;
        for (const layer of modeBackgrounds) layer.hidden = layer !== background;
        showWorkspace(mode);
      }, () => {});
      modeAnimations.push(propagation);
    }
    const header = document.querySelector("#chat .page-header");
    modeAnimations.push(header.animate([
      { boxShadow: "inset 0 0 0 transparent" },
      { boxShadow: `inset 0 -3px 24px ${accent}66`, offset: 0.22 },
      { boxShadow: "inset 0 0 0 transparent" }
    ], { delay: release, duration: duration - release, easing: "ease-out" }));
    modeAnimations.push(wave.animate([
      { opacity: 0.85, scale: 0.25, color: accent },
      { opacity: 0, scale: work ? 1.85 : 2.05, color: accent }
    ], { delay: release, duration: duration - release, easing: "cubic-bezier(.16,1,.3,1)" }));
  } else {
    modeAnimations.push(wave.animate([
      { opacity: 0, color: accent },
      { opacity: 0.75, color: accent, offset: 0.3 },
      { opacity: 0, color: accent }
    ], { duration: 650, easing: "ease-in-out" }));
  }
  if (work && window.venomVoice) {
    workBriefingSession = window.venomVoice.session();
    announceWorkBriefing(window.venomVoice.openSession());
  }
}

async function announceWorkBriefing(openVoice) {
  const transition = modeAnimations;
  const voice = await openVoice;
  if (!voice || modeAnimations !== transition) return;
  const stillActive = () => currentMode === "travail" && window.venomVoice?.session() === voice;
  const details = window.launchAI.getWorkBriefing().catch(() => null);
  await Promise.allSettled(transition.map((animation) => animation.finished));
  if (!stillActive()) return;
  window.launchAI.playWorkMusic().catch(() => {
    if (stillActive()) document.getElementById("voice-status").textContent = "Impossible d’ouvrir le morceau dans Spotify.";
  });
  const briefing = await details;
  if (!stillActive()) return;
  const entries = briefing?.entries;
  const items = entries?.slice(0, 3).map(({ start, title }) =>
    [start?.replace(":", " h "), title.slice(0, 55)].filter(Boolean).join(", "));
  const planning = !items ? "Je n’ai pas pu consulter votre planning."
    : !items.length ? "Votre planning est libre aujourd’hui."
      : `Sur votre planning, je vois ${items.join(" ; ")}.${entries.length > items.length ? ` Et ${entries.length - items.length} autre(s) événement(s).` : ""}`;
  const count = briefing?.mailCount;
  const mail = count == null ? "Le nombre de nouveaux mails est indisponible."
    : count === 0 ? "Vous n’avez reçu aucun nouveau mail au cours des sept dernières heures."
      : `Au cours des sept dernières heures, vous avez reçu ${briefing.spokenMailCount} ${count === 1 ? "nouveau mail" : "nouveaux mails"}.`;
  window.venomVoice.speak(voice, `Bonjour Mathias. ${planning} ${mail}`);
}

window.launchAI.onModeChanged(applyMode);

modeSelect.addEventListener("change", async () => {
  modeSelect.disabled = true;
  try {
    applyMode(await window.launchAI.setMode(modeSelect.value));
  } catch {
    modeSelect.value = currentMode || "travail";
    modeStatus.textContent = "Le mode n’a pas pu être enregistré.";
  } finally {
    modeSelect.disabled = false;
  }
});

const activityLabels = {
  thinking: "Je réfléchis",
  planning: "Consultation du planning",
  "planning-search": "Recherche d’un créneau",
  "github-reading": "Lecture du dépôt",
  "github-analysis": "Analyse du dépôt",
  gmail: "Consultation de Gmail",
  web: "Recherche sur le web"
};
let orbActivity = "thinking";
let activitySince = 0;
let activityTimer;

function updateAssistantPresence() {
  const working = activeChatRequests > 0 || activityTimer !== undefined;
  const voiceLabel = window.venomVoice?.label();
  const voicePhase = window.venomVoice?.session()?.phase || "";
  const state = working ? "thinking" : voiceLabel ? "listening" : (chatInput.value.trim() ? "typing" : "ready");
  const phase = working ? "thinking" : voicePhase || state;
  const label = working ? activityLabels[orbActivity] : voiceLabel || (state === "typing" ? "Saisie en cours" : "Prêt");
  assistantOrbs.forEach((orb) => {
    if (orb.dataset.state !== state) orb.dataset.state = state;
    orb.dataset.activity = working ? orbActivity : "";
    orb.dataset.phase = phase;
  });
  assistantPresenceLabels.forEach((item) => {
    if (item.textContent !== label) item.textContent = label;
  });
}

function setOrbActivity(activity) {
  clearTimeout(activityTimer);
  activityTimer = undefined;
  orbActivity = activity;
  activitySince = performance.now();
  updateAssistantPresence();
}

function finishOrbActivity(success) {
  if (!success || orbActivity === "thinking") {
    setOrbActivity("thinking");
  } else {
    // Let brief local operations leave a readable status without delaying their answer.
    const remaining = Math.max(0, 500 - (performance.now() - activitySince));
    if (remaining) {
      activityTimer = setTimeout(() => {
        activityTimer = undefined;
        setOrbActivity("thinking");
      }, remaining);
    } else {
      setOrbActivity("thinking");
    }
  }
  if (!success) return;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  for (const pulse of document.querySelectorAll(".orb-completion-pulse")) {
    pulse.getAnimations().forEach((animation) => animation.cancel());
    pulse.animate([
      { opacity: 0, scale: reduced ? 1 : 0.65 },
      { opacity: reduced ? 0.26 : 0.8, offset: 0.24 },
      { opacity: 0, scale: reduced ? 1 : 1.55 }
    ], { duration: 620, easing: "ease-out" });
  }
}

chatInput.addEventListener("input", updateAssistantPresence);

document.querySelectorAll("[data-prompt]").forEach((button) => {
  button.addEventListener("click", () => {
    chatInput.value = button.dataset.prompt || "";
    chatForm.requestSubmit();
  });
});

document.querySelectorAll("[data-open-view]").forEach((button) => {
  button.addEventListener("click", () => document.querySelector(`[data-view="${button.dataset.openView}"]`).click());
});

document.querySelectorAll("[data-personal-url]").forEach((button) => {
  button.addEventListener("click", async () => {
    const status = document.getElementById("personal-launch-status");
    status.textContent = "";
    try {
      await window.launchAI.runAction({ type: "openUrl", value: button.dataset.personalUrl });
    } catch {
      status.textContent = "Impossible d’ouvrir ce raccourci.";
    }
  });
});

document.querySelectorAll("[data-chat-draft]").forEach((button) => {
  button.addEventListener("click", () => {
    if (visibleWorkspace === "bureau" && button.hasAttribute("data-work-only")) return;
    document.getElementById("clear-chat-project").click();
    chatInput.value = button.dataset.chatDraft;
    chatInput.focus();
    updateAssistantPresence();
  });
});

navButtons.forEach((button) => {
  button.addEventListener("click", () => {
    navButtons.forEach((item) => {
      item.classList.remove("active");
      item.removeAttribute("aria-current");
    });
    views.forEach((item) => item.classList.remove("active"));
    button.classList.add("active");
    button.setAttribute("aria-current", "page");
    document.getElementById(button.dataset.view).classList.add("active");
    const breadcrumb = document.getElementById("breadcrumb-current");
    if (breadcrumb) breadcrumb.textContent = button.querySelector("span").textContent;
    if (button.dataset.view === "commands") loadDisplays();
    if (button.dataset.view === "launcher" && visibleWorkspace === "bureau") loadRecentApps();
    if (button.dataset.view === "chat" && visibleWorkspace === "travail") refreshWorkToday();
  });
});

const recentApps = document.getElementById("recent-apps");
const recentAppsStatus = document.getElementById("recent-apps-status");
const refreshRecentApps = document.getElementById("refresh-recent-apps");
refreshRecentApps.addEventListener("click", loadRecentApps);

async function loadRecentApps() {
  if (refreshRecentApps.disabled) return;
  refreshRecentApps.disabled = true;
  recentApps.replaceChildren();
  recentAppsStatus.textContent = "Chargement des applications Windows…";
  try {
    const apps = await window.launchAI.getRecentApps();
    recentAppsStatus.textContent = apps.length ? "" : "Windows n’a remonté aucune application récente.";
    for (const { id, name } of apps) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "quick-action";
      const label = document.createElement("strong");
      label.textContent = name;
      const arrow = document.createElement("span");
      arrow.className = "quick-action-arrow";
      arrow.setAttribute("aria-hidden", "true");
      arrow.textContent = "↗";
      button.append(label, arrow);
      button.addEventListener("click", async () => {
        button.disabled = true;
        recentAppsStatus.textContent = "";
        try {
          await window.launchAI.openRecentApp(id);
        } catch {
          recentAppsStatus.textContent = `Impossible d’ouvrir ${name}.`;
        } finally {
          button.disabled = false;
        }
      });
      recentApps.append(button);
    }
  } catch {
    recentAppsStatus.textContent = "Impossible de charger les applications récentes.";
  } finally {
    refreshRecentApps.disabled = false;
  }
}

function addMessage(role, content) {
  const element = document.createElement("div");
  element.className = `message ${role}`;
  if (role === "assistant") {
    renderAssistantMessage(element, content);
  } else {
    element.textContent = content;
  }
  messages.appendChild(element);
  messages.scrollTop = messages.scrollHeight;
  return element;
}

function appendInlineContent(element, text) {
  const tokenPattern = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*([^*]+)\*\*|(https?:\/\/[^\s<>"']+)/g;
  let lastIndex = 0;
  let match;

  while ((match = tokenPattern.exec(text))) {
    if (match[3]) {
      element.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
      const strong = document.createElement("strong");
      strong.textContent = match[3];
      element.appendChild(strong);
      lastIndex = match.index + match[0].length;
      continue;
    }

    let url = match[2] || match[4];
    let trailingText = "";
    if (match[4]) {
      trailingText = /[.,!?;:)\]]+$/.exec(url)?.[0] || "";
      url = url.slice(0, url.length - trailingText.length);
    }

    element.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
    try {
      const parsedUrl = new URL(url);
      if (!["http:", "https:"].includes(parsedUrl.protocol)) {
        element.appendChild(document.createTextNode(match[0]));
      } else {
        const link = document.createElement("a");
        link.href = parsedUrl.toString();
        link.textContent = match[1] || url;
        link.rel = "noreferrer";
        link.addEventListener("click", (event) => {
          event.preventDefault();
          window.launchAI.runAction({ type: "openUrl", value: link.href }).catch((error) => {
            link.title = `Impossible d'ouvrir le lien : ${error.message}`;
          });
        });
        element.appendChild(link);
        if (trailingText) element.appendChild(document.createTextNode(trailingText));
      }
    } catch {
      element.appendChild(document.createTextNode(match[0]));
    }
    lastIndex = match.index + match[0].length;
  }
  element.appendChild(document.createTextNode(text.slice(lastIndex)));
}

function renderAssistantMessage(element, content) {
  element.replaceChildren();
  let text = String(content || "");
  if (/\*\*Expéditeur\s*:/.test(text) && /\*\*Résumé\s*:/.test(text)) {
    text = text
      .replace(/\s+(?=\d+\.\s+\*\*Expéditeur\s*:)/g, "\n")
      .replace(/\s+(?=\*\*(?:Objet|Date|Résumé)\s*:)/g, "\n  ");
  }
  const lines = text.split(/\r?\n/);
  const rawContent = document.createElement("div");
  rawContent.className = "message-content";
  let activeList = null;
  let activeListType = "";
  let currentListItem = null;

  lines.forEach((line) => {
    if (!line.trim()) {
      currentListItem = null;
      return;
    }

    const numberedItem = /^\s*\d+\.\s+(.+)$/.exec(line);
    const bulletedItem = /^\s*[-*]\s+(.+)$/.exec(line);
    if (numberedItem || bulletedItem) {
      const listType = numberedItem ? "ol" : "ul";
      if (activeListType !== listType) {
        activeList = document.createElement(listType);
        activeList.className = "message-list";
        rawContent.appendChild(activeList);
        activeListType = listType;
      }
      currentListItem = document.createElement("li");
      appendInlineContent(currentListItem, (numberedItem || bulletedItem)[1]);
      activeList.appendChild(currentListItem);
      return;
    }

    if (currentListItem && /^\s{2,}\S/.test(line)) {
      currentListItem.appendChild(document.createElement("br"));
      appendInlineContent(currentListItem, line.trim());
      return;
    }

    currentListItem = null;
    activeList = null;
    activeListType = "";
    const markdownHeading = /^\s{0,3}#{1,3}\s+(.+?)\s*#*\s*$/.exec(line);
    const paragraph = document.createElement("p");
    if (markdownHeading) {
      paragraph.className = "message-section-marker";
      appendInlineContent(paragraph, markdownHeading[1]);
    } else {
      appendInlineContent(paragraph, line);
    }
    rawContent.appendChild(paragraph);
  });

  const formattedContent = document.createElement("div");
  formattedContent.className = "message-content";
  const nodes = Array.from(rawContent.childNodes);
  let sectionGrid = null;
  for (let index = 0; index < nodes.length;) {
    const node = nodes[index];
    const next = nodes[index + 1];
    const isSectionTitle = node.nodeName === "P" && (
      node.classList.contains("message-section-marker")
      || (node.children.length === 1
        && node.firstElementChild.nodeName === "STRONG"
        && node.textContent.trim() === node.firstElementChild.textContent.trim())
    );
    if (isSectionTitle && next && ["UL", "OL"].includes(next.nodeName)) {
      if (!sectionGrid) {
        sectionGrid = document.createElement("div");
        sectionGrid.className = "message-sections";
        formattedContent.appendChild(sectionGrid);
      }
      const section = document.createElement("section");
      section.className = "message-section";
      const heading = document.createElement("h3");
      heading.className = "message-section-title";
      heading.textContent = node.textContent;
      section.appendChild(heading);
      index++;
      while (index < nodes.length && ["UL", "OL"].includes(nodes[index].nodeName)) {
        section.appendChild(nodes[index]);
        index++;
      }
      sectionGrid.appendChild(section);
      continue;
    }

    sectionGrid = null;
    formattedContent.appendChild(node);
    index++;
  }
  element.appendChild(formattedContent);
}

const sendButton = chatForm.querySelector('button[type="submit"]');
const stopButton = document.getElementById("stop-chat");
const historyToggle = document.getElementById("chat-history");
const clearHistory = document.getElementById("clear-history");
const historyKey = "venom.chat.history";
const chat = document.getElementById("chat");
const welcome = document.getElementById("chat-welcome");
const workToday = document.getElementById("work-today");
const workspaces = Object.fromEntries(["travail", "bureau"].map((mode) => [mode, {
  historyKey: mode === "travail" ? historyKey : historyKey + ".bureau",
  messages: document.createDocumentFragment(),
  conversation: [],
  draft: "",
  mission: null
}]));
let visibleWorkspace;
let pendingRequest;
let activeMissionId = null;
const projectContext = document.getElementById("chat-project");
const projectName = document.getElementById("chat-project-name");

function selectMissionContext(mission) {
  workspaces.travail.mission = mission;
  activeMissionId = mission.id;
  projectName.textContent = mission.name;
  projectContext.hidden = false;
}

function openMissionChat(mission) {
  selectMissionContext(mission);
  document.querySelector('[data-view="chat"]').click();
  chatInput.value = "Présente-moi le projet, ses technologies et ses changements récents.";
  chatInput.focus();
  updateAssistantPresence();
  if (!pendingRequest) chatForm.requestSubmit();
}

document.getElementById("clear-chat-project").addEventListener("click", () => {
  if (visibleWorkspace === "travail") workspaces.travail.mission = null;
  activeMissionId = null;
  projectContext.hidden = true;
  chatInput.focus();
});

function revealChat() {
  chat.classList.remove("chat-empty");
  welcome.remove();
}

function saveChatHistory(workspace) {
  if (!historyToggle.checked) return;
  const recent = workspace.conversation.filter((message) => !message.private).slice(-100);
  try {
    localStorage.setItem(workspace.historyKey, JSON.stringify(recent));
  } catch {
    // The conversation is still available for the current session.
  }
}

function showWorkspace(mode) {
  if (visibleWorkspace === mode) return;
  welcome.remove();
  if (visibleWorkspace) {
    const previous = workspaces[visibleWorkspace];
    previous.draft = chatInput.value;
    previous.messages.append(...messages.childNodes);
  }
  visibleWorkspace = mode;
  document.documentElement.dataset.workspace = mode;
  chat.querySelector("h1").textContent = mode === "travail" ? "Espace Travail" : "Espace Bureau";
  const workspace = workspaces[mode];
  if (workspace.messages.hasChildNodes()) messages.append(workspace.messages);
  else {
    for (const { role, content } of workspace.conversation) addMessage(role, content);
  }
  if (messages.childElementCount) revealChat();
  else {
    messages.append(welcome);
    chat.classList.toggle("chat-empty", mode === "bureau");
  }
  chatInput.value = workspace.draft;
  activeMissionId = workspace.mission?.id || null;
  projectName.textContent = workspace.mission?.name || "";
  projectContext.hidden = !activeMissionId;
  closeChatAgenda();
  updateAssistantPresence();
  messages.scrollTop = messages.scrollHeight;
  const activeWorkView = document.querySelector(".nav-button.active[data-work-only]");
  if (mode === "bureau" && activeWorkView) document.querySelector('[data-view="chat"]').click();
  if (mode === "bureau" && document.getElementById("launcher").classList.contains("active")) loadRecentApps();
  if (mode === "travail") refreshWorkToday();
}

async function refreshWorkToday() {
  const today = new Date();
  const date = [today.getFullYear(), today.getMonth() + 1, today.getDate()]
    .map((part) => String(part).padStart(2, "0")).join("-");
  const label = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" }).format(today);
  try {
    const entries = (await window.launchAI.getPlanning()).filter((entry) => entry.date === date)
      .sort((a, b) => (a.start || "99:99").localeCompare(b.start || "99:99"));
    workToday.replaceChildren(buildPlanningDay({ date, label, entries, conflicts: [] }));
  } catch {
    workToday.textContent = "Le planning du jour est indisponible.";
  }
}

function buildPlanningDay(day) {
  const card = document.createElement("section");
  card.className = "chat-day-card";
  const heading = document.createElement("h3");
  heading.textContent = day.label;
  const header = document.createElement("header");
  const count = document.createElement("p");
  count.textContent = [day.mission, day.entries.length === 1 ? "1 entrée" : `${day.entries.length} entrées`]
    .filter(Boolean).join(" · ");
  header.append(heading, count);
  card.append(header);
  if (!day.entries.length) {
    const empty = document.createElement("p");
    empty.className = "chat-day-empty";
    empty.textContent = "Rien de prévu pour cette journée.";
    card.append(empty);
  } else {
    const rows = document.createElement("ul");
    for (const entry of day.entries) {
      const row = document.createElement("li");
      const time = document.createElement("span");
      time.className = "chat-day-time";
      time.textContent = [entry.start, entry.end].filter(Boolean).join(" – ") || "Sans horaire";
      const summary = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = entry.title;
      summary.append(title);
      if (entry.details) {
        const notes = document.createElement("p");
        notes.textContent = entry.details;
        summary.append(notes);
      }
      row.append(time, summary);
      rows.append(row);
    }
    card.append(rows);
  }
  for (const conflict of day.conflicts || []) {
    const warning = document.createElement("p");
    warning.className = "form-error";
    warning.textContent = conflict;
    card.append(warning);
  }
  const link = document.createElement("button");
  link.type = "button";
  link.className = "secondary-button";
  link.textContent = "Ouvrir cette journée";
  link.addEventListener("click", () => document.dispatchEvent(
    new CustomEvent("venom:open-planning-date", { detail: day.date })
  ));
  card.append(link);
  return card;
}

function renderPlanningDay(container, day) {
  container.classList.add("message-with-day");
  container.replaceChildren(buildPlanningDay(day));
}

const chatAgenda = document.getElementById("chat-agenda");
const agendaContent = document.getElementById("chat-agenda-content");

function closeChatAgenda() {
  chatAgenda.hidden = true;
  agendaContent.replaceChildren();
}

document.getElementById("close-chat-agenda").addEventListener("click", () => {
  closeChatAgenda();
  chatInput.focus();
});

function appendChatSources(container, sections) {
  for (const [type, records] of sections) {
    if (!Array.isArray(records) || !records.length) continue;
    const details = document.createElement("details");
    details.className = "chat-source-details";
    details.open = type === "workspace";
    const title = document.createElement("summary");
    title.textContent = type === "github" ? "Dépôt GitHub consulté" :
      type === "web" ? "Sources web consultées" :
      type === "gmail" ? "Messages Gmail consultés" : "Résultat du lancement";
    const list = document.createElement("ul");
    for (const record of records) {
      const item = document.createElement("li");
      if (["web", "github"].includes(type) && /^https?:\/\//i.test(record.url || "")) {
        const link = document.createElement("a");
        link.href = record.url;
        link.textContent = record.title || record.url;
        link.addEventListener("click", (event) => {
          event.preventDefault();
          window.launchAI.runAction({ type: "openUrl", value: link.href });
        });
        item.append(link);
      } else {
        item.textContent = type === "gmail" ? [record.subject, record.from, record.date].filter(Boolean).join(" ? ") :
          record.name + " · " + (record.success ? "fenêtre placée" : record.error);
      }
      list.append(item);
    }
    details.append(title, list);
    container.append(details);
  }
}

for (const workspace of Object.values(workspaces)) {
  try {
    const stored = localStorage.getItem(workspace.historyKey);
    if (stored === null) continue;
    historyToggle.checked = true;
    const records = JSON.parse(stored);
    if (Array.isArray(records)) workspace.conversation = records.filter(
      (message) => ["user", "assistant"].includes(message?.role) && typeof message.content === "string"
    );
  } catch {
    // The affected workspace starts with an empty conversation.
  }
}
historyToggle.addEventListener("change", () => {
  for (const workspace of Object.values(workspaces)) {
    if (historyToggle.checked) saveChatHistory(workspace);
    else localStorage.removeItem(workspace.historyKey);
  }
});
clearHistory.addEventListener("click", () => {
  const workspace = workspaces[visibleWorkspace];
  if (!workspace) return;
  workspace.conversation = [];
  messages.replaceChildren(welcome);
  chat.classList.toggle("chat-empty", visibleWorkspace === "bureau");
  closeChatAgenda();
  saveChatHistory(workspace);
  chatInput.focus();
});
stopButton.addEventListener("click", () => {
  if (!pendingRequest) return;
  pendingRequest.stopped = true;
  stopButton.disabled = true;
  window.launchAI.stopChat(pendingRequest.id);
});

chatForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const content = chatInput.value.trim();
  if (!content || pendingRequest || !visibleWorkspace || visibleWorkspace !== currentMode) return;
  closeChatAgenda();

  const workspaceMode = visibleWorkspace;
  const workspace = workspaces[workspaceMode];
  const request = { id: crypto.randomUUID(), stopped: false, missionId: activeMissionId, voice: window.venomVoice?.session() };
  pendingRequest = request;
  if (request.voice) window.venomVoice.pausePlayback();
  revealChat();
  chatInput.value = "";
  addMessage("user", content);
  activeChatRequests++;
  sendButton.hidden = clearHistory.disabled = true;
  stopButton.hidden = stopButton.disabled = false;
  setOrbActivity("thinking");
  const pending = addMessage("assistant", "");
  pending.classList.add("message-pending");
  pending.setAttribute("role", "status");
  pending.textContent = "L’assistant réfléchit…";
  const sections = new Map();
  let completed = false;
  let dayCard;
  const modeAtStart = currentMode;
  const unsubscribe = window.launchAI.onChatUpdate(({ requestId, type, data }) => {
    if (requestId !== request.id || request.stopped) return;
    if (type === "planning-day") {
      dayCard = data;
      return;
    }
    if (type === "activity") {
      if (Object.hasOwn(activityLabels, data)) setOrbActivity(data);
      return;
    }
    if (type === "project") {
      if (visibleWorkspace === workspaceMode && activeMissionId === request.missionId) selectMissionContext(data);
      request.missionId = data.id;
      return;
    }
    if (!["workspace", "web", "gmail", "github", "planning"].includes(type)) return;
    const records = type === "workspace" ? data.windows : data;
    sections.set(type, [...(sections.get(type) || []), ...records]);
  });

  try {
    const user = { role: "user", content };
    const context = workspace.conversation.filter((message) => !message.private && (message.missionId || null) === request.missionId);
    if (workspace.conversation.at(-1)?.planning &&
        /^(?:et\s+)?(?:demain|aujourd['’]hui|cette semaine|la semaine prochaine)[.!?\s]*$/i.test(content)) {
      context.push({ role: "user", content: "Montre-moi mon planning." });
    }
    const response = await window.launchAI.sendChat([...context, user], request.id, request.missionId, Boolean(request.voice));
    if (response?.mode && !request.stopped) {
      applyMode(response.mode);
      await Promise.allSettled(modeAnimations.map((animation) => animation.finished));
      if (!request.stopped && visibleWorkspace !== workspaceMode && visibleWorkspace === response.mode) {
        modeStatus.textContent = response.text;
        modeStatus.classList.add("mode-confirmation");
        const notice = modeStatus.animate([{ opacity: 0 }, { opacity: 1, offset: .12 }, { opacity: 1, offset: .8 }, { opacity: 0 }], {
          duration: 3200,
          fill: "none"
        });
        notice.onfinish = () => modeStatus.classList.remove("mode-confirmation");
      }
    }
    if (!request.stopped) {
      const text = (response?.mode ? response.text : response) || "Aucune réponse reçue.";
      if (dayCard) {
        renderPlanningDay(pending, dayCard);
        if (visibleWorkspace === workspaceMode) {
          agendaContent.replaceChildren(buildPlanningDay(dayCard));
          chatAgenda.hidden = false;
        }
      } else {
        renderAssistantMessage(pending, text);
      }
      const briefingReplacesConfirmation = response?.mode === "travail" &&
        modeAtStart !== "travail" && workBriefingSession === request.voice;
      if (request.voice && !briefingReplacesConfirmation && (visibleWorkspace === workspaceMode || visibleWorkspace === response?.mode)) {
        window.venomVoice.speak(request.voice, text);
      }
      completed = true;
      const isPrivate = sections.has("gmail") || sections.has("planning");
      workspace.conversation.push(
        { ...user, private: isPrivate, missionId: request.missionId },
        { role: "assistant", content: text, private: isPrivate, planning: sections.has("planning"), missionId: request.missionId }
      );
      saveChatHistory(workspace);
    }
  } catch (error) {
    if (!request.stopped) pending.textContent = `Erreur : ${error.message}`;
  } finally {
    if (request.stopped) pending.textContent = "Réponse interrompue.";
    unsubscribe();
    pending.classList.remove("message-pending");
    pending.removeAttribute("role");
    appendChatSources(pending, sections);
    messages.scrollTop = messages.scrollHeight;
    activeChatRequests--;
    pendingRequest = null;
    sendButton.hidden = clearHistory.disabled = false;
    stopButton.hidden = true;
    finishOrbActivity(completed && !request.stopped && modeAtStart === currentMode);
    updateAssistantPresence();
  }
});

document.querySelectorAll(".quick-action").forEach((button) => {
  button.addEventListener("click", () => {
    window.launchAI.runAction({
      type: button.dataset.action,
      value: button.dataset.value
    });
  });
});

async function loadSettings() {
  const settings = await window.launchAI.getSettings();
  if (currentMode === undefined) applyMode(settings.mode === "bureau" ? "bureau" : "travail", false);
  document.getElementById("providerUrl").value = settings.providerUrl || "";
  document.getElementById("model").value = settings.model || "";
  document.getElementById("apiKey").value = settings.apiKey || "";
  document.getElementById("systemPrompt").value = settings.systemPrompt || "";
  document.getElementById("gmailClientId").value = settings.gmailClientId || "";
  await loadGmailStatus();
}

function renderGmailStatus(status) {
  const statusElement = document.getElementById("gmail-status");
  const connectButton = document.getElementById("gmail-connect");
  const disconnectButton = document.getElementById("gmail-disconnect");
  if (status.error) {
    statusElement.textContent = `Gmail : ${status.error}`;
  } else if (status.connected && status.localProvider) {
    statusElement.textContent = "Gmail connecté. La recherche est disponible dans le chat avec Ollama local.";
  } else if (status.connected) {
    statusElement.textContent = "Gmail connecté, mais la lecture est désactivée tant que le fournisseur IA n'est pas local.";
  } else if (status.configured) {
    statusElement.textContent = status.clientSecretConfigured
      ? "Identifiants OAuth enregistrés. Connecte ton compte Google pour activer la recherche."
      : "Client ID enregistré. Saisis le secret client Google puis connecte ton compte.";
  } else {
    statusElement.textContent = "Configure un client OAuth Google pour connecter Gmail.";
  }
  connectButton.disabled = !status.configured;
  disconnectButton.disabled = !status.connected;
}

async function loadGmailStatus() {
  renderGmailStatus(await window.launchAI.getGmailStatus());
}

document.getElementById("settings-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  await window.launchAI.setSettings({
    providerUrl: document.getElementById("providerUrl").value.trim(),
    model: document.getElementById("model").value.trim(),
    apiKey: document.getElementById("apiKey").value,
    systemPrompt: document.getElementById("systemPrompt").value.trim(),
    gmailClientId: document.getElementById("gmailClientId").value.trim()
  });
  await loadGmailStatus();
  const button = event.submitter;
  const original = button.textContent;
  button.textContent = "Enregistré";
  setTimeout(() => { button.textContent = original; }, 1200);
});

document.getElementById("gmail-connect").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  const statusElement = document.getElementById("gmail-status");
  button.disabled = true;
  statusElement.textContent = "Ouverture de la connexion Google...";
  try {
    const settings = await window.launchAI.getSettings();
    settings.gmailClientId = document.getElementById("gmailClientId").value.trim();
    await window.launchAI.setSettings(settings);
    const clientSecret = document.getElementById("gmailClientSecret").value;
    renderGmailStatus(await window.launchAI.connectGmail(clientSecret));
  } catch (error) {
    statusElement.textContent = `Connexion Gmail impossible : ${error.message}`;
  } finally {
    document.getElementById("gmailClientSecret").value = "";
    button.disabled = !document.getElementById("gmailClientId").value.trim();
  }
});

document.getElementById("gmail-disconnect").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    renderGmailStatus(await window.launchAI.disconnectGmail());
  } catch (error) {
    document.getElementById("gmail-status").textContent = `Déconnexion Gmail impossible : ${error.message}`;
  } finally {
    button.disabled = (await window.launchAI.getGmailStatus()).connected === false;
  }
});

let profiles = [];

async function renderProfiles() {
  profiles = await window.launchAI.getProfiles();
  const list = document.getElementById("profile-list");
  list.replaceChildren();

  if (!profiles.length) {
    list.innerHTML = '<p class="message assistant">Aucun profil pour le moment.</p>';
    return;
  }

  profiles.forEach((profile) => {
    const card = document.createElement("article");
    card.className = "profile-card";
    card.innerHTML = `
      <div>
        <h3>${escapeHtml(profile.name)}</h3>
        <p>${profile.actions.length} action(s)</p>
      </div>
      <div>
        <button class="launch-profile">Lancer</button>
        <button class="delete-profile">Supprimer</button>
      </div>
    `;
    card.querySelector(".launch-profile").addEventListener("click", () => {
      profile.actions.forEach((action) => window.launchAI.runAction(action));
    });
    card.querySelector(".delete-profile").addEventListener("click", async () => {
      profiles = profiles.filter((item) => item.id !== profile.id);
      await window.launchAI.setProfiles(profiles);
      renderProfiles();
    });
    list.appendChild(card);
  });
}

function escapeHtml(value) {
  const element = document.createElement("span");
  element.textContent = value;
  return element.innerHTML;
}

document.getElementById("profile-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = document.getElementById("profile-name").value.trim();
  const type = document.getElementById("profile-type").value;
  const value = document.getElementById("profile-value").value.trim();
  if (!name || !value) return;

  profiles.push({
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    name,
    actions: [{ type, label: name, value }]
  });
  await window.launchAI.setProfiles(profiles);
  event.target.reset();
  renderProfiles();
});

function createWindowRow(saved) {
  const row = document.createElement("div");
  row.className = "window-row";
  row.savedWindow = saved;
  row.innerHTML = `
    <label>Application installée
      <div class="application-picker">
        <input class="application-search" type="search" placeholder="Filtrer la liste" aria-label="Filtrer les applications">
        <select class="window-application" required></select>
      </div>
    </label>
    <label>Arguments (facultatif)
      <input class="window-arguments" placeholder="Ex. --incognito">
    </label>
    <label>Écran
      <select class="window-display" required></select>
    </label>
    <label>Placement
      <select class="window-placement">
        <option value="left">Moitié gauche</option>
        <option value="right">Moitié droite</option>
        <option value="maximize">Plein écran</option>
      </select>
    </label>
    <button type="button" class="remove-window" title="Retirer cette fenêtre" aria-label="Retirer cette fenêtre">X</button>
  `;

  row.querySelector(".application-search").addEventListener("input", () => {
    populateApplicationSelect(row);
  });
  row.querySelector(".window-display").addEventListener("change", () => {
    populatePlacementSelect(row);
  });
  row.querySelector(".remove-window").addEventListener("click", () => {
    if (document.querySelectorAll(".window-row").length > 1) {
      row.remove();
      updateWindowRowButtons();
    }
  });
  populateApplicationSelect(row);
  populateDisplaySelect(row);
  if (saved) {
    const application = findSavedApplication(saved);
    const baseArgs = application?.arguments || "";
    const savedArgs = saved.arguments || "";
    row.querySelector(".window-arguments").value = savedArgs === baseArgs ? "" :
      baseArgs && savedArgs.startsWith(baseArgs + " ") ? savedArgs.slice(baseArgs.length + 1) : savedArgs;
    row.querySelector(".window-placement").value = saved.placement;
  }
  return row;
}

function populateApplicationSelect(row) {
  const select = row.querySelector(".window-application");
  const currentId = select.value === "saved" || !select.value
    ? (row.savedWindow ? findSavedApplication(row.savedWindow)?.id || "saved" : "")
    : select.value;
  const query = row.querySelector(".application-search").value.trim().toLowerCase();
  const matchingApplications = availableApplications.filter((application) => (
    application.name.toLowerCase().includes(query)
    || application.path.toLowerCase().includes(query)
  ));
  select.replaceChildren();

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = availableApplications.length
    ? "Choisir une application..."
    : "Chargement des applications...";
  select.appendChild(placeholder);

  matchingApplications.forEach((application) => {
    const option = document.createElement("option");
    option.value = application.id;
    option.textContent = application.name;
    select.appendChild(option);
  });
  const selected = availableApplications.find((application) => application.id === currentId);
  if (selected && !matchingApplications.includes(selected)) {
    select.appendChild(new Option(selected.name, selected.id));
  }
  if (selected) {
    select.value = currentId;
  } else if (currentId === "saved") {
    select.appendChild(new Option(row.savedWindow.name || row.savedWindow.path, "saved"));
    select.value = currentId;
  }
}

function populateDisplaySelect(row) {
  const select = row.querySelector(".window-display");
  const currentId = select.value || row.savedWindow?.displayId || "";
  select.replaceChildren();

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = availableDisplays.length
    ? "Choisir un écran..."
    : "Chargement des écrans...";
  select.appendChild(placeholder);

  availableDisplays.forEach((display) => {
    const option = document.createElement("option");
    option.value = display.id;
    option.textContent = display.name;
    select.appendChild(option);
  });
  if (availableDisplays.some((display) => display.id === currentId)) {
    select.value = currentId;
  } else if (currentId) {
    select.appendChild(new Option(`${row.savedWindow?.displayName || currentId} (déconnecté)`, currentId));
    select.value = currentId;
  } else if (availableDisplays.length) {
    const primaryDisplay = availableDisplays.find((display) => display.primary) || availableDisplays[0];
    select.value = primaryDisplay.id;
  }
  populatePlacementSelect(row);
}

function populatePlacementSelect(row) {
  const displayId = row.querySelector(".window-display").value;
  const display = availableDisplays.find((item) => item.id === displayId);
  const select = row.querySelector(".window-placement");
  const currentValue = select.value;
  const options = display && display.height > display.width
    ? [
      { value: "top", label: "Moitié haute" },
      { value: "bottom", label: "Moitié basse" },
      { value: "maximize", label: "Plein écran" }
    ]
    : [
      { value: "left", label: "Moitié gauche" },
      { value: "right", label: "Moitié droite" },
      { value: "maximize", label: "Plein écran" }
    ];

  select.replaceChildren();
  options.forEach((item) => {
    const option = document.createElement("option");
    option.value = item.value;
    option.textContent = item.label;
    select.appendChild(option);
  });
  select.value = options.some((item) => item.value === currentValue)
    ? currentValue
    : options[0].value;
}

async function loadDisplays() {
  const errorMessage = document.getElementById("displays-error");
  try {
    availableDisplays = await window.launchAI.getDisplays();
    errorMessage.textContent = "";
    document.querySelectorAll(".window-row").forEach(populateDisplaySelect);
    updateLayoutPreview();
    if (!availableDisplays.length) {
      errorMessage.textContent = "Aucun écran n'a été détecté.";
    }
  } catch (error) {
    errorMessage.textContent = `Impossible de détecter les écrans : ${error.message}`;
  }
}

async function loadApplications() {
  const errorMessage = document.getElementById("applications-error");
  try {
    availableApplications = await window.launchAI.getApplications();
    document.querySelectorAll(".window-row").forEach(populateApplicationSelect);
    updateLayoutPreview();
    if (!availableApplications.length) {
      errorMessage.textContent = "Aucune application de bureau trouvée dans le menu Démarrer ou la liste des programmes installés.";
    }
  } catch (error) {
    errorMessage.textContent = `Impossible de charger les applications : ${error.message}`;
  }
}

function updateWindowRowButtons() {
  const rows = document.querySelectorAll(".window-row");
  rows.forEach((row) => {
    row.querySelector(".remove-window").disabled = rows.length === 1;
  });
  document.getElementById("add-window").disabled = rows.length >= 12;
  updateLayoutPreview();
}

document.getElementById("add-window").addEventListener("click", () => {
  document.getElementById("command-windows").appendChild(createWindowRow());
  updateWindowRowButtons();
});

let commands = [];
let availableApplications = [];
let availableDisplays = [];

document.addEventListener("venom:open-command", async ({ detail }) => {
  document.querySelector('[data-view="commands"]').click();
  await renderCommands();
  const card = [...document.querySelectorAll(".command-card")].find((item) => item.dataset.commandId === detail);
  card?.focus({ preventScroll: true });
  card?.scrollIntoView({ block: "nearest" });
});

let editingCommandId = null;
const commandForm = document.getElementById("command-form");
const commandName = document.getElementById("command-name");
const commandWindows = document.getElementById("command-windows");
const editError = document.getElementById("command-edit-error");

function findSavedApplication(saved) {
  const matches = availableApplications.filter((application) => (
    application.path === saved.path && (application.appId || "") === (saved.appId || "")
  ));
  return matches.find((application) => application.id === saved.applicationId)
    || matches.find((application) => application.name === saved.name) || matches[0];
}

function updateLayoutPreview() {
  const preview = document.getElementById("layout-preview");
  preview.replaceChildren();
  for (const display of availableDisplays) {
    const rows = [...commandWindows.querySelectorAll(".window-row")].filter(
      (row) => row.querySelector(".window-display").value === display.id
    );
    if (!rows.length) continue;
    const figure = document.createElement("figure");
    figure.style.setProperty("--screen-width", Math.min(245, 260 * display.width / display.height) + "px");
    const screen = document.createElement("div");
    screen.className = "preview-screen";
    screen.style.aspectRatio = display.width + " / " + display.height;
    const caption = document.createElement("figcaption");
    caption.textContent = display.name;
    for (const row of rows) {
      const area = document.createElement("span");
      area.className = "preview-area " + row.querySelector(".window-placement").value;
      const name = row.querySelector(".window-application").selectedOptions[0]?.textContent;
      area.textContent = row.querySelector(".window-application").value ? name : "À sélectionner";
      const other = screen.querySelector("." + row.querySelector(".window-placement").value);
      if (other) other.textContent += " ? " + area.textContent;
      else screen.append(area);
    }
    figure.append(screen, caption);
    preview.append(figure);
  }
}

function openCommandEditor(command, duplicate = false) {
  editingCommandId = duplicate ? null : command?.id ?? null;
  commandName.value = command ? command.name + (duplicate ? " (copie)" : "") : "";
  commandWindows.replaceChildren(...(command ? command.windows.map(createWindowRow) : [createWindowRow()]));
  document.getElementById("cancel-edit").hidden = !command;
  document.getElementById("save-command").textContent = editingCommandId ? "Enregistrer les modifications" : "Enregistrer la commande";
  editError.textContent = "";
  updateWindowRowButtons();
  if (command) {
    commandName.focus();
    loadDisplays();
  }
}

commandWindows.addEventListener("input", updateLayoutPreview);
commandWindows.addEventListener("change", updateLayoutPreview);
document.getElementById("cancel-edit").addEventListener("click", () => openCommandEditor());

async function renderCommands() {
  commands = await window.launchAI.getCommands();
  const list = document.getElementById("commands-list");
  list.replaceChildren();

  if (!commands.length) {
    const empty = document.createElement("p");
    empty.className = "message assistant";
    empty.textContent = "Aucune commande enregistrée. Crée-en une ci-dessus.";
    list.appendChild(empty);
    return;
  }

  commands.forEach((command) => {
    const card = document.createElement("article");
    card.className = "command-card";
    card.dataset.commandId = command.id;
    card.tabIndex = -1;
    const rows = command.windows.map((item) => {
      const placement = {
        left: "moitié gauche",
        right: "moitié droite",
        top: "moitié haute",
        bottom: "moitié basse",
        maximize: "plein écran"
      }[item.placement] || item.placement;
      return `<p>${escapeHtml(item.name || item.path)} · ${escapeHtml(item.displayName || "Écran principal")} · ${escapeHtml(placement)}</p>`;
    }).join("");
    card.innerHTML = `
      <div>
        <h3>${escapeHtml(command.name)}</h3>
        ${rows}
        <div class="command-status" aria-live="polite"></div>
      </div>
      <div class="command-actions">
        <button class="run-command">Lancer</button>
        <button class="edit-command">Modifier</button>
        <button class="copy-command">Dupliquer</button>
        <button class="retry-command" hidden>Relancer les ?checs</button>
        <button class="delete-command">Supprimer</button>
      </div>
    `;

    const run = card.querySelector(".run-command");
    const retry = card.querySelector(".retry-command");
    const status = card.querySelector(".command-status");
    let report = [];
    let failed = [];
    async function launch(indices) {
      run.disabled = retry.disabled = true;
      status.textContent = "Ouverture des fenêtres…";
      try {
        const results = await window.launchAI.runCommand({
          ...command,
          windows: indices.map((index) => command.windows[index])
        });
        results.forEach((result) => { report[indices[result.index]] = result; });
        failed = report.flatMap((result, index) => result.success ? [] : [index]);
        retry.hidden = !failed.length;
        status.replaceChildren(...report.map((result) => {
          const line = document.createElement("p");
          line.textContent = result.name + " · " + (result.success ? "fenêtre placée" :
            (result.started ? "application lancée, placement échoué — " : "Échec — ") + result.error);
          line.classList.toggle("form-error", !result.success);
          return line;
        }));
      } catch (error) {
        status.textContent = error.message;
      } finally {
        run.disabled = retry.disabled = false;
      }
    }
    run.addEventListener("click", () => launch(command.windows.map((_, index) => index)));
    retry.addEventListener("click", () => launch(failed));
    card.querySelector(".edit-command").addEventListener("click", () => openCommandEditor(command));
    card.querySelector(".copy-command").addEventListener("click", () => openCommandEditor(command, true));
    card.querySelector(".delete-command").addEventListener("click", async () => {
      commands = commands.filter((item) => item.id !== command.id);
      await window.launchAI.setCommands(commands);
      if (editingCommandId === command.id) openCommandEditor();
      renderCommands();
    });
    list.appendChild(card);
  });
}

document.getElementById("command-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = document.getElementById("command-name").value.trim();
  const windows = [...document.querySelectorAll(".window-row")].map((row) => {
    const selectedId = row.querySelector(".window-application").value;
    const application = availableApplications.find((item) => item.id === selectedId);
    const saved = row.savedWindow;
    const display = availableDisplays.find((item) => (
      item.id === row.querySelector(".window-display").value
    ));
    if ((!application && selectedId !== "saved") || !display) return null;
    const placement = row.querySelector(".window-placement").value;
    const customArgs = row.querySelector(".window-arguments").value.trim();
    if (selectedId === "saved") {
      return { ...saved, arguments: customArgs, displayId: display.id, displayName: display.name, placement };
    }
    return {
      name: application.name,
      applicationId: application.id,
      path: application.path,
      launchType: application.launchType || "",
      appId: application.appId || "",
      arguments: [
        application.arguments,
        customArgs
      ].filter(Boolean).join(" "),
      workingDirectory: application.workingDirectory,
      displayId: display.id,
      displayName: display.name,
      placement
    };
  });
  if (!name || windows.some((item) => !item)) {
    document.getElementById("applications-error").textContent = "Choisis une application, un écran et un placement pour chaque fenêtre.";
    return;
  }

  const edited = { id: editingCommandId || crypto.randomUUID(), name, windows };
  if (commands.some((item) => item.id !== edited.id && item.name.toLowerCase() === name.toLowerCase())) {
    editError.textContent = "Une commande porte déjà ce nom.";
    return;
  }
  const next = editingCommandId ? commands.map((item) => item.id === edited.id ? edited : item) : [...commands, edited];
  const button = document.getElementById("save-command");
  button.disabled = true;
  try {
    await window.launchAI.setCommands(next);
    openCommandEditor();
    await renderCommands();
  } catch (error) {
    editError.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

document.getElementById("command-windows").appendChild(createWindowRow());
updateWindowRowButtons();
loadApplications();
loadDisplays();
loadSettings();
renderProfiles();
renderCommands();
