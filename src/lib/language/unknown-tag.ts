/**
 * Balises silencieuses que Tamilya met à la fin de sa réponse, retirées du flux
 * avant d'arriver chez l'utilisateur :
 * - « <<inconnu: mot1 | mot2>> » : mots shimaoré inconnus, vers la liste « À traduire » de /admin/lexique ;
 * - « <<manque: sujet | détail>> » : ce qu'elle n'a pas su faire, vers son carnet (awa_gaps) ;
 * - « <<regle: sujet>> » : son administrateur lui a dit qu'un manque est réglé.
 */
const TAGS = ["<<inconnu:", "<<manque:", "<<regle:", "<<réglé:"] as const;

export const MAX_REPORTED_WORDS = 5;
const MAX_WORD_CHARS = 60;
export const MAX_GAP_TOPIC_CHARS = 80;
const MAX_GAP_DETAIL_CHARS = 300;
const MAX_GAPS = 3;

export type ReportedGap = { topic: string; detail: string | null };
export type TagResult = { rest: string; words: string[]; gaps: ReportedGap[]; solved: string[] };

const clean = (w: string) => w.trim().replace(/^["«“']+|["»”']+$/g, "").trim();

/** Lit les balises retenues ; « after » est le texte qui n'est dans aucune balise. */
function parseTags(held: string): Omit<TagResult, "rest"> & { after: string } {
  const words: string[] = [];
  const gaps: ReportedGap[] = [];
  const solved: string[] = [];
  const re = /<<\s*(inconnu|manque|r[eé]gl[eé])\s*:([\s\S]*?)(?:>>|$)/gi;
  let lastEnd = 0;
  let after = "";
  for (let m = re.exec(held); m; m = re.exec(held)) {
    after += held.slice(lastEnd, m.index);
    lastEnd = m.index + m[0].length;
    if (m[0].length === 0) break;
    const kind = m[1].toLowerCase();
    const inside = m[2];
    if (kind === "inconnu") {
      words.push(...inside.split(/[|,;\n]/).map(clean).filter((w) => w && w.length <= MAX_WORD_CHARS));
    } else if (kind === "manque") {
      const [topic = "", ...detail] = inside.split("|");
      const t = clean(topic.replace(/\s+/g, " "));
      const d = clean(detail.join("|").replace(/\s+/g, " "));
      if (t.length >= 2 && t.length <= MAX_GAP_TOPIC_CHARS) gaps.push({ topic: t, detail: d ? d.slice(0, MAX_GAP_DETAIL_CHARS) : null });
    } else {
      solved.push(...inside.split(/[|\n]/).map(clean).filter((t) => t.length >= 2 && t.length <= MAX_GAP_TOPIC_CHARS));
    }
  }
  after += held.slice(lastEnd);
  const uniqueGaps = gaps.filter((g, i) => gaps.findIndex((o) => o.topic.toLowerCase() === g.topic.toLowerCase()) === i);
  return {
    after,
    words: [...new Set(words)].slice(0, MAX_REPORTED_WORDS),
    gaps: uniqueGaps.slice(0, MAX_GAPS),
    solved: [...new Set(solved)].slice(0, MAX_REPORTED_WORDS),
  };
}

/**
 * Filtre de flux : renvoie le texte affichable au fil des morceaux et retient
 * tout ce qui suit le début d'une balise. end() rend le reste à afficher
 * (une fausse alerte « < » est rendue telle quelle), les mots, les manques et les manques réglés.
 */
export function createUnknownTagFilter() {
  let held = "";
  let inTag = false;

  return {
    push(chunk: string): string {
      if (inTag) {
        held += chunk;
        return "";
      }
      held += chunk;
      let out = "";
      while (held) {
        const i = held.indexOf("<");
        if (i < 0) {
          out += held;
          held = "";
          break;
        }
        out += held.slice(0, i);
        held = held.slice(i);
        const lower = held.toLowerCase();
        if (TAGS.some((tag) => lower.startsWith(tag))) {
          inTag = true;
          break;
        }
        // Début possible de balise coupé entre deux morceaux : on attend la suite.
        if (TAGS.some((tag) => held.length < tag.length && tag.startsWith(lower))) break;
        out += held[0];
        held = held.slice(1);
      }
      return out;
    },

    end(): TagResult {
      if (!inTag) return { rest: held, words: [], gaps: [], solved: [] };
      const { after, words, gaps, solved } = parseTags(held);
      return { rest: after.trim() ? after : "", words, gaps, solved };
    },
  };
}

const normalize = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’']/g, "'")
    .replace(/[?!.,;:«»"“”()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Le message semble contenir du shimaoré : un mot déjà connu du dictionnaire,
 * ou la langue nommée. Déclenche la recherche des mots inconnus (un appel de
 * fond seulement dans ce cas, pour ménager les quotas des API gratuites).
 */
export function mayContainShimaore(userMessage: string, known: Iterable<string>): boolean {
  if (/shima|mahorais|maor[eé]/i.test(userMessage)) return true;
  const knownTokens = new Set([...known].flatMap((k) => normalize(k).split(" ")).filter((t) => t.length > 2));
  return normalize(userMessage)
    .split(" ")
    .some((token) => knownTokens.has(token));
}

/** Consigne de l'appel de fond qui relève le shimaoré d'un message. */
export const SHIMAORE_SPOTTING_PROMPT =
  "Tu repères le shimaoré (langue de Mayotte) dans un message qui peut mélanger français et shimaoré. Réponds uniquement par un tableau JSON des mots shimaoré, tels qu'ils sont écrits dans le message, un mot par élément. N'inclus aucun mot français, aucun prénom, aucune traduction. Réponds [] s'il n'y en a pas.";

/** Lit la réponse de l'appel de fond (tableau JSON de chaînes), en tolérant le texte autour. */
export function parseSpottedWords(output: string): string[] {
  const start = output.indexOf("[");
  const end = output.lastIndexOf("]");
  if (start < 0 || end <= start) return [];
  try {
    const parsed: unknown = JSON.parse(output.slice(start, end + 1));
    if (!Array.isArray(parsed)) return [];
    return [
      ...new Set(
        parsed.filter((w): w is string => typeof w === "string").map((w) => w.trim()).filter((w) => w && w.length <= MAX_WORD_CHARS),
      ),
    ].slice(0, MAX_REPORTED_WORDS * 2);
  } catch {
    return [];
  }
}

/**
 * Garde-fou : seuls les mots présents dans le message de l'utilisateur et
 * absents du dictionnaire sont gardés (le modèle peut se tromper ou inventer).
 * Une expression dont chaque mot est déjà connu n'est pas redemandée.
 */
export function keepReportableWords(words: readonly string[], userMessage: string, known: Iterable<string>): string[] {
  const message = ` ${normalize(userMessage)} `;
  const knownTokens = new Set([...known].flatMap((k) => normalize(k).split(" ")).filter(Boolean));
  return words.filter((w) => {
    const n = normalize(w);
    if (n.length < 2 || !message.includes(` ${n} `)) return false;
    return !n.split(" ").every((token) => knownTokens.has(token));
  });
}
