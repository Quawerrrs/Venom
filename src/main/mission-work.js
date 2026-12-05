const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { stat } = require("node:fs/promises");
const git = promisify(execFile);

async function localGitSummary(folder) {
  if (!folder) return { error: "Ajoute le dossier local du dépôt dans la fiche." };

  async function read(args) {
    const { stdout } = await git("git", [
      "--no-optional-locks", "-c", "core.fsmonitor=false", ...args
    ], {
      cwd: folder, windowsHide: true, timeout: 5000, maxBuffer: 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }
    });
    return stdout;
  }

  try {
    if (!(await stat(folder)).isDirectory()) return { error: "Le chemin de la mission ne désigne plus un dossier." };
    if ((await read(["rev-parse", "--is-inside-work-tree"])).trim() !== "true") {
      return { error: "Ce dossier n’est pas un dépôt de travail Git." };
    }
    const [branch, status, history] = await Promise.all([
      read(["rev-parse", "--abbrev-ref", "HEAD"]).catch(() => read(["symbolic-ref", "--short", "HEAD"])),
      read(["status", "--porcelain=v1", "-z", "--untracked-files=normal"]),
      read(["log", "-12", "--format=%h%x00%s%x00%cI"]).catch(() => "")
    ]);
    const paths = status.split("\0");
    const files = [];
    for (let index = 0; index < paths.length; index++) {
      const row = paths[index];
      if (!row) continue;
      const code = row.slice(0, 2).trim();
      files.push({ code, path: row.slice(3) });
      if (/[RC]/.test(code)) index++;
    }
    return {
      branch: branch.trim() === "HEAD" ? "HEAD détachée" : branch.trim(),
      files: files.slice(0, 20),
      changedCount: files.length,
      commits: history.trim().split("\n").filter(Boolean).map((line) => {
        const [sha, title, date] = line.split("\0");
        return { sha, title, date };
      })
    };
  } catch (error) {
    if (error.code === "ENOENT") {
      if (!(await stat(folder).catch(() => null))) return { error: "Le dossier du projet est introuvable." };
      return { error: "Git est introuvable sur ce PC." };
    }
    return { error: "Git n’a pas pu lire ce dossier. Vérifie que le chemin pointe vers le dépôt de la mission." };
  }
}

function weekStart(now) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (start.getDay() + 6) % 7);
  return start.getTime();
}

function missionTime(state, id, now = Date.now()) {
  const start = weekStart(now);
  const completed = state.sessions.filter((session) => session.missionId === id)
    .reduce((sum, session) => sum + Math.max(0, Math.min(session.end, now) - Math.max(start, session.start)), 0);
  const active = state.active?.missionId === id ? state.active : null;
  return { completed, startedAt: active?.start ?? null, weekStart: start };
}

function toggleMissionTimer(state, id, now = Date.now()) {
  const { active, sessions } = state;
  const next = [...sessions];
  if (active && now > active.start) next.push({ ...active, end: now });
  return { active: active?.missionId === id ? null : { missionId: id, start: now }, sessions: next };
}

function draftMissionUpdate(mission, local, next, now = Date.now()) {
  const since = new Date(now);
  since.setDate(since.getDate() - 7);
  const recent = (local.commits || []).filter(({ date }) => Number(new Date(date)) >= since.valueOf());
  const lines = [
    `Bonjour,\n\nVoici mon point d’avancement sur ${mission.name}.\n`,
    "Modifications récentes à vérifier avant envoi",
    ...(recent.length ? recent.map(({ title }) => "- " + title) : [local.error ? "- À compléter." : "- Aucun commit récent relevé."]),
    "\nPoints à clarifier ou blocages",
    mission.note ? "- À relire avant envoi : " + mission.note.replace(/\s+/g, " ").slice(0, 350) : "- À compléter.",
    "\nProchaine étape",
    next ? "- " + next.title : "- À compléter."
  ];
  return lines.join("\n");
}

module.exports = { localGitSummary, missionTime, toggleMissionTimer, draftMissionUpdate };
