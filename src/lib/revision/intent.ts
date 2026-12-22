/**
 * La personne veut-elle réviser, être interrogée, ou de l'aide pour ses devoirs ? Lu par le serveur
 * sur son message. « quiz » : elle veut s'entraîner (Tamilya écrit le bloc revision) ;
 * « devoirs » : elle veut de l'aide sur un exercice (Tamilya la guide pas à pas, sans tout donner).
 */
const normalize = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’'-]/g, " ")
    .replace(/\s+/g, " ");

const QUIZ =
  /\b(?:revis(?:er|e|es|ez|ons|ion|ions)|qcm|quizz?|questionnaire|interroge[rz]?(?: moi)?|teste[rz]? moi|entraine[rz]? moi|m entrainer|s entrainer|flash ?cards?|fiches? de revision|memory|jeu de memoire|apprendre par coeur|par coeur|memoriser|retenir (?:ca|tout))\b/;
const HOMEWORK = /\b(?:devoirs?|exercices?|exo|dm|controle|interro|examen|brevet|bac|lecon|lecons)\b/;
const HELP = /\b(?:aide|aider|explique|expliquer|comprends? pas|comprend pas|bloque|bloquee?|galere|corrige|correction|comment (?:on )?fait|j y arrive pas)\b/;

export function detectRevision(message: string): "quiz" | "devoirs" | null {
  const text = normalize(message);
  if (QUIZ.test(text)) return "quiz";
  if (HOMEWORK.test(text) && HELP.test(text)) return "devoirs";
  return null;
}

/** Bloc ```revision``` : remplacé dans le chat par la carte de révision (QCM, cartes, memory…). */
export const REVISION_BLOCK = "revision";

/** La révision continue : Tamilya a écrit le bloc dans ses dernières réponses, ou la personne l'a demandée juste avant. */
export function revisionInProgress(history: readonly { role: string; content: string }[]): boolean {
  return history
    .slice(-6)
    .some((turn) => (turn.role === "assistant" ? turn.content.includes("```" + REVISION_BLOCK + "\n") : detectRevision(turn.content) !== null));
}

/** Message envoyé par la carte à la fin d'une série : il commence toujours ainsi. */
export const REVISION_RESULT = "Résultat de ma série";
