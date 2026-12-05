const path = require("node:path");
const { parseGitHubRepository } = require("./github-project");

function validateMission(input) {
  function field(value, max) {
    if (typeof value !== "string" || value.trim().length > max) {
      throw new Error("Un champ de la fiche est invalide ou trop long.");
    }
    return value.trim();
  }

  const name = field(input?.name, 100);
  if (!name) throw new Error("Indique un nom de mission.");
  const folder = field(input.folder, 1024);
  if (folder && !path.isAbsolute(folder)) throw new Error("Indique le chemin complet du dossier du projet.");
  if (!Array.isArray(input.links) || input.links.length > 12) {
    throw new Error("Une mission peut contenir jusqu’à 12 liens.");
  }
  const links = input.links.map(({ label, url }) => {
    const value = field(url, 2048);
    let parsed;
    try {
      parsed = new URL(value);
    } catch {
      throw new Error("Chaque lien doit contenir une adresse web complète.");
    }
    if (!["https:", "http:"].includes(parsed.protocol)) {
      throw new Error("Utilise une adresse http ou https pour chaque lien.");
    }
    return { label: field(label, 100) || parsed.hostname, url: parsed.href };
  });
  const commandId = field(input.commandId, 120);
  const githubInput = field(input.githubUrl ?? "", 2048);
  const githubUrl = githubInput && parseGitHubRepository(githubInput)?.url;
  if (githubInput && !githubUrl) throw new Error("Indique l’adresse du dépôt, par exemple https://github.com/compte/projet.");
  if (!folder && !links.length && !commandId && !githubUrl) {
    throw new Error("Ajoute un dossier, un lien ou une commande à lancer.");
  }
  return { name, client: field(input.client, 100), folder, links, commandId, githubUrl, note: field(input.note ?? "", 5000) };
}

async function launchMission(mission, { commands, runWorkspace, openFolder, openUrl, signal }) {
  signal?.throwIfAborted();
  const results = [];
  if (mission.commandId) {
    const command = commands.find(({ id }) => id === mission.commandId);
    if (!command) {
      results.push({ name: "Commande Venom", success: false, error: "La commande associée a été supprimée." });
    } else {
      try {
        results.push(...await runWorkspace(command.windows, signal));
      } catch (error) {
        results.push({ name: command.name, success: false, error: error.message });
      }
    }
  }

  if (mission.folder) {
    signal?.throwIfAborted();
    try {
      await openFolder(mission.folder);
      results.push({ name: "Dossier du projet", success: true });
    } catch (error) {
      results.push({ name: "Dossier du projet", success: false, error: error.message });
    }
  }
  const links = [...mission.links];
  if (mission.githubUrl && !links.some((item) => parseGitHubRepository(item.url)?.url.toLowerCase() === mission.githubUrl.toLowerCase())) {
    links.push({ label: "Dépôt GitHub", url: mission.githubUrl });
  }
  for (const link of links) {
    signal?.throwIfAborted();
    try {
      await openUrl(link.url);
      results.push({ name: link.label, success: true });
    } catch (error) {
      results.push({ name: link.label, success: false, error: error.message });
    }
  }
  signal?.throwIfAborted();
  return results;
}

module.exports = { validateMission, launchMission };
