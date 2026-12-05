const modes = {
  travail: {
    label: "Travail",
    instructions: "Sois direct et structuré. Pour les mails, fais ressortir les demandes, les échéances et la prochaine action si elles sont explicites. Distingue les faits des suggestions."
  },
  bureau: {
    label: "Bureau",
    instructions: "Adopte un ton détendu et simple. Privilégie quelques phrases courtes et utilise des listes seulement si elles facilitent la lecture."
  }
};

function isMode(value) {
  return typeof value === "string" && Object.hasOwn(modes, value);
}

function requestedMode(prompt) {
  if (/^(?:hey |ok )?venom debout(?: s il te plait)?$/.test(prompt)) return "travail";
  const command = prompt
    .replace(/^(?:ok|alors|allez) /, "")
    .replace(/^(?:(?:hey|salut|ok|dis) )?venom /, "")
    .replace(/^(?:(?:est ce que tu peux|peux tu|pourrais tu|tu peux|tu pourrais|stp|s il te plait) )/, "")
    .replace(/ (?:s il te plait|stp|merci|venom)$/, "");
  return /^(?:(?:(?:re)?passe[rsz]?|mets?|mettre|active[rsz]?|bascule[rsz]?|change[rsz]?)(?: (?:toi|nous|le mode|de mode))?(?: (?:en|le|au|sur le|vers le|pour le))? )?mode (?:de )?(travail|bureau)$/
    .exec(command)?.[1];
}

module.exports = { modes, isMode, requestedMode };
