import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { beat } from "../src/lib/cv/rhythm";

const CV_A = `design: colonne-bordeaux-serif
titre: Employé libre-service
accroche: Deux ans en grande surface à Petite-Terre, rigoureux et souriant.
infos: Permis B · Véhicule personnel
## Expériences professionnelles
- Employé libre-service | Carrefour Market, Petite-Terre | 2022 – 2024
  - Mise en rayon et rotation des produits frais
  - Accueil et conseil des clients
## Formation
- CAP Équipier polyvalent du commerce | Lycée de Kahani | 2021
## Compétences
- Gestion des stocks, encaissement, inventaires`;

const CV_B = `design: moderne-vert
titre: Aide-soignante
accroche: Cinq ans au chantier hospitalier de Mamoudzou, à l'écoute des patients.
## Expériences professionnelles
- Aide-soignante | Centre hospitalier de Mayotte | 2019 – 2024
  - Soins d'hygiène et de confort, accompagnement des familles
## Formation
- Diplôme d'État d'aide-soignant | IFSI de Mamoudzou | 2018
## Langues
- Shimaoré, français, kibushi`;

const plan = (text: string) => [...text].map((_, i) => beat(text, i));
const pauses = (text: string) => plan(text).flatMap((b, i) => (b.pause ? [i] : []));

describe("CV : rythme d'écriture", () => {
  it("le même CV s'écrit toujours de la même façon", () => {
    assert.deepEqual(plan(CV_A), plan(CV_A));
  });

  it("pas d'allure constante : des pauses de réflexion, des mots rapides et lents", () => {
    const beats = plan(CV_A);
    assert.ok(pauses(CV_A).length >= 2, "au moins deux moments de réflexion");
    const weights = new Set(beats.filter((b) => b.weight >= 0.3).map((b) => b.weight.toFixed(2)));
    assert.ok(weights.size > 10);
  });

  it("deux CV différents ne réfléchissent pas aux mêmes endroits", () => {
    const where = (text: string) => pauses(text).map((i) => text.slice(i, i + 6));
    assert.notDeepEqual(where(CV_A), where(CV_B));
  });

  it("la ligne du design et les signes du format passent presque d'un coup", () => {
    const first = CV_A.indexOf("\n");
    assert.ok(plan(CV_A).slice(0, first).every((b) => b.weight < 0.1 && b.pause === 0));
    const dash = CV_A.indexOf("- Employé");
    assert.ok(beat(CV_A, dash).weight < 0.2);
  });

  it("dans un CV copié d'un modèle, les balises et le style ne coûtent presque rien", () => {
    const html = `<style>.a{color:red}</style><div class="a">Bonjour Mayotte</div>`;
    const inTags = [...html].map((_, i) => beat(html, i)).filter((_, i) => i < html.indexOf("Bonjour"));
    assert.ok(inTags.every((b) => b.weight <= 0.05));
    assert.ok(beat(html, html.indexOf("Mayotte")).weight > 0.3);
  });

  it("durée raisonnable : environ 6 s d'écriture pour un CV, plus 3 s de réflexion au plus", () => {
    const unit = Math.min(1000 / 140, 5500 / CV_A.length);
    const typing = plan(CV_A).reduce((sum, b) => sum + b.weight * unit, 0);
    assert.ok(typing > 3000 && typing < 9000, `${Math.round(typing)} ms`);
  });
});
