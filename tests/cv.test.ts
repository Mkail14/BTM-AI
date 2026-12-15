import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PDFDocument } from "pdf-lib";
import { cvInProgress, detectCv } from "@/lib/cv/intent";
import { COLORS, designId, designsIn, FONTS, LAYOUTS, parseDesign, pickDesign } from "@/lib/cv/designs";
import { cvFileName, EMPTY_CONTACT, fullName, isSimpleSection, parseCv } from "@/lib/cv/model";
import { bestScale, buildCvPdf, cvText } from "@/lib/cv/pdf";
import { buildSystemPrompt } from "@/lib/ai/system-prompt";
import { DEFAULT_PERSONALITY } from "@/lib/ai/personalities";

const BLOCK = [
  "titre: Employé libre-service",
  "accroche: Deux ans en grande surface à Petite-Terre, habitué au contact des clients.",
  "infos: Permis B · Véhicule personnel",
  "## Expériences professionnelles",
  "- Employé libre-service | Carrefour Market, Petite-Terre | 2022 – 2024",
  "  - Mise en rayon et rotation des produits frais",
  "  - **Accueil** et conseil des clients",
  "- Livreur (micro-entreprise) | Mamoudzou | 2024 – aujourd'hui",
  "  - Livraisons dans toute l'île",
  "## Formation",
  "- Développeur web et web mobile (niveau Bac+2) | Organisme, Mamoudzou | 2025",
  "## Compétences",
  "- Gestion des stocks",
  "- Encaissement",
  "- Outils informatiques courants",
  "## Langues",
  "- Français : courant",
  "- Shimaoré : langue maternelle",
].join("\n");

const CONTACT = { firstName: "Amina", lastName: "Madi", phone: "0639 00 00 00", email: "amina@example.com", city: "Koungou" };

describe("CV : demande reconnue", () => {
  for (const text of ["Aide-moi à écrire mon CV", "fais moi un cv", "Tu peux me créer un CV pour cette offre ?", "adapte mon cv à l'annonce", "j'ai besoin d'un CV", "refais le C.V. plus court", "Peux-tu rédiger mon curriculum vitae"]) {
    it(`oui : « ${text} »`, () => assert.equal(detectCv(text), true));
  }
  for (const text of ["c'est quoi un bon CV ?", "combien de pages pour un cv", "j'ai envoyé mon CV à Carrefour", "des conseils pour mon cv ?", "fais moi une attestation", "le CSV ne s'ouvre pas"]) {
    it(`non : « ${text} »`, () => assert.equal(detectCv(text), false));
  }

  it("reste en cours après les questions de Tamilya, ou une fois le CV écrit", () => {
    assert.equal(cvInProgress([{ role: "user", content: "fais-moi un CV" }, { role: "assistant", content: "Quel poste vises-tu ?" }]), true);
    assert.equal(cvInProgress([{ role: "assistant", content: "Voilà.\n\n```cv\ntitre: Vendeur\n```" }]), true);
    assert.equal(cvInProgress([{ role: "user", content: "il pleut ?" }, { role: "assistant", content: "Oui." }]), false);
  });
});

describe("CV : lecture du bloc", () => {
  const cv = parseCv(BLOCK);

  it("lit le titre, l'accroche, les infos et les rubriques", () => {
    assert.ok(cv);
    assert.equal(cv.title, "Employé libre-service");
    assert.match(cv.summary, /^Deux ans/);
    assert.equal(cv.extra, "Permis B · Véhicule personnel");
    assert.deepEqual(
      cv.sections.map((s) => s.title),
      ["Expériences professionnelles", "Formation", "Compétences", "Langues"],
    );
  });

  it("sépare intitulé, lieu et dates, et range les missions sous leur expérience", () => {
    const [first, second] = cv!.sections[0].entries;
    assert.deepEqual(first, {
      head: "Employé libre-service",
      place: "Carrefour Market, Petite-Terre",
      dates: "2022 – 2024",
      details: ["Mise en rayon et rotation des produits frais", "Accueil et conseil des clients"],
    });
    assert.equal(second.details.length, 1);
  });

  it("met les compétences et les langues en liste simple", () => {
    assert.equal(isSimpleSection(cv!.sections[0]), false);
    assert.equal(isSimpleSection(cv!.sections[2]), true);
  });

  it("ne lit rien d'un bloc vide ou à peine commencé", () => {
    assert.equal(parseCv(""), null);
    assert.equal(parseCv("## \n"), null);
    assert.ok(parseCv("titre: Vendeur"));
  });
});

describe("CV : PDF", () => {
  it("garde les accents, les tirets et les apostrophes, retire le reste", () => {
    assert.equal(cvText("Évènement – l’été 😀 ✓"), "Évènement – l’été");
    assert.equal(cvText("Ḿayotte"), "Mayotte");
  });

  it("nomme le fichier et la personne", () => {
    assert.equal(cvFileName(CONTACT), "CV-Amina-Madi.pdf");
    assert.equal(cvFileName(EMPTY_CONTACT), "CV.pdf");
    assert.equal(fullName(CONTACT), "Amina MADI");
  });

  it("choisit la plus grande taille qui tient sur une page", () => {
    assert.equal(bestScale(() => true), 1);
    assert.equal(bestScale((s) => s <= 0.9), 0.88);
    assert.equal(bestScale(() => false), 0.8);
  });

  it("fait un A4 d'une page avec un CV ordinaire", async () => {
    const bytes = await buildCvPdf(parseCv(BLOCK)!, CONTACT);
    const pdf = await PDFDocument.load(bytes);
    assert.equal(pdf.getPageCount(), 1);
    const { width, height } = pdf.getPage(0).getSize();
    assert.deepEqual([Math.round(width), Math.round(height)], [595, 842]);
    assert.equal(pdf.getTitle(), "CV de Amina MADI");
  });

  it("passe sur une deuxième page plutôt que de couper un CV trop long", async () => {
    const long = [
      "titre: Agent polyvalent",
      ...Array.from({ length: 8 }, (_, i) => [`## Rubrique ${i + 1}`, ...Array.from({ length: 4 }, (_, j) => [`- Poste ${j} | Employeur | 2020`, "  - Une mission assez longue pour prendre une ligne entière du CV, et même un peu plus que ça.", "  - Une autre mission."].join("\n"))].join("\n")),
    ].join("\n");
    const pdf = await PDFDocument.load(await buildCvPdf(parseCv(long)!, CONTACT));
    assert.ok(pdf.getPageCount() >= 2);
  });
});

describe("CV : consignes de Tamilya", () => {
  it("propose le CV en une phrase, et donne les règles seulement quand il est demandé", () => {
    const offer = buildSystemPrompt(DEFAULT_PERSONALITY, { cvOffer: true });
    assert.match(offer, /tu sais écrire le CV/);
    assert.doesNotMatch(offer, /```cv/);
    const task = buildSystemPrompt(DEFAULT_PERSONALITY, { cvOffer: true, cv: "demande" });
    assert.match(task, /POUR CE MESSAGE : la personne veut que tu prépares son CV/);
    assert.match(task, /```cv\ndesign: <design>\ntitre:/);
    assert.match(task, /Rien d'inventé/);
    assert.match(buildSystemPrompt(DEFAULT_PERSONALITY, { cvOffer: true, cv: "en-cours" }), /CV EN COURS/);
    assert.doesNotMatch(buildSystemPrompt(DEFAULT_PERSONALITY, { cvOffer: true, cv: "demande", voice: true }), /```cv/);
  });
});

describe("CV : designs", () => {
  it("lit un design connu, refuse le reste", () => {
    assert.deepEqual(parseDesign("colonne-bordeaux-serif"), { layout: "colonne", color: "bordeaux", font: "serif" });
    assert.equal(parseDesign("colonne-rose-serif"), null);
    assert.equal(parseDesign("n'importe quoi"), null);
  });

  it("retrouve les designs déjà donnés dans les réponses", () => {
    assert.deepEqual(designsIn(["Voilà.\n\n```cv\ndesign: bandeau-petrole-mixte\ntitre: A\n```", "rien", "```cv\ndesign: faux\n```"]), ["bandeau-petrole-mixte"]);
  });

  it("ne redonne jamais un design déjà eu, et change de mise en page et de couleur", () => {
    const used = ["classique-marine-sans", "bandeau-petrole-mixte"];
    for (let i = 0; i < 50; i += 1) {
      const picked = pickDesign(used);
      assert.ok(!used.includes(designId(picked)));
      assert.notEqual(picked.layout, "bandeau");
      assert.notEqual(picked.color, "petrole");
    }
  });

  it("tous les designs donnés : jamais le dernier", () => {
    const all = LAYOUTS.flatMap((l) => Object.keys(COLORS).flatMap((c) => FONTS.map((f) => `${l}-${c}-${f}`)));
    assert.equal(all.length, 120);
    assert.notEqual(designId(pickDesign(all, () => 0.999)), all.at(-1));
  });

  it("lit le design du bloc, et chaque design donne un PDF d'une page", async () => {
    for (const layout of LAYOUTS) {
      const cv = parseCv(`design: ${layout}-prune-serif\n${BLOCK}`)!;
      assert.equal(cv.design.layout, layout);
      const pdf = await PDFDocument.load(await buildCvPdf(cv, CONTACT));
      assert.equal(pdf.getPageCount(), 1, layout);
    }
  });
});

describe("CV : écriture en direct", () => {
  it("montre la rubrique dès son titre et pose le curseur sur ce qui s'écrit", () => {
    const cv = parseCv("design: centre-foret-sans\ntitre: Vendeur\n## Expériences\n- Vendeur | Boutique | 2023\n  - Conseil des cl", { partial: true })!;
    assert.equal(cv.design.layout, "centre");
    assert.equal(cv.tail, "s0e0d0");
    assert.equal(cv.sections[0].entries[0].details[0], "Conseil des cl");
    assert.equal(parseCv("titre: Vendeur\n## Compé", { partial: true })!.sections[0].title, "Compé");
    assert.equal(parseCv("titre: Vendeur\n## Compé", { partial: true })!.tail, "s0");
  });

  it("n'applique le design qu'une fois sa ligne finie (pas de saut de couleur)", () => {
    assert.equal(parseCv("titre: A\ndesign: colonne-bor", { partial: true })!.design.layout, "classique");
    assert.equal(parseCv("design: colonne-bordeaux-sans\ntitre: A", { partial: true })!.design.layout, "colonne");
  });
});

describe("CV : design dans les consignes", () => {
  it("donne le nouveau design, et l'ancien pour une modification", () => {
    const first = buildSystemPrompt(DEFAULT_PERSONALITY, { cvOffer: true, cv: "demande", cvDesign: { fresh: "chrono-brique-mixte" } });
    assert.match(first, /Écris « design: chrono-brique-mixte »/);
    const again = buildSystemPrompt(DEFAULT_PERSONALITY, { cvOffer: true, cv: "en-cours", cvDesign: { fresh: "centre-nuit-serif", previous: "chrono-brique-mixte" } });
    assert.match(again, /garde « design: chrono-brique-mixte »/);
    assert.match(again, /autre offre.*« design: centre-nuit-serif »/);
  });
});
