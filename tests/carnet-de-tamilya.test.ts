import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildSystemPrompt } from "@/lib/ai/system-prompt";
import { createUnknownTagFilter } from "@/lib/language/unknown-tag";
import { mayotteMidnight } from "@/server/services/ai/gaps";
import { describeAwareness, type Awareness } from "@/server/services/ai/self-report";

/** Envoie la réponse morceau par morceau, comme le flux du modèle. */
function stream(chunks: string[]) {
  const filter = createUnknownTagFilter();
  const shown = chunks.map((c) => filter.push(c)).join("");
  const result = filter.end();
  return { ...result, shown: shown + result.rest };
}

describe("Carnet de Tamilya : balises", () => {
  it("retire la balise de manque, même coupée, et la lit", () => {
    const r = stream(["Je n'ai pas les horaires des barges.\n<", "<man", "que: horaires des barges | ", "la personne voulait le prochain départ>>"]);
    assert.equal(r.shown, "Je n'ai pas les horaires des barges.\n");
    assert.deepEqual(r.gaps, [{ topic: "horaires des barges", detail: "la personne voulait le prochain départ" }]);
    assert.deepEqual(r.words, []);
  });

  it("lit plusieurs balises à la suite, sans rien montrer", () => {
    const r = stream(["Je ne sais pas.\n<<inconnu: mbwa>>\n<<manque: météo marine>>"]);
    assert.equal(r.shown.trim(), "Je ne sais pas.");
    assert.deepEqual(r.words, ["mbwa"]);
    assert.deepEqual(r.gaps, [{ topic: "météo marine", detail: null }]);
  });

  it("lit un manque réglé, avec ou sans accent", () => {
    assert.deepEqual(stream(["Merci !\n<<regle: horaires des barges>>"]).solved, ["horaires des barges"]);
    assert.deepEqual(stream(["Merci !\n<<réglé: météo marine>>"]).solved, ["météo marine"]);
  });

  it("refuse un sujet vide ou trop long, regroupe les doublons", () => {
    const long = "x".repeat(81);
    const r = stream([`Ok\n<<manque: ${long}>><<manque: a>><<manque: Barges | 1>><<manque: barges | 2>>`]);
    assert.deepEqual(r.gaps, [{ topic: "Barges", detail: "1" }]);
  });
});

describe("Carnet de Tamilya : consignes", () => {
  it("tout le monde note ses manques, sauf en mode maître et sur un autre site", () => {
    assert.match(buildSystemPrompt(undefined, { reportGaps: true }), /<<manque:/);
    assert.doesNotMatch(buildSystemPrompt(undefined, { reportGaps: true, teacher: true }), /<<manque:/);
    assert.doesNotMatch(buildSystemPrompt(undefined, {}), /<<manque:/);
  });

  it("seul l'admin peut régler un manque et reçoit le bilan du jour", () => {
    assert.match(buildSystemPrompt(undefined, { admin: true }), /<<regle: sujet>>/);
    assert.doesNotMatch(buildSystemPrompt(undefined, {}), /<<regle:/);
    assert.match(buildSystemPrompt(undefined, { admin: true, adminCheckin: true }), /premier message de ton administrateur aujourd'hui/);
    assert.doesNotMatch(buildSystemPrompt(undefined, { admin: true }), /premier message de ton administrateur aujourd'hui/);
    assert.doesNotMatch(buildSystemPrompt(undefined, { adminCheckin: true }), /premier message de ton administrateur aujourd'hui/);
  });
});

describe("Carnet de Tamilya : ce qu'elle sait d'elle-même", () => {
  it("décrit ses manques et ce qu'on lui a appris, avec les jours", () => {
    const awareness: Awareness = {
      words: { total: 7, top: [{ shimaore: "mbwa", occurrences: 9 }] },
      questions: { total: 0, top: [] },
      gaps: { total: 1, top: [{ topic: "horaires des barges", detail: "prochain départ", occurrences: 4, lastSeen: "2026-11-28T10:00:00Z" }] },
      learned: {
        words: [{ french: "chien", shimaore: "mbwa", at: "2026-11-24T10:00:00Z" }],
        phrases: [],
        grammar: [],
        solved: [{ topic: "météo marine", at: "2026-11-27T10:00:00Z" }],
      },
    };
    const text = describeAwareness(awareness).join("\n");
    assert.match(text, /TES MANQUES ET TA CROISSANCE/);
    assert.match(text, /7 mot\(s\).*« mbwa » \(9 fois\), et d'autres/);
    assert.match(text, /Aucun doute en attente/);
    assert.match(text, /horaires des barges : 4 fois, dernière fois samedi 28 novembre \(prochain départ\)/);
    assert.match(text, /mbwa = chien \(mardi 24 novembre\)/);
    assert.match(text, /Manques réglés : météo marine \(vendredi 27 novembre\)/);
  });

  it("dit honnêtement ce qu'elle n'a pas pu lire", () => {
    const text = describeAwareness({ words: null, questions: null, gaps: null, learned: null }).join("\n");
    assert.match(text, /pas lus à temps/);
    assert.match(text, /carnet de manques : pas lu/);
  });
});

describe("Premier message du jour", () => {
  it("minuit se compte à l'heure de Mayotte (UTC+3)", () => {
    // 29 novembre 2026, 01:30 à Mayotte = 28 novembre 22:30 UTC.
    const now = Date.parse("2026-11-28T22:30:00Z");
    assert.equal(new Date(mayotteMidnight(now)).toISOString(), "2026-11-28T21:00:00.000Z");
  });
});
