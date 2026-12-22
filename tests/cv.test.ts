import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PDFDocument } from "pdf-lib";
import { cvInProgress, detectCv } from "@/lib/cv/intent";
import { COLORS, designId, designsIn, FONTS, LAYOUTS, parseDesign, pickDesign, rgbOf } from "@/lib/cv/designs";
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
  for (const text of ["Aide-moi à écrire mon CV", "fais moi un cv", "Tu peux me créer un CV pour cette offre ?", "adapte mon cv à l'annonce", "j'ai besoin d'un CV", "refais le C.V. plus court", "Peux-tu rédiger mon curriculum vitae", "je veux que mon cv tu le fais comme ce modèle", "voilà un modèle de CV, je veux le mien pareil", "voici le model de cv que je veux que tu ladapte pour ce poste de vendeur"]) {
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
    assert.equal(bestScale(() => true), 1.12);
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
    assert.deepEqual(parseDesign("colonne-bordeaux-serif"), { layout: "colonne", color: COLORS.bordeaux, font: "serif" });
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
    assert.equal(all.length, LAYOUTS.length * 8 * 3);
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

describe("CV : modèle envoyé en photo", () => {
  it("prend la couleur exacte du modèle, et fonce une couleur trop claire", () => {
    assert.deepEqual(parseDesign("volet-#2a6f97-sans"), { layout: "volet", color: "#2a6f97", font: "sans" });
    assert.equal(designId(parseDesign("sombre-2A6F97-mixte")!), "sombre-#2a6f97-mixte");
    const pastel = parseDesign("bandeau-#a8d8ff-sans")!.color;
    const [r, g, b] = rgbOf(pastel);
    assert.ok(0.2126 * r + 0.7152 * g + 0.0722 * b <= 0.42, pastel);
    assert.deepEqual(designsIn(["```cv\ndesign: volet-#2a6f97-sans\n```"]), ["volet-#2a6f97-sans"]);
  });

  it("explique à Tamilya comment reprendre un modèle (page HTML, bloc cv-html)", () => {
    const prompt = buildSystemPrompt(DEFAULT_PERSONALITY, { cvOffer: true, cv: "demande", cvDesign: { fresh: "chrono-brique-mixte" } });
    assert.match(prompt, /CV D'APRÈS UN MODÈLE \(bloc cv-html\)/);
    assert.match(prompt, /Reproduis le modèle fidèlement/);
    assert.match(prompt, /jamais son contenu \(nom, expériences, phrases\)/);
    assert.match(prompt, /demande-lui de le joindre/);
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

describe("CV : CV joint et métier seul", () => {
  it("un métier suffit, et un fichier joint fait écrire le CV tout de suite", () => {
    const prompt = buildSystemPrompt(DEFAULT_PERSONALITY, { cvOffer: true, cv: "demande", cvAttachment: true, cvDesign: { fresh: "chrono-brique-mixte" } });
    assert.match(prompt, /Un métier suffit comme poste visé/);
    assert.match(prompt, /FICHIER\(S\) JOINT\(S\) : tu les vois/);
    assert.match(prompt, /écris le CV dans cette réponse/);
    assert.doesNotMatch(buildSystemPrompt(DEFAULT_PERSONALITY, { cvOffer: true, cv: "demande" }), /FICHIER\(S\) JOINT\(S\)/);
  });

  it("« refais ce cv pour être boulangère » lance le CV", () => {
    assert.equal(detectCv("refais ce cv pour etre boulangere"), true);
  });
});

describe("CV : rien à recopier dans les consignes", () => {
  // Essai du 2026-12-15 : sans le PDF sous les yeux, Tamilya a rempli le CV avec l'exemple de format.
  it("l'exemple de format n'a que des cases à remplir, et le CV passe après la mémoire", () => {
    const prompt = buildSystemPrompt(DEFAULT_PERSONALITY, {
      cvOffer: true,
      cv: "demande",
      memories: [{ kind: "prenom", content: "Prénom : Mario" }],
    });
    assert.doesNotMatch(prompt, /Carrefour|Mise en rayon|Petite-Terre \|/);
    assert.match(prompt, /<intitulé> \| <employeur, lieu> \| <début – fin>/);
    assert.match(prompt, /UNIQUEMENT dans le bloc cv/);
    assert.ok(prompt.indexOf("POUR CE MESSAGE : la personne veut que tu prépares son CV") > prompt.indexOf("Prénom : Mario"));
  });
});

describe("CV : fichier qu'elle ne voit pas", () => {
  // Essai du 2026-12-15 : « J'ai bien reçu ton fichier » alors que le relais l'avait jeté.
  it("ne prétend jamais avoir lu un fichier dont elle ne voit que le nom", () => {
    assert.match(buildSystemPrompt(DEFAULT_PERSONALITY, { cvOffer: true, cv: "demande" }), /Ne dis jamais que tu l'as reçu ou lu/);
  });
});

describe("CV : retouches à la main", () => {
  const cv = parseCv(BLOCK)!;
  it("remplace les textes retouchés et efface les lignes vidées, sans décaler les clés", async () => {
    const { applyEdits } = await import("@/lib/cv/edits");
    const edited = applyEdits(cv, { text: { title: "Vendeuse", s0e0d0: "", s0e0p: "Carrefour, Pamandzi" }, style: {} });
    assert.equal(edited.title, "Vendeuse");
    assert.equal(edited.sections[0].entries[0].details[0], "");
    assert.equal(edited.sections[0].entries[0].details[1], cv.sections[0].entries[0].details[1]);
    assert.equal(edited.sections[0].entries[0].place, "Carrefour, Pamandzi");
  });
  it("jette les retouches mal formées relues sur l'appareil", async () => {
    const { cleanEdits } = await import("@/lib/cv/edits");
    const clean = cleanEdits({ text: { title: "Ok", bad: 3 }, style: { title: { bold: true, color: "red", size: 9, font: "comic" } } });
    assert.deepEqual(clean.text, { title: "Ok" });
    assert.deepEqual(clean.style.title, { bold: true });
  });
  it("coordonnées retouchées : la ligne tapée remplace celle du compte ; le nom se coupe en prénom et nom", async () => {
    const { contactsOf, splitName } = await import("@/lib/cv/edits");
    assert.deepEqual(contactsOf(CONTACT, cv, { text: { contact: "Mamoudzou · 0639 00 00 00" }, style: {} }), ["Mamoudzou", "0639 00 00 00"]);
    assert.deepEqual(splitName("  Amina  Madi Ali "), { firstName: "Amina", lastName: "Madi Ali" });
  });
  it("le PDF suit les retouches dans toutes les mises en page, sur une page", async () => {
    const style = {
      name: { font: "mono" as const, size: 1.3, italic: true },
      title: { underline: true, color: "#b42318", align: "right" as const },
      s0: { size: 1.4, bold: false },
      s0e0: { font: "serif" as const, bold: true, italic: true },
      s0e0d1: { underline: true, align: "center" as const },
      s2e0: { color: "#1d6fd8", size: 1.5 },
    };
    for (const layout of LAYOUTS) {
      const bytes = await buildCvPdf(cv, CONTACT, { text: { summary: "", s0e0d0: "" }, style, design: { layout, color: "#2a6f97", font: "mixte" } });
      const pdf = await PDFDocument.load(bytes);
      assert.equal(pdf.getPageCount(), 1, layout);
    }
  });
});

describe("CV : jamais une page vide", () => {
  it("développe le vrai quand il y a peu d'informations, sans rien inventer", () => {
    const prompt = buildSystemPrompt(DEFAULT_PERSONALITY, { cvOffer: true, cv: "demande" });
    assert.match(prompt, /Jamais une page vide/);
    assert.match(prompt, /tâches habituelles de ce poste/);
    assert.match(prompt, /Toujours interdit : un employeur, une date, un diplôme/);
  });
});
