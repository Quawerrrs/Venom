(() => {
  const dialog = document.getElementById("quick-search");
  const input = document.getElementById("quick-search-input");
  const list = document.getElementById("quick-search-results");
  const status = document.getElementById("quick-search-status");
  const api = window.launchAI;
  const day = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short" });
  const normalize = (value) => String(value || "").normalize("NFD").replace(/\p{M}/gu, "")
    .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

  const allPages = [...document.querySelectorAll(".nav-button[data-view]")].map((button) => ({
    title: button.title, workOnly: button.hasAttribute("data-work-only"),
    kind: "Écran", open: () => { button.click(); button.focus(); }
  }));
  let items = [];
  let matches = [];
  let selected = -1;
  let loadId = 0;
  let loading = false;
  let errors = false;

  function openItemEvent(type, detail) {
    document.dispatchEvent(new CustomEvent(type, { detail }));
  }

  function setSelected(index) {
    selected = index;
    [...list.children].forEach((item, position) => {
      item.setAttribute("aria-selected", String(position === index));
    });
    const active = list.children[index];
    if (active) {
      input.setAttribute("aria-activedescendant", active.id);
      active.scrollIntoView({ block: "nearest" });
    } else {
      input.removeAttribute("aria-activedescendant");
    }
  }

  function choose(index) {
    const item = matches[index];
    if (!item) return;
    dialog.close();
    item.open();
  }

  function render() {
    const query = normalize(input.value);
    const words = query.split(" ").filter(Boolean);
    const personal = document.documentElement.dataset.workspace === "bureau";
    const pages = allPages.filter((page) => !personal || !page.workOnly);
    matches = query ? [...pages, ...(personal ? [] : items)].map((item) => {
      const title = normalize(item.title);
      const text = normalize([item.title, item.subtitle, item.kind, item.keywords].join(" "));
      const rank = words.every((word) => text.includes(word))
        ? (title === query ? 3 : title.startsWith(query) ? 2 : title.includes(query) ? 1 : 0)
        : -1;
      return { item, rank };
    }).filter(({ rank }) => rank >= 0).sort((a, b) => b.rank - a.rank)
      .slice(0, 12).map(({ item }) => item)
      : pages;
    list.replaceChildren(...matches.map((item, index) => {
      const row = document.createElement("button");
      row.type = "button";
      row.id = "quick-search-result-" + index;
      row.tabIndex = -1;
      row.className = "quick-search-result";
      row.setAttribute("role", "option");
      const text = document.createElement("span");
      text.textContent = item.title;
      if (item.subtitle) {
        const small = document.createElement("small");
        small.textContent = item.subtitle;
        text.append(small);
      }
      const kind = document.createElement("span");
      kind.className = "quick-search-kind";
      kind.textContent = item.kind;
      row.append(text, kind);
      row.addEventListener("pointermove", () => { if (index !== selected) setSelected(index); });
      row.addEventListener("click", () => choose(index));
      return row;
    }));
    status.textContent = loading ? "Chargement des données locales…"
      : errors ? "Certaines données locales sont indisponibles."
      : matches.length ? "" : "Aucun résultat.";
    setSelected(matches.length ? 0 : -1);
  }

  async function openSearch() {
    if (dialog.open) { input.focus(); return; }
    const currentLoad = ++loadId;
    input.value = "";
    items = [];
    loading = true;
    errors = false;
    dialog.showModal();
    input.focus();
    render();

    if (document.documentElement.dataset.workspace === "bureau") {
      loading = false;
      render();
      return;
    }
    const results = await Promise.allSettled([api.getMissions(), api.getPlanning(), api.getCommands()]);
    if (currentLoad !== loadId || !dialog.open) return;
    const [missions, planning, commands] = results.map((result) => result.status === "fulfilled" ? result.value : []);
    const missionNames = new Map(missions.map(({ id, name }) => [id, name]));
    items = [
      ...missions.map((item) => ({
        title: item.name, subtitle: item.client, kind: "Mission", keywords: item.note,
        open: () => openItemEvent("venom:open-mission", item.id)
      })),
      ...planning.map((item) => ({
        title: item.title,
        subtitle: [day.format(new Date(item.date + "T12:00:00")), item.start, missionNames.get(item.missionId)].filter(Boolean).join(" · "),
        kind: "Créneau", keywords: item.details + " " + item.date,
        open: () => openItemEvent("venom:open-planning-entry", item.id)
      })),
      ...commands.map((item) => ({
        title: item.name, kind: "Commande",
        open: () => openItemEvent("venom:open-command", item.id)
      }))
    ];
    errors = results.some((result) => result.status === "rejected");
    loading = false;
    render();
  }

  document.getElementById("open-quick-search").addEventListener("click", openSearch);
  document.getElementById("close-quick-search").addEventListener("click", () => dialog.close());
  input.addEventListener("input", render);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      choose(selected);
    } else if (matches.length && ["ArrowUp", "ArrowDown"].includes(event.key)) {
      event.preventDefault();
      setSelected((selected + (event.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length);
    }
  });
  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "k") {
      event.preventDefault();
      openSearch();
    }
  });
})();
