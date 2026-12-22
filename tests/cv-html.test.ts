import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { blockIn, cleanCss, cleanHtml, CV_HTML_BLOCK, cvShell, fillFields, parseCvHtml, unfillFields, withoutEmpty } from "@/lib/cv/html";
import { cvInProgress } from "@/lib/cv/intent";
import { EMPTY_CONTACT } from "@/lib/cv/model";
import { separateCardBlocks } from "@/lib/chat/block-fence";
import { carriedFiles, CHAT_ATTACHMENTS_MAX_TOTAL_BYTES, earlierThatFit, filesOf, labelNames, PREVIEW_SUFFIX, withEarlierFiles, withSentFile } from "@/lib/chat/attachment";
import { chatRequestSchema } from "@/lib/chat/validation";
import { buildSystemPrompt } from "@/lib/ai/system-prompt";
import { DEFAULT_PERSONALITY } from "@/lib/ai/personalities";

const CONTACT = { firstName: "Amina", lastName: "Madi", phone: "0639 00 00 00", email: "amina@example.com", city: "Koungou" };

const BLOCK = [
  "titre: Vendeuse en boulangerie",
  "<style>",
  ":root { --main: #2a6f97 }",
  "body { font-family: Georgia, serif }",
  ".cv { display: grid; grid-template-columns: 260px 1fr; min-height: 1123px }",
  ".photo { width: 120px; height: 120px; border-radius: 50%; overflow: hidden }",
  "</style>",
  '<div class="cv"><aside><div class="photo">{{photo}}</div><h1>{{prenom}} {{nom}}</h1><p>☎ {{telephone}}</p></aside>',
  "<main><h2>Expériences</h2><p>Vendeuse | Boulangerie, Mamoudzou | 2023</p></main></div>",
].join("\n");

describe("CV HTML : lecture du bloc", () => {
  it("lit le titre, le style et la page", () => {
    const cv = parseCvHtml(BLOCK);
    assert.ok(cv);
    assert.equal(cv.title, "Vendeuse en boulangerie");
    assert.match(cv.body, /^<div class="cv">/);
    assert.doesNotMatch(cv.body, /<style/);
  });

  it("fait de body et :root la feuille du CV", () => {
    const { css } = parseCvHtml(BLOCK)!;
    assert.match(css, /\.cv-root \{ --main/);
    assert.match(css, /\.cv-body \{ font-family/);
    assert.match(css, /\.cv \{ display: grid/);
  });

  it("ne garde que le corps d'une page complète", () => {
    const cv = parseCvHtml("titre: X\n<!DOCTYPE html><html><head><title>t</title><style>p{color:red}</style></head><body><p>ok</p></body></html>");
    assert.equal(cv?.body, "<p>ok</p>");
    assert.match(cv!.css, /p\{color:red\}/);
  });

  it("pendant l'écriture : rien tant que le style s'écrit, et jamais de balise coupée", () => {
    assert.equal(parseCvHtml("titre: Vendeuse\n<style>.cv{color:", { partial: true })?.body, "");
    const cut = parseCvHtml("titre: V\n<style>p{}</style><div><p>Bonj</p><span cla", { partial: true });
    assert.equal(cut?.body, "<div><p>Bonj</p>");
    assert.equal(parseCvHtml("tit", { partial: true }), null);
  });

  it("trouve le bloc dans la réponse entière, fini ou non", () => {
    assert.deepEqual(blockIn("Voilà.\n```cv-html\ntitre: X\n<p>a</p>\n```\nBonne chance", CV_HTML_BLOCK), { text: "titre: X\n<p>a</p>\n", closed: true });
    assert.deepEqual(blockIn("Voilà.\n```cv-html\ntitre: X\n<p>", CV_HTML_BLOCK), { text: "titre: X\n<p>", closed: false });
    assert.equal(blockIn("```cv\ntitre: X\n```", CV_HTML_BLOCK), null);
  });
});

describe("CV HTML : rien ne s'exécute, rien ne vient d'internet", () => {
  it("retire scripts, cadres, formulaires et gestionnaires d'événements", () => {
    const html = cleanHtml('<p onclick="alert(1)">a</p><script>alert(2)</script><iframe src="https://x"></iframe><form action="https://x"><input name="q"><button>Go</button></form><img src=x onerror=alert(3)>');
    assert.doesNotMatch(html, /script|iframe|onclick|onerror|<form|<input|<button|alert\(2\)/i);
    assert.match(html, /<p>a<\/p>/);
  });

  it("retire les liens et images venus d'internet, garde les images de la page et les ancres", () => {
    const html = cleanHtml('<a href="https://pirate.example">x</a><a href="javascript:alert(1)">y</a><a href="#exp">z</a><img src="https://pistage.example/p.gif"><img src="data:image/png;base64,AAAA"><img src="data:image/svg+xml;base64,PHN2Zz4=">');
    assert.doesNotMatch(html, /pirate|pistage|javascript|svg\+xml/);
    assert.match(html, /href="#exp"/);
    assert.match(html, /data:image\/png/);
  });

  it("nettoie le CSS : pas d'@import, de police ou d'image téléchargée", () => {
    const css = cleanCss("@import url(https://x/y.css); @font-face { font-family: X; src: url(https://x/f.woff) } .a { background: url('https://x/i.png') } .b { fill: url(#grad); background: url(data:image/png;base64,AA) }");
    assert.doesNotMatch(css, /@import|@font-face|https:/);
    assert.match(css, /url\(#grad\)/);
    assert.match(css, /data:image\/png/);
  });

  it("nettoie aussi le style écrit dans les balises", () => {
    assert.doesNotMatch(cleanHtml('<div style="background:url(https://x/i.png)">a</div>'), /https/);
  });

  it("la page vide interdit les scripts et tout chargement extérieur (CSP)", () => {
    assert.match(cvShell(), /Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:/);
  });
});

describe("CV HTML : coordonnées et photo remplies sur l'appareil", () => {
  it("remplit les cases, nom en majuscules, non modifiables sur la feuille", () => {
    const html = fillFields("<h1>{{prenom}} {{nom}}</h1><p>{{ email }}</p>", CONTACT, null);
    assert.match(html, /<span data-cv-field="prenom" contenteditable="false">Amina<\/span>/);
    assert.match(html, />MADI</);
    assert.match(html, />amina@example.com</);
  });

  it("une case vide montre son nom en pâle, retiré du PDF", () => {
    const html = fillFields("<p>{{telephone}}</p>", EMPTY_CONTACT, null);
    assert.match(html, /class="cv-empty">Téléphone/);
    assert.equal(withoutEmpty(html), "<p></p>");
  });

  it("pose la photo, dans le texte comme dans un attribut", () => {
    const photo = "data:image/jpeg;base64,AAAA";
    assert.match(fillFields('<div class="photo">{{photo}}</div>', CONTACT, photo), /<img data-cv-field="photo" src="data:image\/jpeg;base64,AAAA"/);
    assert.match(fillFields('<img src="{{photo}}" alt="{{prenom}}">', CONTACT, photo), /src="data:image\/jpeg;base64,AAAA" alt="Amina"/);
    assert.match(fillFields('<div class="photo">{{photo}}</div>', CONTACT, null), /cv-photo-empty/);
  });

  it("échappe ce qui est tapé (pas de HTML glissé dans le nom)", () => {
    assert.match(fillFields("<h1>{{prenom}}</h1>", { ...CONTACT, firstName: "<img src=x onerror=alert(1)>" }, null), /&lt;img/);
  });

  it("les retouches gardent les cases : de nouvelles coordonnées s'y mettent encore", () => {
    const filled = fillFields('<h1>{{prenom}} {{nom}}</h1><div class="photo">{{photo}}</div><p>{{ville}}</p>', CONTACT, "data:image/jpeg;base64,AAAA");
    assert.equal(unfillFields(filled.replace("<p>", "<p>Corrigé ")), '<h1>{{prenom}} {{nom}}</h1><div class="photo">{{photo}}</div><p>Corrigé {{ville}}</p>');
  });
});

describe("CV HTML : dans la conversation", () => {
  it("le CV en cours est reconnu avec un bloc cv-html", () => {
    assert.equal(cvInProgress([{ role: "assistant", content: "Voilà.\n\n```cv-html\ntitre: Vendeuse\n<p>a</p>\n```" }]), true);
  });

  it("le bloc collé à la phrase est remis sur ses lignes sans le confondre avec ```cv", () => {
    assert.equal(separateCardBlocks("Voilà ```cv-html\ntitre: X", ["cv", "cv-html"]), "Voilà\n\n```cv-html\ntitre: X");
  });

  it("les consignes du CV expliquent le bloc cv-html, sans interdire photo, icônes ni jauges", () => {
    const prompt = buildSystemPrompt(DEFAULT_PERSONALITY, { cvOffer: true, cv: "demande", cvDesign: { fresh: "classique-marine-sans" }, cvAttachment: true });
    assert.match(prompt, /```cv-html/);
    assert.match(prompt, /\{\{photo\}\}/);
    assert.match(prompt, /Reproduis le modèle fidèlement/);
    assert.doesNotMatch(prompt, /Pas de photo d'identité ni d'icônes/);
    assert.doesNotMatch(prompt, /tu ne les reverras plus/);
  });
});

describe("Fichiers joints : renvoyés aux messages suivants, PDF avec sa première page en image", () => {
  const file = (name: string, kb: number) => ({ name, mimeType: "image/jpeg" as const, data: "A".repeat(Math.ceil((kb * 1024) / 3) * 4) });

  it("l'image de la première page part avec son PDF, sans étiquette à elle", () => {
    const pdf = { name: "modele.pdf", mimeType: "application/pdf" as const, data: "AAAA" };
    const preview = { ...file(`modele.pdf${PREVIEW_SUFFIX}`, 1) };
    const sent = { name: "modele.pdf", attachment: pdf, unreadable: null, preview };
    assert.deepEqual(filesOf(sent).map((f) => f.name), ["modele.pdf", `modele.pdf${PREVIEW_SUFFIX}`]);
    assert.deepEqual(labelNames(filesOf(sent)), ["modele.pdf"]);
  });

  it("l'image de page est laissée s'il ne reste pas de place", () => {
    const big = file("gros.jpg", 5 * 1024);
    const pdf = { name: "modele.pdf", attachment: file("modele.pdf", 512), unreadable: null, preview: file("p", 1024) };
    const list = withSentFile([{ name: "gros.jpg", attachment: big, unreadable: null }], pdf);
    assert.equal(list[1].preview, null);
    assert.ok(list[1].attachment);
  });

  it("les fichiers d'avant sont marqués « envoyé plus tôt »", () => {
    const { attachments } = withEarlierFiles([file("cv.jpg", 1)], [file("modele.jpg", 1)]);
    assert.deepEqual(attachments?.map((f) => f.name), ["cv.jpg", "envoyé plus tôt : modele.jpg"]);
    assert.deepEqual(withEarlierFiles(undefined, undefined), {});
  });

  it("garde les plus récents quand tout ne tient pas", () => {
    const old = file("ancien.jpg", 4 * 1024);
    const now = file("nouveau.jpg", 3 * 1024);
    assert.deepEqual(carriedFiles([old], [now]).map((f) => f.name), ["nouveau.jpg"]);
    assert.deepEqual(carriedFiles([file("a.jpg", 1)], [file("b.jpg", 1)]).map((f) => f.name), ["a.jpg", "b.jpg"]);
    assert.deepEqual(earlierThatFit([old], [now]), []);
    assert.equal(earlierThatFit([file("a.jpg", 1)], [now]).length, 1);
  });

  it("le serveur accepte les fichiers renvoyés, dans le même poids total", () => {
    assert.equal(chatRequestSchema.safeParse({ message: "plus court", earlierAttachments: [file("modele.jpg", 10)] }).success, true);
    const half = file("x.jpg", CHAT_ATTACHMENTS_MAX_TOTAL_BYTES / 1024 / 2 + 10);
    assert.equal(chatRequestSchema.safeParse({ message: "ok", attachments: [half], earlierAttachments: [half] }).success, false);
  });
});

describe("Fichiers gardés avec la conversation", () => {
  it("le vrai nom du fichier se retrouve depuis le stockage", async () => {
    const { originalName, refersToFiles, storedName } = await import("@/server/services/chat/files-store");
    const stored = storedName("CV Chargé_de_projet.pdf", 1766449000000, 0);
    assert.match(stored, /^\d{14}-0\.[A-Za-z0-9_-]+$/);
    assert.equal(originalName(stored), "CV Chargé_de_projet.pdf");
    assert.equal(originalName("../../etc"), null);
    assert.equal(refersToFiles("refais le avec les infos du premier cv jsute change le poste souhaiter"), true);
    assert.equal(refersToFiles("il fait beau ?"), false);
  });
});

describe("Son CV adapté au poste, présentation gardée (essai du 2026-12-23)", () => {
  it("reconnaît une présentation à recopier et un fichier de CV", async () => {
    const { looksLikeCv, wantsCvModel } = await import("@/lib/cv/intent");
    assert.equal(wantsCvModel("voici le model de cv que je veux que tu ladapte pour ce poste de vendeur"), true);
    assert.equal(wantsCvModel("garde ma présentation"), true);
    assert.equal(wantsCvModel("fais moi un cv de vendeur"), false);
    assert.equal(looksLikeCv("CV Chargé_de_projet.pdf"), true);
    assert.equal(looksLikeCv("envoyé plus tôt : mon-curriculum.png"), true);
    assert.equal(looksLikeCv("unnamed.png"), false);
    assert.equal(looksLikeCv("recrutement.png"), false);
  });

  it("impose le bloc cv-html, sans proposer le bloc cv, et recopie les faits", () => {
    const prompt = buildSystemPrompt(DEFAULT_PERSONALITY, { cvOffer: true, cv: "demande", cvAttachment: true, cvCopy: true, cvDesign: { fresh: "classique-marine-sans" } });
    assert.match(prompt, /bloc cv-html obligatoire/);
    assert.doesNotMatch(prompt, /```cv\ndesign/);
    assert.match(prompt, /Recopie mot pour mot les faits de son CV/);
    assert.match(prompt, /garde toutes ses expériences \(intérim/);
    assert.match(prompt, /une OFFRE d'emploi/);
    assert.match(prompt, /« Modèle » dans son message peut désigner son propre CV/);
  });

  it("sans rien à recopier, le CV classique reste proposé", () => {
    const prompt = buildSystemPrompt(DEFAULT_PERSONALITY, { cvOffer: true, cv: "demande", cvDesign: { fresh: "classique-marine-sans" } });
    assert.match(prompt, /```cv\ndesign/);
    assert.doesNotMatch(prompt, /bloc cv-html obligatoire/);
  });

  it("un fichier gardé plus de 10 jours est trop vieux", async () => {
    const { expired, storedName } = await import("@/server/services/chat/files-store");
    const now = 1_800_000_000_000;
    assert.equal(expired(storedName("cv.pdf", now - 9 * 86_400_000, 0), now), false);
    assert.equal(expired(storedName("cv.pdf", now - 11 * 86_400_000, 0), now), true);
    assert.equal(expired("autre-chose.pdf", now), true);
  });
});

describe("CV HTML : la feuille toujours remplie", () => {
  it("agrandit une page à moitié vide, réduit une page qui déborde, laisse une page pleine", async () => {
    const { fitScale, FIT_MAX, FIT_MIN } = await import("@/lib/cv/html");
    // Page de 600 px à l'échelle 1 ; plus étroite quand on agrandit, elle s'allonge plus vite que z.
    const half = (z: number) => 600 * z * z;
    const z = fitScale(half);
    assert.ok(z > 1.3 && z <= FIT_MAX && half(z) <= 1123);
    const long = (z: number) => 1300 * z;
    assert.ok(Math.abs(long(fitScale(long)) - 1123) < 10);
    assert.equal(fitScale((z) => 3000 * z), FIT_MIN);
    assert.equal(fitScale(() => 1100), 1);
    assert.equal(fitScale((z) => 200 * z), FIT_MAX);
  });
});

it("remet dans un bloc un CV écrit sans accents graves", async () => {
  const { fenceCvHtml, blockIn, CV_HTML_BLOCK } = await import("@/lib/cv/html");
  const raw = "Voici ton CV.\n\n[bloc cv-html]\ncv-html\ntitre: Vendeur\n<style>.cv{color:#123}</style>\n<div class=\"cv\"><p>Hôte de caisse</p></div>\n[/bloc cv-html]\n\nBonne chance !";
  const fenced = fenceCvHtml(raw);
  assert.ok(fenced.startsWith("Voici ton CV."));
  assert.ok(fenced.includes("```cv-html\ntitre: Vendeur\n<style>"));
  assert.ok(fenced.includes("</div>\n```"));
  assert.ok(!fenced.includes("[bloc") && !fenced.includes("[/bloc"));
  assert.ok(fenced.trimEnd().endsWith("Bonne chance !"));
  assert.ok(blockIn(fenced, CV_HTML_BLOCK));
  assert.equal(fenceCvHtml(fenced), fenced);
  assert.equal(fenceCvHtml("Bonjour"), "Bonjour");
});
