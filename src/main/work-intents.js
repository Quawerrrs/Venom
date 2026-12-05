function planningEdit(text, now = new Date()) {
  const command = /^(?:venom[, ]+)?(ajoute|planifie|déplace|décale)\s+(.+?)\s+(aujourd['’]hui|demain|\d{4}-\d{2}-\d{2})(?:\s+à\s+(\d{1,2})(?:\s*[h:]\s*(\d{2})?)?)?[.!?]?$/i.exec(text.trim());
  if (!command) return null;
  const [, verb, label, day, hours, minutes] = command;
  const date = new Date(now);
  if (day.toLowerCase() === "demain") date.setDate(date.getDate() + 1);
  return {
    move: /^(déplace|décale)$/i.test(verb),
    label,
    date: /^\d/.test(day) ? day : [date.getFullYear(), date.getMonth() + 1, date.getDate()]
      .map((part) => String(part).padStart(2, "0")).join("-"),
    start: hours === undefined ? null : hours.padStart(2, "0") + ":" + (minutes || "00")
  };
}

function mediaIntent(prompt) {
  const text = prompt.replace(/^(?:venom )?(?:peux tu |tu peux |pourrais tu )?/, "").replace(/ (?:sur spotify|sur la musique)$/, "");
  if (/^(?:change (?:de musique|la musique|ma musique)|(?:passe (?:au |a la )?)?(?:morceau suivant|chanson suivante|suivante)|mets la suivante)$/.test(text)) return "next";
  if (/^(?:mets (?:en )?pause|pause|arrete (?:la|ma) musique)$/.test(text)) return "pause";
  if (/^(?:reprends|relance) (?:la|ma) musique$/.test(text)) return "play";
  if (/^(?:reviens au |passe au )?morceau precedent$/.test(text)) return "previous";
}

module.exports = { planningEdit, mediaIntent };
