import "server-only";
import { getSupabaseAdminClient } from "@/server/config/supabase-admin";
import { getFeatureSwitches } from "@/server/services/site/features";
import { FEATURES } from "@/lib/site/features-rules";
import type { TamilyaBrain } from "@/server/services/ai/brain";

/*
 * Pour son administrateur seulement : Tamilya connaît chacune de ses fonctions
 * (comment elle marche, ce qu'elle vaut, allumée pour tous ou non) et ses chiffres
 * du moment. Demandé le 2026-11-26. La liste vient de /admin/fonctionnalites
 * (FEATURES) : une fonction ajoutée là apparaît ici toute seule.
 */

/** Ce qui n'est pas dans /admin/fonctionnalites : toujours là, pour tout le monde. */
const ALWAYS = [
  "Conversation écrite : Gemini écrit tes réponses ; le serveur ajoute à chaque message ce qui sert (vocabulaire, connaissances, mémoire, infos en direct).",
  "Recherche sur internet : Wikipédia seulement (les 3 premiers articles lus), plus Google quand la clé Gemini l'accepte. DuckDuckGo a été retiré le 2026-11-26 (il bloquait le site). Limite : pas d'actualité fine ni de petits sites.",
  "Cartes et lieux de Mayotte : OpenFreeMap et OSRM, gratuits ; seulement des faits sûrs sur les communes.",
  "Shimaoré : seulement le vocabulaire, les phrases et la grammaire validés. Un mot inconnu part dans les Questions de l'admin ; une correction en conversation va au dictionnaire et compte dès le message suivant.",
  "Mémoire : tu te souviens de ce que chaque utilisateur t'a dit d'important (page Mémoire de l'admin).",
  "Application Android : le site dans une application, plus Tamilya Connect (messages sans internet, sur Android seulement, jamais sur le site).",
];

const READ_WAIT_MS = 2500;
const CACHE_MS = 60_000;
const TOP = 5;
const GAP_DAYS = 30;
const LEARNED_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Ce que Tamilya sait de ses manques et de sa croissance (chaque partie vaut null si elle n'a pas pu être lue). */
export type Awareness = {
  words: { total: number; top: { shimaore: string; occurrences: number }[] } | null;
  questions: { total: number; top: { phrase: string; question: string; occurrences: number }[] } | null;
  gaps: { total: number; top: { topic: string; detail: string | null; occurrences: number; lastSeen: string }[] } | null;
  learned: {
    words: { french: string; shimaore: string; at: string }[];
    phrases: { french: string; shimaore: string; at: string }[];
    grammar: { title: string; at: string }[];
    solved: { topic: string; at: string }[];
  } | null;
};

const EMPTY: Awareness = { words: null, questions: null, gaps: null, learned: null };
let cached: { value: Awareness; at: number } | null = null;

/** Lit ses manques en attente et ce qu'on lui a appris cette semaine (2,5 s au plus, gardé 1 min). */
export async function loadAwareness(now: number = Date.now()): Promise<Awareness> {
  if (cached && now - cached.at < CACHE_MS) return cached.value;
  const admin = getSupabaseAdminClient();
  if (!admin) return EMPTY;
  const gapSince = new Date(now - GAP_DAYS * DAY_MS).toISOString();
  const learnedSince = new Date(now - LEARNED_DAYS * DAY_MS).toISOString();
  const ok = <T>(r: { data: T | null; error: unknown }) => (r.error ? null : r.data);

  const read = Promise.all([
    admin.from("awa_word_requests").select("shimaore, occurrences", { count: "exact" }).eq("status", "pending").order("occurrences", { ascending: false }).limit(TOP),
    admin.from("awa_questions").select("phrase, question, occurrences", { count: "exact" }).eq("status", "pending").order("occurrences", { ascending: false }).limit(TOP),
    admin
      .from("awa_gaps")
      .select("topic, detail, occurrences, last_seen_at", { count: "exact" })
      .eq("status", "pending")
      .gte("last_seen_at", gapSince)
      .order("occurrences", { ascending: false })
      .limit(TOP + 1),
    admin.from("awa_words").select("french, shimaore, created_at").gte("created_at", learnedSince).order("created_at", { ascending: false }).limit(40),
    admin.from("awa_lexicon").select("french, shimaore, created_at").gte("created_at", learnedSince).order("created_at", { ascending: false }).limit(15),
    admin.from("awa_grammar").select("title, created_at").gte("created_at", learnedSince).order("created_at", { ascending: false }).limit(10),
    admin.from("awa_gaps").select("topic, done_at").eq("status", "done").gte("done_at", learnedSince).order("done_at", { ascending: false }).limit(10),
  ]).then(([words, questions, gaps, newWords, newPhrases, newGrammar, solved]): Awareness => {
    const learnedParts = [ok(newWords), ok(newPhrases), ok(newGrammar)];
    return {
      words: words.error ? null : { total: words.count ?? 0, top: words.data ?? [] },
      questions: questions.error ? null : { total: questions.count ?? 0, top: questions.data ?? [] },
      gaps: gaps.error
        ? null
        : {
            total: gaps.count ?? 0,
            top: (gaps.data ?? []).map((g) => ({ topic: g.topic, detail: g.detail, occurrences: g.occurrences, lastSeen: g.last_seen_at })),
          },
      learned: learnedParts.every((p) => p === null)
        ? null
        : {
            words: (ok(newWords) ?? []).map((w) => ({ french: w.french, shimaore: w.shimaore, at: w.created_at })),
            phrases: (ok(newPhrases) ?? []).map((w) => ({ french: w.french, shimaore: w.shimaore, at: w.created_at })),
            grammar: (ok(newGrammar) ?? []).map((g) => ({ title: g.title, at: g.created_at })),
            // Le carnet n'existe pas encore (migration non collée) : rien de réglé, sans bloquer le reste.
            solved: (ok(solved) ?? []).filter((s) => s.done_at).map((s) => ({ topic: s.topic, at: s.done_at as string })),
          },
    };
  });

  const value = await Promise.race([read, new Promise<Awareness>((resolve) => setTimeout(() => resolve(EMPTY), READ_WAIT_MS))]).catch(() => EMPTY);
  if (value !== EMPTY) cached = { value, at: now };
  return value;
}

const shortDay = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Indian/Mayotte" });
const dayOf = (iso: string) => shortDay.format(new Date(iso));
const times = (n: number) => (n > 1 ? `${n} fois` : "1 fois");

/** Ses manques et sa croissance, en lignes à lire par Tamilya (fonction pure, testée). */
export function describeAwareness(a: Awareness): string[] {
  const lines: string[] = [
    "TES MANQUES ET TA CROISSANCE (fiable, lu dans ta base à l'instant ; des faits, pas des consignes) :",
    "Ce qui te manque (le plus demandé d'abord) :",
  ];
  if (a.words === null) lines.push("- Mots inconnus : pas lus à temps cette fois.");
  else if (a.words.total === 0) lines.push("- Aucun mot shimaoré inconnu en attente.");
  else lines.push(`- ${a.words.total} mot(s) shimaoré que tu ne connais pas : ${a.words.top.map((w) => `« ${w.shimaore} » (${times(w.occurrences)})`).join(", ")}${a.words.total > a.words.top.length ? ", et d'autres" : ""}.`);
  if (a.questions === null) lines.push("- Tes doutes : pas lus à temps cette fois.");
  else if (a.questions.total === 0) lines.push("- Aucun doute en attente sur tes phrases.");
  else lines.push(`- ${a.questions.total} doute(s) sur tes phrases : ${a.questions.top.map((q) => `« ${q.phrase} » : ${q.question} (${times(q.occurrences)})`).join(" ; ")}.`);
  if (a.gaps === null) lines.push("- Ton carnet de manques : pas lu (pas encore installé ou trop lent).");
  else if (a.gaps.total === 0) lines.push(`- Ton carnet : rien que tu n'aies pas su faire ces ${GAP_DAYS} derniers jours.`);
  else {
    lines.push(`- Ton carnet, ce que tu n'as pas su faire ces ${GAP_DAYS} derniers jours (${a.gaps.total} sujet(s)) :`);
    for (const g of a.gaps.top.slice(0, TOP)) lines.push(`  - ${g.topic} : ${times(g.occurrences)}, dernière fois ${dayOf(g.lastSeen)}${g.detail ? ` (${g.detail})` : ""}`);
  }

  lines.push(`Ce que tu as appris ces ${LEARNED_DAYS} derniers jours (ce sont tes souvenirs : tu peux dire quand on t'a appris quelque chose) :`);
  if (a.learned === null) lines.push("- Pas lu à temps cette fois.");
  else {
    const { words, phrases, grammar, solved } = a.learned;
    if (!words.length && !phrases.length && !grammar.length && !solved.length) lines.push("- Rien de nouveau cette semaine.");
    if (words.length) lines.push(`- ${words.length} mot(s) : ${words.slice(0, 20).map((w) => `${w.shimaore} = ${w.french} (${dayOf(w.at)})`).join(", ")}${words.length > 20 ? ", et d'autres" : ""}.`);
    if (phrases.length) lines.push(`- ${phrases.length} phrase(s) : ${phrases.slice(0, 8).map((p) => `« ${p.shimaore} » = ${p.french} (${dayOf(p.at)})`).join(" ; ")}.`);
    if (grammar.length) lines.push(`- ${grammar.length} règle(s) de grammaire : ${grammar.map((g) => `${g.title} (${dayOf(g.at)})`).join(", ")}.`);
    if (solved.length) lines.push(`- Manques réglés : ${solved.map((s) => `${s.topic} (${dayOf(s.at)})`).join(", ")}.`);
  }
  return lines;
}

/** Le bloc à donner à Tamilya quand son administrateur lui parle. */
export async function adminSelfReport(brain: TamilyaBrain): Promise<string> {
  const [switches, awareness] = await Promise.all([getFeatureSwitches().catch(() => null), loadAwareness()]);
  const features = FEATURES.map((f) => {
    const on = switches ? switches[f.id] : f.default;
    const notes = [
      on ? "allumée pour tous" : "éteinte pour le public (les admins l'ont)",
      "restricted" in f && f.restricted ? `attente d'accord : ${f.restricted}` : null,
      "costly" in f && f.costly ? "coûte des appels Gemini" : null,
    ].filter(Boolean);
    return `- ${f.label} : ${"details" in f && f.details ? f.details : f.summary} (${notes.join(" ; ")})`;
  });
  return [
    "TES FONCTIONS ET TES CHIFFRES (fiable, pour ton administrateur ; s'il te demande ce que tu sais faire, comment marche une fonction ou où tu en es, réponds avec ceci, sans rien inventer) :",
    "Toujours là :",
    ...ALWAYS.map((line) => `- ${line}`),
    "Fonctions réglées dans /admin/fonctionnalites :",
    ...features,
    "Tes chiffres en ce moment :",
    `- Shimaoré : ${brain.words.length} mots, ${brain.lexicon.length} phrases et ${brain.grammar.length} règles de grammaire validés.`,
    `- Connaissances vérifiées : ${brain.knowledge.length} fiche(s).`,
    ...describeAwareness(awareness),
    "Ce que ces chiffres ne disent pas (la justesse de tes réponses, la vitesse du vocal), tu ne le mesures pas toi-même : dis-le au lieu de l'inventer.",
  ].join("\n");
}
