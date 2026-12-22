/**
 * Rythme de l'écriture du CV sur la feuille (useCvReveal), lu dans le CV lui-même.
 *
 * Demande du 2026-12-23 : l'animation était prévisible (vitesse constante, aucune pause). Ici,
 * chaque caractère a son poids selon ce qu'il est et où il est : les petits mots partent d'un
 * trait, les longs mots se tapent plus lentement, on souffle après une virgule ou un point, et
 * Tamilya s'arrête pour réfléchir à certains endroits (nouvelle rubrique, date, long mot,
 * nouvelle expérience). Ces endroits sont tirés d'après le texte qui les entoure : deux CV
 * différents ne s'écrivent jamais pareil, et le même CV, revu, s'écrit de la même façon.
 */

/** Nombre entre 0 et 1 tiré du texte autour de la position : même texte, même tirage. */
export function noise(text: string, at: number, salt = 0): number {
  let h = (2166136261 ^ salt ^ (at * 16777619)) >>> 0;
  for (let i = Math.max(0, at - 24); i <= at && i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

const LETTER = /[\p{L}\p{N}'’-]/u;

/** Début de ligne qui sert de format et ne se voit pas sur la feuille (« design: », « ## », « - »). */
const MARKUP_LINE = /^(?:design|titre|accroche|infos|modele|style)\s*:\s*|^#{1,3}\s*|^\s*-\s*/i;

/** Le mot qui contient la position (vide sur un espace ou une ponctuation), et où il commence. */
function wordAt(text: string, at: number): { start: number; word: string } {
  if (!LETTER.test(text[at] ?? "")) return { start: at, word: "" };
  let start = at;
  while (start > 0 && LETTER.test(text[start - 1])) start--;
  let end = at;
  while (end < text.length && LETTER.test(text[end])) end++;
  return { start, word: text.slice(start, end) };
}

export type Beat = {
  /** Poids du caractère (1 : une lettre ordinaire). */
  weight: number;
  /** Temps de réflexion avant de l'écrire, en ms (0 le plus souvent). */
  pause: number;
};

/** Ce que coûte le caractère `at` : son poids, et une pause de réflexion avant lui s'il y a lieu. */
export function beat(text: string, at: number): Beat {
  const char = text[at] ?? "";
  // CV copié d'un modèle (bloc cv-html) : balises et style ne se voient pas, ils passent presque d'un coup.
  if (text.lastIndexOf("<style", at) > text.lastIndexOf("</style", at)) return { weight: 0.02, pause: 0 };
  if (char === "<" || char === ">" || text.lastIndexOf("<", at) > text.lastIndexOf(">", at - 1)) return { weight: 0.05, pause: 0 };
  const lineStart = text.lastIndexOf("\n", at - 1) + 1;
  const line = text.slice(lineStart, text.indexOf("\n", lineStart) < 0 ? undefined : text.indexOf("\n", lineStart));
  const lead = MARKUP_LINE.exec(line)?.[0].length ?? 0;
  // Ligne du design : invisible, écrite d'un coup.
  if (/^design\s*:/i.test(line)) return { weight: 0.02, pause: 0 };
  // Signes du format (« ## », « - », « titre: », « | ») : ils ne s'affichent pas, presque gratuits.
  if (at < lineStart + lead || char === "|") return { weight: 0.1, pause: 0 };

  let weight = 1;
  let pause = 0;
  const previous = text[at - 1] ?? "";
  const { start, word } = wordAt(text, at);
  if (word) {
    // Chaque mot a son allure (tirée d'après lui et sa place) : 0,55 à 1,6.
    const tempo = 0.55 + noise(text, start + word.length, 1) * 1.05;
    const size = word.length <= 3 ? 0.55 : word.length >= 9 ? 1.3 : 1;
    weight = tempo * size;
    if (at === start) {
      const roll = noise(text, start + word.length, 2);
      const line0 = at === lineStart + lead;
      // Endroits où l'on réfléchit : nouvelle rubrique, nouvelle expérience, date, long mot.
      if (line0 && /^#{1,3}/.test(line) && roll < 0.65) pause = 450 + roll * 1100;
      else if (line0 && /^-/.test(line) && roll < 0.3) pause = 300 + roll * 1200;
      else if (/^\d/.test(word) && roll < 0.4) pause = 250 + roll * 1100;
      else if (word.length >= 9 && roll < 0.2) pause = 250 + roll * 2000;
      else if (roll > 0.985) pause = 300 + (roll - 0.985) * 40000;
    }
  } else if (char === " ") {
    weight = 1.2;
  } else if (char === "\n") {
    weight = 4;
  }
  // On souffle après une ponctuation.
  if (previous === ",") weight += 2.5;
  else if (previous === "." || previous === ":" || previous === ";") weight += 5;
  return { weight, pause: Math.round(pause) };
}
