/**
 * Orthographe : lire un message écrit vite, avec des fautes, comme une personne le lirait.
 *
 * Demande du 2026-12-23 : « fais que tamilya reconnais tout les faute dorthogrphe puiss ecomprendre
 * tout les faute de frappe et ecrituremal ecris ». Avant, seule une centaine de mots du site
 * (emploi, météo…) étaient corrigés, à une lettre près. Ici, avec un vrai dictionnaire (~336 000
 * formes, conjugaisons comprises : paquet an-array-of-french-words), on corrige :
 * - les fautes de frappe : lettre oubliée, en trop, changée, deux lettres échangées (« empoli ») ;
 * - les fautes « à l'oreille » : « fote » = faute, « ortografe » = orthographe, « kel » = quel ;
 * - l'apostrophe oubliée : « dorthographe » = d'orthographe, « lameliore » = l'améliore ;
 * - les mots collés : « ecrituremal » = écriture mal ;
 * - l'espace mal placée : « puiss ecomprendre » = puisse comprendre, « tou tles » = tout les.
 *
 * Le texte corrigé sert aux détecteurs du site et à une note pour le modèle : le modèle reçoit
 * toujours le message d'origine. Les noms propres (majuscule en cours de phrase), les sigles,
 * les liens, les nombres et les lieux de Mayotte ne sont jamais touchés. Un message qui n'a pas
 * l'air d'être en français (shimaoré, anglais) n'est pas corrigé.
 */
import FRENCH_WORDS from "an-array-of-french-words";
import { COMMUNE_CENTERS } from "@/lib/geo/communes";
import { VILLAGES } from "@/lib/geo/villages";

/** Minuscules, sans accents (« École » = « ecole »), œ en oe, apostrophe droite. */
export const fold = (text: string) =>
  /^[a-z']*$/.test(text)
    ? text
    : text.toLowerCase().replace(/œ/g, "oe").replace(/æ/g, "ae").normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/[’`]/g, "'");

/**
 * Mots très courants : en cas d'hésitation entre deux corrections, ce sont eux qui gagnent
 * (« fote » → « faute », pas « vote »). Écrits sans accents.
 */
const COMMON = new Set(
  (
    "le la les un une des de du au aux et ou mais donc car ni que qui quoi quel quelle quels quelles dont ou " +
    "je tu il elle on nous vous ils elles me te se moi toi lui leur eux mon ma mes ton ta tes son sa ses notre votre nos vos " +
    "ce cet cette ces cela ca ceci celui celle ceux tout tous toute toutes rien personne chaque autre autres meme memes " +
    "pas plus moins tres trop peu beaucoup bien mal mieux assez aussi encore deja toujours jamais souvent parfois vite " +
    "ici la ou quand comment pourquoi combien oui non si alors apres avant pendant depuis maintenant aujourd'hui demain hier " +
    "dans sur sous avec sans pour par chez entre vers contre comme selon " +
    "etre suis es est sommes etes sont etais etait ete sera serait soit " +
    "avoir ai as a avons avez ont avais avait eu aura aurait " +
    "faire fais fait faisons faites font fera ferait faut falloir " +
    "aller vais vas va allons allez vont irai ira " +
    "pouvoir peux peut pouvons pouvez peuvent pourrais pourrait puisse puissent " +
    "vouloir veux veut voulons voulez veulent voudrais voudrait " +
    "savoir sais sait savons savez savent saurais " +
    "dire dis dit disons dites disent devoir dois doit devons devez doivent " +
    "venir viens vient venons venez viennent prendre prends prend prenons prenez prennent " +
    "mettre mets met voir vois voit voyons voyez vu croire crois croit " +
    "comprendre comprends comprend compris apprendre apprends appris reconnaitre reconnais reconnait reconnu " +
    "ecrire ecris ecrit ecrite ecriture lire lis lit lu parler parle parles parlent " +
    "chercher cherche trouver trouve aider aide donner donne demander demande envoyer envoie " +
    "travailler travaille travail emploi boulot manger mange acheter achete payer paye commander commande " +
    "aimer aime penser pense passer passe rester reste attendre attends merci bonjour bonsoir salut " +
    "faute fautes frappe orthographe mot mots phrase lettre message texte page photo fichier " +
    "temps jour jours nuit matin soir semaine mois an ans annee heure heures minute fois " +
    "chose choses gens homme femme enfant enfants ami amie famille maison ecole travail argent prix " +
    "bon bonne bons grand grande petit petite nouveau nouvelle vieux beau belle vrai vraie facile difficile " +
    "premier premiere dernier derniere seul seule possible important besoin envie " +
    "actuellement vraiment seulement simplement rapidement exactement " +
    "mien mienne tien sien comme cv curriculum offre stage permis barge meteo cyclone eau " +
    "francais francaise mayotte shimaore mahorais"
  ).split(" "),
);

/** Mots du site et de l'île, connus même s'ils ne sont pas au dictionnaire. */
const BRANDS =
  "tamilya btm jeje mayotte maore mahorais mahoraise mahoraises shimaore kibushi whatsapp facebook instagram tiktok snapchat google youtube gmail " +
  "smae cssm edm cv ok mdr lol ptdr wesh inshallah hamdoullah salam bwana mama baba koko foundi";

let lexicon: Map<string, string> | null = null;

/** Mot plié → forme écrite du dictionnaire (« ecriture » → « écriture »). Construit au premier message. */
function words(): Map<string, string> {
  if (lexicon) return lexicon;
  const map = new Map<string, string>();
  for (const word of FRENCH_WORDS as string[]) {
    const key = fold(word);
    // Forme sans accent déjà vue (« a ») : elle reste ; sinon la première forme accentuée.
    if (!map.has(key) || key === word) map.set(key, word);
  }
  for (const word of BRANDS.split(" ")) if (!map.has(word)) map.set(word, word);
  for (const word of COMMON) if (!map.has(word)) map.set(word, word);
  for (const name of [...Object.keys(COMMUNE_CENTERS), ...VILLAGES.map((village) => village.name)]) {
    for (const part of fold(name).split(/[\s\-()]+/)) {
      if (part.length < 2) continue;
      if (!map.has(part)) map.set(part, part);
      const bare = part.replace(/'/g, "");
      if (!map.has(bare)) map.set(bare, bare);
    }
  }
  lexicon = map;
  return map;
}

const ELISION = /^(jusqu|lorsqu|puisqu|qu|[ldjmtsnc])'(.+)$/;

/** Le mot (plié) est-il connu ? « j'ai », « l'école » : la partie après l'apostrophe. */
function known(key: string): boolean {
  const map = words();
  if (map.has(key)) return true;
  const elided = ELISION.exec(key);
  return Boolean(elided && map.has(elided[2]));
}

/** Petits mots qui peuvent sortir d'un mot collé (« ecrituremal », « jesuis ») ; les autres morceaux ont 3 lettres ou plus. */
const SHORT = new Set("de le la un en et je tu il on me te se ne ce sa ma ta au du ou ai as es va vu si ni nu sa".split(" "));

const LETTERS = "abcdefghijklmnopqrstuvwxyz";

/** Écritures qui se prononcent pareil : une seule substitution, n'importe où dans le mot. */
const SOUNDS: [string, string][] = [
  ["f", "ph"], ["k", "qu"], ["k", "c"], ["c", "qu"], ["k", "ch"],
  ["o", "au"], ["o", "eau"], ["au", "eau"],
  ["an", "en"], ["am", "em"], ["an", "am"], ["en", "em"], ["on", "om"], ["in", "im"],
  ["in", "ain"], ["in", "ein"], ["ain", "ein"], ["un", "in"],
  ["e", "ai"], ["e", "ei"], ["ai", "ei"],
  ["s", "ss"], ["s", "c"], ["ss", "c"], ["s", "z"], ["s", "x"], ["s", "sc"],
  ["g", "j"], ["g", "gu"], ["j", "ge"],
  ["i", "y"], ["y", "ill"], ["ie", "ille"], ["oi", "oa"], ["oi", "oua"], ["oi", "wa"],
  ["u", "ou"], ["sion", "tion"], ["cion", "tion"], ["t", "th"], ["r", "rh"], ["p", "ph"], ["e", "eu"], ["eu", "oeu"],
];
/** Fins de mot qui se prononcent pareil (« ecri » = écrit, « parlé » = parler, « comprand » = comprend). */
const ENDINGS: [string, string][] = [
  ["", "s"], ["", "t"], ["", "d"], ["", "x"], ["", "e"], ["", "es"], ["", "ent"], ["", "h"], ["", "p"],
  ["e", "er"], ["e", "ez"], ["e", "et"], ["e", "ai"], ["e", "ais"], ["e", "ait"], ["e", "aient"],
  ["er", "ez"], ["er", "ais"], ["er", "ait"], ["ais", "ait"], ["ant", "ent"], ["and", "end"], ["an", "ant"], ["an", "ent"],
];

/** Toutes les écritures voisines du mot, avec ce qu'elles coûtent (0,5 pour un même son, 1 pour une faute de frappe). */
function neighbours(word: string, withTypos: boolean): Map<string, number> {
  const found = new Map<string, number>();
  const add = (candidate: string, cost: number) => {
    if (candidate && candidate !== word && (found.get(candidate) ?? Infinity) > cost) found.set(candidate, cost);
  };
  for (const [a, b] of SOUNDS) {
    for (const [from, to] of [[a, b], [b, a]]) {
      for (let at = word.indexOf(from); at >= 0; at = word.indexOf(from, at + 1)) add(word.slice(0, at) + to + word.slice(at + from.length), 0.5);
    }
  }
  for (const [a, b] of ENDINGS) {
    if (word.endsWith(a)) add(word.slice(0, word.length - a.length) + b, 0.5);
    if (b && word.endsWith(b)) add(word.slice(0, word.length - b.length) + a, 0.5);
  }
  for (let at = 0; at < word.length; at++) {
    const letter = word[at];
    // Lettre doublée ou dédoublée (« apeler », « appeller »), h oublié ou en trop (« ortografe », « hécrire »).
    if (!"aeiouy".includes(letter)) add(word.slice(0, at + 1) + letter + word.slice(at + 1), 0.5);
    if (word[at + 1] === letter) add(word.slice(0, at) + word.slice(at + 1), 0.5);
    if (letter === "h") add(word.slice(0, at) + word.slice(at + 1), 0.5);
    if ("tcpr".includes(letter)) add(word.slice(0, at + 1) + "h" + word.slice(at + 1), 0.5);
  }
  add(`h${word}`, 0.5);
  if (!withTypos) return found;
  // Fautes de frappe. Le début du mot est rarement faux : une faute sur la première lettre coûte un peu plus.
  for (let at = 0; at <= word.length; at++) {
    const extra = at === 0 ? 0.3 : 0;
    if (at < word.length) add(word.slice(0, at) + word.slice(at + 1), 1 + extra);
    if (at < word.length - 1) add(word.slice(0, at) + word[at + 1] + word[at] + word.slice(at + 2), 0.9 + extra);
    for (const letter of LETTERS) {
      if (at < word.length) add(word.slice(0, at) + letter + word.slice(at + 1), 1 + extra);
      add(word.slice(0, at) + letter + word.slice(at), 1 + extra);
    }
  }
  return found;
}

/** Écart accepté selon la longueur du mot : peu sur un mot court, où tout ressemble à tout. */
const maxCost = (length: number) => (length <= 3 ? 0.5 : length <= 7 ? 1 : length <= 9 ? 1.5 : 2);

/** Mots déjà cherchés (les mêmes fautes reviennent d'un message à l'autre). */
const memo = new Map<string, [string, number] | null>();

/**
 * Le mot du dictionnaire que voulait écrire la personne, avec ce qu'il coûte, ou null. Entre deux
 * mots aussi proches, le plus courant gagne ; s'ils sont aussi rares l'un que l'autre, on ne devine pas.
 */
function closestWithCost(word: string): [string, number] | null {
  if (word.length < 3) return null;
  const cached = memo.get(word);
  if (cached !== undefined) return cached;
  const map = words();
  const limit = maxCost(word.length);
  const costs = new Map<string, number>();
  const consider = (candidate: string, cost: number) => {
    if (cost <= limit && candidate.length >= 2 && map.has(candidate) && (costs.get(candidate) ?? Infinity) > cost) costs.set(candidate, cost);
  };
  const first = neighbours(word, word.length >= 4);
  for (const [candidate, cost] of first) consider(candidate, cost);
  // Deux écarts (« ortografe » : t→th et f→ph ; « entreprsies ») : seulement sans trouvaille à un écart.
  // Au second écart : mêmes sons, lettre oubliée ou lettres échangées ; tout essayer prenait une seconde.
  if (costs.size === 0 && word.length >= 5) {
    for (const [step, cost] of first) {
      if (cost + 0.5 > limit) continue;
      for (const [candidate, more] of neighbours(step, false)) consider(candidate, cost + more);
      if (word.length < 7 || cost + 0.9 > limit) continue;
      for (let at = 0; at < step.length; at++) {
        consider(step.slice(0, at) + step.slice(at + 1), cost + 1);
        if (at < step.length - 1) consider(step.slice(0, at) + step[at + 1] + step[at] + step.slice(at + 2), cost + 0.9);
      }
    }
  }
  let result: [string, number] | null = null;
  if (costs.size > 0) {
    const ranked = [...costs].sort(
      ([a, ca], [b, cb]) => ca - cb || Number(COMMON.has(b)) - Number(COMMON.has(a)) || Math.abs(a.length - word.length) - Math.abs(b.length - word.length),
    );
    const [top, topCost] = ranked[0];
    const rival = ranked[1];
    const unsure = rival && rival[1] === topCost && !COMMON.has(top) && Math.abs(rival[0].length - word.length) === Math.abs(top.length - word.length);
    result = unsure ? null : [top, topCost];
  }
  if (memo.size > 5000) memo.clear();
  memo.set(word, result);
  return result;
}

const closest = (word: string) => closestWithCost(word)?.[0] ?? null;

/** « ecrituremal » → « ecriture mal » : deux mots connus collés, chacun d'au moins 3 lettres (ou un petit mot courant). */
function unglue(word: string): string | null {
  if (word.length < 5) return null;
  const map = words();
  let best: [string, string] | null = null;
  for (let at = 2; at <= word.length - 2; at++) {
    const left = word.slice(0, at);
    const right = word.slice(at);
    // Morceau rare et court (« ion », « ut ») : pas assez sûr pour couper le mot.
    const fits = (part: string) => map.has(part) && (part.length >= 4 || SHORT.has(part) || COMMON.has(part));
    if (!fits(left) || !fits(right)) continue;
    if (!best || Math.min(left.length, right.length) > Math.min(best[0].length, best[1].length)) best = [left, right];
  }
  return best ? `${best[0]} ${best[1]}` : null;
}

/** « dorthogrphe » → « d'orthographe » : apostrophe oubliée devant un mot qui commence par une voyelle ou un h. */
function restoreApostrophe(word: string, maxFix: number): string | null {
  const match = /^(jusqu|lorsqu|puisqu|qu|[ldjmtsnc])([aeiouyh].+)$/.exec(word);
  if (!match) return null;
  const [, prefix, rest] = match;
  if (words().has(rest)) return `${prefix}'${rest}`;
  if (maxFix <= 0 || rest.length < 4) return null;
  const fixed = closestWithCost(rest);
  return fixed && fixed[1] <= maxFix ? `${prefix}'${fixed[0]}` : null;
}

/** Correction d'un mot inconnu, dans l'ordre du plus sûr au moins sûr ; null si rien de convaincant. */
function fixWord(key: string): string | null {
  // « mecri » : m'écris (même son) plutôt que « me cri » (deux mots collés) ;
  // « motivasion » : motivation (même son) plutôt que « motivas ion ».
  const near = closestWithCost(key);
  if (near && near[1] <= 0.5) return restoreApostrophe(key, 0.5) ?? near[0];
  return restoreApostrophe(key, 0.5) ?? unglue(key) ?? restoreApostrophe(key, 1) ?? near?.[0] ?? restoreApostrophe(key, 2);
}

/** Forme à écrire : celle du dictionnaire (avec ses accents), en gardant la majuscule de la personne. */
function display(fixed: string, original: string): string {
  const map = words();
  const written = fixed
    .split(" ")
    .map((part) => {
      const elided = ELISION.exec(part);
      return elided ? `${elided[1]}'${map.get(elided[2]) ?? elided[2]}` : (map.get(part) ?? part);
    })
    .join(" ");
  return /^\p{Lu}/u.test(original) ? written[0].toUpperCase() + written.slice(1) : written;
}

type Part = { text: string; word: boolean; frozen: boolean; key: string };

const PARTS = /([\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*)|([^\p{L}\p{N}]+)/gu;
/** Morceau à ne jamais corriger : lien, adresse mail, chiffres, nom de fichier. */
const UNTOUCHABLE = /@|:\/\/|www\.|\.(?:com|fr|org|net|io|re|yt|pdf|docx?|png|jpe?g)\b|\d/i;

function split(message: string): Part[] {
  const parts: Part[] = [];
  for (const chunk of message.split(/(\s+)/)) {
    if (!chunk) continue;
    const untouchable = UNTOUCHABLE.test(chunk);
    for (const match of chunk.matchAll(PARTS)) {
      const text = match[0];
      parts.push({ text, word: Boolean(match[1]), frozen: untouchable, key: fold(text) });
    }
  }
  // Nom propre (majuscule en cours de phrase) ou sigle (« SMAE ») : jamais corrigé.
  let sentenceStart = true;
  for (const part of parts) {
    if (!part.word) {
      if (/[.!?…\n]/.test(part.text)) sentenceStart = true;
      continue;
    }
    if ((!sentenceStart && /^\p{Lu}/u.test(part.text)) || (part.text.length >= 2 && part.text === part.text.toUpperCase())) part.frozen = true;
    sentenceStart = false;
  }
  return parts;
}

/**
 * Message relu : les mots mal écrits remplacés par ce que la personne voulait écrire.
 * `changes` : combien d'endroits ont été corrigés (0 : rien à corriger, ou message pas en français).
 */
export function correctSpelling(message: string): { text: string; changes: number } {
  const parts = split(message);
  const open = parts.filter((part) => part.word && !part.frozen);
  if (open.length === 0) return { text: message, changes: 0 };
  // Pas du français (shimaoré, anglais) : on ne « corrige » pas une autre langue.
  const knownCount = open.filter((part) => known(part.key)).length;
  if (open.length >= 3 && knownCount / open.length < 0.5) return { text: message, changes: 0 };

  let changes = 0;
  // 1. Espace mal placée entre deux mots (« puiss ecomprendre », « tou tles », « comp rendre »).
  for (let i = 0; i + 2 < parts.length; i++) {
    const a = parts[i];
    const gap = parts[i + 1];
    const b = parts[i + 2];
    if (!a.word || !b.word || a.frozen || b.frozen || gap.word || !/^ +$/.test(gap.text)) continue;
    if (known(a.key) && known(b.key)) continue;
    // Un des deux est juste et l'autre se corrige seul (« ta reponce » = ta réponse, pas « tare ponce ») : on ne déplace rien.
    const alone = known(a.key) ? b.key : known(b.key) ? a.key : "";
    if (alone && (closestWithCost(alone)?.[1] ?? Infinity) <= 1) continue;
    const map = words();
    const options: [string, string][] = [];
    for (let k = 1; k <= 2; k++) {
      if (b.key.length > k) options.push([a.key + b.key.slice(0, k), b.key.slice(k)]);
      if (a.key.length > k) options.push([a.key.slice(0, -k), a.key.slice(-k) + b.key]);
    }
    const merged = a.key + b.key;
    if (merged.length >= 4 && map.has(merged)) {
      a.text = display(merged, a.text);
      a.key = merged;
      gap.text = "";
      b.text = "";
      b.key = "";
      b.word = false;
      changes += 1;
      continue;
    }
    const shift = options.find(([left, right]) => left.length >= 2 && right.length >= 2 && known(left) && known(right));
    if (!shift) continue;
    a.text = display(shift[0], a.text);
    b.text = display(shift[1], b.text);
    a.key = shift[0];
    b.key = shift[1];
    a.frozen = b.frozen = true;
    changes += 1;
  }
  // 2. Chaque mot inconnu : apostrophe oubliée, mots collés, faute de frappe ou d'oreille.
  for (const part of parts) {
    if (!part.word || part.frozen || known(part.key)) continue;
    const fixed = fixWord(part.key);
    if (!fixed) continue;
    part.text = display(fixed, part.text);
    changes += 1;
  }
  return changes ? { text: parts.map((part) => part.text).join(""), changes } : { text: message, changes: 0 };
}
