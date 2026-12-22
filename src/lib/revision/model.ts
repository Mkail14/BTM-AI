/**
 * Bloc ```revision``` écrit par Tamilya : une série de petits jeux pour réviser, une ligne par élément.
 *
 *   titre: Les fractions
 *   qcm: Combien font 1/2 + 1/4 ?
 *   - 2/6
 *   + 3/4
 *   > On met au même dénominateur : 2/4 + 1/4 = 3/4.
 *   vf: 3/4 est plus grand que 2/3. | vrai
 *   trou: Le nombre du haut s'appelle le ___. | numérateur
 *   carte: Dénominateur | Le nombre du bas d'une fraction
 *   paire: 1/2 | 0,5
 *
 * « + » bonne réponse, « - » mauvaise, « > » explication de l'élément au-dessus.
 * Les paires forment un seul memory, placé là où est écrite la première.
 */

export type RevisionStep =
  | { kind: "qcm"; question: string; options: string[]; answer: number; why?: string }
  | { kind: "vf"; statement: string; answer: boolean; why?: string }
  | { kind: "trou"; sentence: string; answers: string[]; why?: string }
  | { kind: "carte"; front: string; back: string; why?: string }
  | { kind: "memory"; pairs: [string, string][] };

export type Revision = { title: string; steps: RevisionStep[] };

/** Au plus 15 étapes et 8 paires : une série courte se finit, une longue décourage. */
const MAX_STEPS = 15;
const MAX_PAIRS = 8;

const clean = (text: string) => text.replace(/\*\*|__(?!_)/g, "").trim();

/** « vrai », « V », « true », « juste »… */
function readTruth(text: string): boolean | null {
  const t = normalize(text);
  if (/^(vrai|v|true|oui|juste|correct)$/.test(t)) return true;
  if (/^(faux|f|false|non|incorrect)$/.test(t)) return false;
  return null;
}

function split(rest: string): [string, string] | null {
  const at = rest.lastIndexOf("|");
  if (at < 0) return null;
  const a = clean(rest.slice(0, at));
  const b = clean(rest.slice(at + 1));
  return a && b ? [a, b] : null;
}

export function parseRevision(spec: string): Revision {
  let title = "";
  const steps: RevisionStep[] = [];
  let memory: { kind: "memory"; pairs: [string, string][] } | null = null;
  let last: Exclude<RevisionStep, { kind: "memory" }> | null = null;

  for (const raw of spec.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const head = /^([a-zéèêàç-]+)\s*:\s*(.*)$/i.exec(line);
    const key = head ? normalize(head[1]) : "";
    const rest = head ? head[2] : "";

    if (key === "titre") {
      title = clean(rest);
      continue;
    }
    if (key === "qcm" || key === "q" || key === "question") {
      last = { kind: "qcm", question: clean(rest), options: [], answer: -1 };
      steps.push(last);
      continue;
    }
    if (key === "vf" || key === "vrai-faux" || key === "vraifaux") {
      const parts = split(rest);
      const truth = parts ? readTruth(parts[1]) : null;
      last = parts && truth !== null ? { kind: "vf", statement: parts[0], answer: truth } : null;
      if (last) steps.push(last);
      continue;
    }
    if (key === "trou") {
      const parts = split(rest);
      const answers = parts ? parts[1].split(/\s+\/\s+|\s*;\s*/).map(clean).filter(Boolean) : [];
      last = parts && answers.length ? { kind: "trou", sentence: parts[0], answers } : null;
      if (last) steps.push(last);
      continue;
    }
    if (key === "carte" || key === "flashcard") {
      const parts = split(rest);
      last = parts ? { kind: "carte", front: parts[0], back: parts[1] } : null;
      if (last) steps.push(last);
      continue;
    }
    if (key === "paire") {
      const parts = split(rest);
      if (!parts) continue;
      if (!memory) {
        memory = { kind: "memory", pairs: [] };
        steps.push(memory);
      }
      if (memory.pairs.length < MAX_PAIRS) memory.pairs.push(parts);
      last = null;
      continue;
    }
    // Option d'un QCM : « + bonne », « - mauvaise » (aussi « * », « ✓ »).
    const option = /^([+\-*✓✔])\s+(.+)$/.exec(line);
    if (option && last?.kind === "qcm") {
      const right = option[1] !== "-" && option[1] !== "*";
      if (right && last.answer < 0) last.answer = last.options.length;
      last.options.push(clean(option[2]));
      continue;
    }
    // Explication de l'élément du dessus.
    const why = /^>\s*(.+)$/.exec(line);
    if (why && last) {
      last.why = clean(why[1]);
      continue;
    }
  }

  const playable = steps.filter((step) => {
    if (step.kind === "qcm") return step.question && step.options.length >= 2 && step.answer >= 0;
    if (step.kind === "memory") return step.pairs.length >= 2;
    return true;
  });
  return { title, steps: playable.slice(0, MAX_STEPS) };
}

/** Comparaison sans accents, majuscules, ponctuation ni article de tête. */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’']/g, " ")
    .replace(/[^\p{L}\p{N},.]+/gu, " ")
    .replace(/[.,]+$/g, "")
    .trim()
    .replace(/^(?:le|la|les|l|un|une|des|du|de)\s+/, "")
    .replace(/\s+/g, " ");
}

function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** Réponse tapée juste ? Une petite faute de frappe passe sur un mot assez long. */
export function isRightAnswer(typed: string, answers: readonly string[]): boolean {
  const t = normalize(typed);
  if (!t) return false;
  return answers.some((answer) => {
    const a = normalize(answer);
    if (a === t) return true;
    return a.length >= 5 && distance(a, t) <= (a.length >= 9 ? 2 : 1);
  });
}

/** Mélange toujours le même pour un même texte : pas d'écart entre le serveur et l'appareil. */
export function stableShuffle<T>(items: readonly T[], seed: string): T[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    const j = h % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Ce qu'on a raté, dit en peu de mots pour le message renvoyé à Tamilya. */
export function stepLabel(step: RevisionStep): string {
  const text = step.kind === "qcm" ? step.question : step.kind === "vf" ? step.statement : step.kind === "trou" ? step.sentence : step.kind === "carte" ? step.front : "le memory";
  return text.length > 70 ? `${text.slice(0, 67)}…` : text;
}

/**
 * Questions déjà posées dans des séries précédentes (blocs revision des réponses de Tamilya),
 * les plus récentes d'abord, sans doublon : pour qu'elle ne repose pas toujours les mêmes.
 */
export function askedBefore(replies: readonly string[], max = 40): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const reply of replies) {
    for (const match of reply.matchAll(/```revision\n([\s\S]*?)```/g)) {
      const { title, steps } = parseRevision(match[1]);
      for (const step of steps) {
        const label = step.kind === "memory" ? step.pairs.map(([a, b]) => `${a} = ${b}`).join(", ") : stepLabel(step);
        const line = title ? `${title} : ${label}` : label;
        const key = normalize(line);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(line);
        if (out.length >= max) return out;
      }
    }
  }
  return out;
}

/** Angles pour changer de façon d'interroger d'une série à l'autre (deux tirés au hasard par le serveur). */
export const REVISION_ANGLES = [
  "les causes et les conséquences (pourquoi, et qu'est-ce que ça a changé)",
  "les personnes, les lieux et qui a fait quoi",
  "l'ordre des étapes ou des événements, et ce qui vient juste avant ou après",
  "les détails moins connus, au-delà des questions classiques",
  "les pièges et les erreurs fréquentes (ce qu'on confond souvent)",
  "les définitions et le vocabulaire précis",
  "les chiffres, les dates et les ordres de grandeur",
  "des mises en situation concrètes, où il faut appliquer la leçon",
  "les comparaisons (ressemblances et différences entre deux notions)",
  "l'intrus ou la proposition qui n'est PAS vraie",
] as const;

export function pickAngles(random: () => number = Math.random, count = 2): string[] {
  const pool = [...REVISION_ANGLES];
  const out: string[] = [];
  while (out.length < count && pool.length) out.push(pool.splice(Math.floor(random() * pool.length), 1)[0]);
  return out;
}
