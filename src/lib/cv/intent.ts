/**
 * La personne veut-elle que Tamilya lui fasse un CV ? Lu par le serveur sur son message.
 * Une simple question (« c'est quoi un bon CV ? », « combien de pages ? ») ne lance pas le CV :
 * Tamilya y répond normalement.
 */
const normalize = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’'-]/g, " ")
    .replace(/\s+/g, " ");

const CV = /\b(?:cv|c\.v\.?|curriculum(?: vitae)?)(?!\w)/;
// « fais-moi un CV », « écris mon CV », « adapte mon CV à cette offre », « il me faut un CV »…
// Écrit vite, sans apostrophe : « ladapte », « lameliore » (essai du 2026-12-23) ; « model » sans e.
const MAKE =
  /\b(?:l?adapte[rz]?|l?ameliore[rz]?|l?refai[st]|model|pour (?:ce|un|le|cette|une) (?:poste|offre|annonce|metier|emploi|travail|job)|fai[st]?|faire|cree[rz]?|cree|ecri[st]|ecrire|ecri(?:ve|vez)|redige[rz]?|prepare[rz]?|refai[st]|refaire|adapte[rz]?|modifie[rz]?|ameliore[rz]?|corrige[rz]?|genere[rz]?|construi[st]|construire|mets? a jour|mettre a jour|aide moi|aidez moi|besoin d un|me faut|veux un|voudrais un|nouveau|nouvelle version|raccourci[st]?|change[rz]?|modele|pareil|meme style)\b/;
const QUESTION = /\b(?:c est quoi|qu est ce qu|que (?:faut il|dois je) mettre|combien de pages?|conseils?|astuces?|a quoi sert|comment (?:on )?(?:fait|ecrit|presente))\b/;

/** Le message parle d'un CV (même sans dire quoi en faire). */
export function mentionsCv(message: string): boolean {
  return CV.test(normalize(message));
}

/** « comme ce modèle », « garde ma présentation », « pareil » : une présentation à recopier. */
export function wantsCvModel(message: string): boolean {
  return /\b(?:modele|model|pareil|meme (?:style|presentation|mise en page|design)|garde (?:ma|la|sa) (?:presentation|mise en page)|comme (?:ce|celui|le|mon|l exemple))\b/.test(normalize(message));
}

/** Nom de fichier d'un CV (« CV Chargé_de_projet.pdf », « mon-curriculum.png »). */
export function looksLikeCv(fileName: string): boolean {
  return /(?:^|[^a-z])(?:cv|curriculum|resume)(?:[^a-z]|$)/i.test(fileName.normalize("NFD").replace(/[̀-ͯ]/g, ""));
}

export function detectCv(message: string): boolean {
  const text = normalize(message);
  if (!CV.test(text)) return false;
  if (QUESTION.test(text) && !/\b(?:fais|ecris|cree|prepare|redige)\b/.test(text)) return false;
  return MAKE.test(text);
}

/** Bloc ```cv``` : remplacé dans le chat par la page du CV, ses coordonnées et le PDF. */
export const CV_BLOCK = "cv";

/**
 * Le CV est-il en cours dans la conversation ? Oui si Tamilya a déjà écrit le bloc dans
 * ses dernières réponses (« enlève la natation »), ou si la personne vient de le demander
 * et répond aux questions de Tamilya (« j'ai travaillé chez Carrefour de 2021 à 2023 »).
 */
export function cvInProgress(history: readonly { role: string; content: string }[]): boolean {
  const recent = history.slice(-6);
  // ```cv (CV classique) ou ```cv-html (CV copié d'un modèle).
  return recent.some((turn) => (turn.role === "assistant" ? /```cv(?:-html)?\n/.test(turn.content) : detectCv(turn.content)));
}
