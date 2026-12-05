const units = ["zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf",
  "dix", "onze", "douze", "treize", "quatorze", "quinze", "seize"];
const tens = ["", "dix", "vingt", "trente", "quarante", "cinquante", "soixante"];

function spokenNumber(number, beforeMille = false) {
  if (number < 17) return units[number];
  if (number < 20) return "dix-" + units[number - 10];
  if (number < 80) {
    const base = Math.min(6, Math.floor(number / 10));
    const rest = number - base * 10;
    return tens[base] + (rest === 0 ? "" : rest === 1 || rest === 11
      ? " et " + spokenNumber(rest) : "-" + spokenNumber(rest));
  }
  if (number < 100) {
    return number === 80 ? (beforeMille ? "quatre-vingt" : "quatre-vingts")
      : "quatre-vingt-" + spokenNumber(number - 80);
  }
  if (number < 1000) {
    const hundreds = Math.floor(number / 100);
    const rest = number % 100;
    const prefix = hundreds === 1 ? "cent" : units[hundreds] + " cent";
    return rest ? prefix + " " + spokenNumber(rest, beforeMille)
      : prefix + (hundreds > 1 && !beforeMille ? "s" : "");
  }
  const scale = number >= 1e9 ? 1e9 : number >= 1e6 ? 1e6 : 1000;
  const groups = Math.floor(number / scale);
  const rest = number % scale;
  const label = scale === 1000 ? "mille" : scale === 1e6 ? "million" : "milliard";
  const prefix = scale === 1000 && groups === 1 ? label
    : spokenNumber(groups, scale === 1000) + " " + label + (scale !== 1000 && groups > 1 ? "s" : "");
  return rest ? prefix + " " + spokenNumber(rest, beforeMille) : prefix;
}

module.exports = { spokenNumber };
