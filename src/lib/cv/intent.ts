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
const MAKE =
  /\b(?:fai[st]?|faire|cree[rz]?|cree|ecri[st]|ecrire|ecri(?:ve|vez)|redige[rz]?|prepare[rz]?|refai[st]|refaire|adapte[rz]?|modifie[rz]?|ameliore[rz]?|corrige[rz]?|genere[rz]?|construi[st]|construire|mets? a jour|mettre a jour|aide moi|aidez moi|besoin d un|me faut|veux un|voudrais un|nouveau|nouvelle version|raccourci[st]?|change[rz]?|modele|pareil|meme style)\b/;
const QUESTION = /\b(?:c est quoi|qu est ce qu|que (?:faut il|dois je) mettre|combien de pages?|conseils?|astuces?|a quoi sert|comment (?:on )?(?:fait|ecrit|presente))\b/;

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
  return recent.some((turn) => (turn.role === "assistant" ? turn.content.includes("```" + CV_BLOCK + "\n") : detectCv(turn.content)));
}
