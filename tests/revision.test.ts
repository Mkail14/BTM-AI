import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { detectRevision, revisionInProgress } from "@/lib/revision/intent";
import { askedBefore, isRightAnswer, parseRevision, pickAngles, stableShuffle } from "@/lib/revision/model";
import { buildSystemPrompt } from "@/lib/ai/system-prompt";
import { DEFAULT_PERSONALITY } from "@/lib/ai/personalities";

const BLOCK = [
  "titre: Les fractions",
  "qcm: Combien font 1/2 + 1/4 ?",
  "- 2/6",
  "+ 3/4",
  "- 2/4",
  "> Même dénominateur : 2/4 + 1/4 = 3/4.",
  "vf: 3/4 est plus grand que 2/3. | vrai",
  "> 9/12 contre 8/12.",
  "trou: Le nombre du haut s'appelle le ___. | numérateur / le numérateur",
  "carte: Dénominateur | Le nombre du bas",
  "paire: 1/2 | 0,5",
  "paire: 1/4 | 0,25",
  "paire: 3/4 | 0,75",
].join("\n");

describe("Bloc revision", () => {
  it("lit chaque jeu, avec sa bonne réponse et son explication", () => {
    const r = parseRevision(BLOCK);
    assert.equal(r.title, "Les fractions");
    assert.deepEqual(
      r.steps.map((s) => s.kind),
      ["qcm", "vf", "trou", "carte", "memory"],
    );
    const qcm = r.steps[0];
    assert.ok(qcm.kind === "qcm" && qcm.options[qcm.answer] === "3/4" && qcm.why?.startsWith("Même"));
    assert.ok(r.steps[1].kind === "vf" && r.steps[1].answer === true);
    assert.ok(r.steps[2].kind === "trou" && r.steps[2].answers.length === 2);
    assert.ok(r.steps[4].kind === "memory" && r.steps[4].pairs.length === 3);
  });

  it("écarte un QCM sans bonne réponse et un vrai-faux illisible", () => {
    const r = parseRevision("qcm: Question ?\n- a\n- b\nvf: Phrase | peut-être\ncarte: A | B");
    assert.deepEqual(
      r.steps.map((s) => s.kind),
      ["carte"],
    );
  });

  it("accepte une réponse tapée sans accent, sans majuscule, avec une petite faute", () => {
    assert.ok(isRightAnswer("Numerateur", ["numérateur"]));
    assert.ok(isRightAnswer("le numérateur.", ["numérateur"]));
    assert.ok(isRightAnswer("numerater", ["numérateur"]));
    assert.ok(!isRightAnswer("dénominateur", ["numérateur"]));
    assert.ok(!isRightAnswer("", ["numérateur"]));
  });

  it("mélange les choix toujours de la même façon pour un même texte", () => {
    const a = stableShuffle([1, 2, 3, 4], "x");
    assert.deepEqual(a, stableShuffle([1, 2, 3, 4], "x"));
    assert.deepEqual([...a].sort(), [1, 2, 3, 4]);
  });
});

describe("Demande de révision", () => {
  it("reconnaît une révision et une aide aux devoirs", () => {
    assert.equal(detectRevision("je veux réviser tout ça"), "quiz");
    assert.equal(detectRevision("fais moi un QCM sur la Révolution"), "quiz");
    assert.equal(detectRevision("interroge-moi sur les capitales"), "quiz");
    assert.equal(detectRevision("tu peux m'aider pour mon exercice de maths ?"), "devoirs");
    assert.equal(detectRevision("il fait beau aujourd'hui"), null);
  });

  it("garde la révision en cours après le bloc", () => {
    assert.ok(revisionInProgress([{ role: "assistant", content: "C'est parti 🎯\n```revision\ntitre: X\n```" }]));
    assert.ok(!revisionInProgress([{ role: "assistant", content: "Bonjour" }]));
  });

  it("donne les règles au modèle seulement quand c'est utile", () => {
    const base = { revisionOffer: true } as const;
    const offer = buildSystemPrompt(DEFAULT_PERSONALITY, { ...base });
    assert.ok(offer.includes("Révisions : tu sais"));
    assert.ok(!offer.includes("```revision"));
    const task = buildSystemPrompt(DEFAULT_PERSONALITY, { ...base, revision: "quiz" });
    assert.ok(task.includes("```revision") && task.includes("UNE phrase d'accroche"));
    assert.ok(!buildSystemPrompt(DEFAULT_PERSONALITY, { ...base, revision: "quiz", voice: true }).includes("```revision"));
  });
});

describe("Varier les séries", () => {
  it("relève les questions déjà posées, sans doublon, les plus récentes d'abord", () => {
    const recent = "Allez 🎯\n```revision\ntitre: 14-18\nqcm: Qui a été assassiné à Sarajevo ?\n- Jaurès\n+ François-Ferdinand\nvf: Verdun date de 1916. | vrai\n```";
    const older = "```revision\ntitre: 14-18\nqcm: Qui a été assassiné à Sarajevo ?\n- Jaurès\n+ François-Ferdinand\npaire: 1914 | Début\npaire: 1918 | Armistice\n```";
    assert.deepEqual(askedBefore([recent, older]), [
      "14-18 : Qui a été assassiné à Sarajevo ?",
      "14-18 : Verdun date de 1916.",
      "14-18 : 1914 = Début, 1918 = Armistice",
    ]);
    assert.deepEqual(askedBefore(["Bonjour"]), []);
  });

  it("tire deux angles différents", () => {
    const angles = pickAngles(() => 0.99);
    assert.equal(angles.length, 2);
    assert.notEqual(angles[0], angles[1]);
  });

  it("met les questions déjà posées et les angles dans les consignes", () => {
    const prompt = buildSystemPrompt(DEFAULT_PERSONALITY, {
      revisionOffer: true,
      revision: "quiz",
      revisionVariety: { asked: ["14-18 : Qui a été assassiné à Sarajevo ?"], angles: ["les pièges"] },
    });
    assert.ok(prompt.includes("- 14-18 : Qui a été assassiné à Sarajevo ?"));
    assert.ok(prompt.includes("privilégie ces angles (si le sujet s'y prête) : les pièges."));
  });
});
