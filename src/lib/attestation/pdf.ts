import { PDFDocument, PDFFont, PDFPage, rgb, StandardFonts } from "pdf-lib";
import { dateFr, type AttestationFields, type Modele } from "./fields";

/** Reprend le modèle d'attestation à titre gratuit, avec une signature pour chacune des deux personnes. */

const PAGE = { width: 595.28, height: 841.89 };
const LEFT = 44;
const RIGHT = PAGE.width - 44;
const BLACK = rgb(0, 0, 0);
const DOTS = rgb(0.45, 0.45, 0.45);
const SIZE = 10;
const MIN_SIZE = 7;
const SIGNATURE = { width: 235, height: 110 };
const SECOND_COLUMN = PAGE.width / 2 + 16;

/** Les polices du PDF ne connaissent que l'alphabet latin courant : le reste perd son accent, ou disparaît. */
export function pdfText(text: string) {
  return text
    .replace(/[^\s\x20-\x7E -ÿŒœ’]/gu, (c) => c.normalize("NFD").replace(/[^\x20-\x7E]/g, ""))
    .replace(/\s+/g, " ")
    .trim();
}

type Fonts = { regular: PDFFont; bold: PDFFont };

/** « Libellé : valeur » sur une ligne pointillée, comme sur le modèle. */
function field(page: PDFPage, fonts: Fonts, y: number, label: string, value: string, x = LEFT, end = RIGHT) {
  const prefix = label ? `${label} : ` : "";
  page.drawText(prefix, { x, y, size: SIZE, font: fonts.regular, color: BLACK });
  const start = x + fonts.regular.widthOfTextAtSize(prefix, SIZE);
  const text = pdfText(value);
  const room = end - start - 3;
  let size = SIZE;
  while (size > MIN_SIZE && fonts.regular.widthOfTextAtSize(text, size) > room) size -= 0.5;
  page.drawLine({ start: { x: start, y: y - 2 }, end: { x: end, y: y - 2 }, thickness: 0.7, color: DOTS, dashArray: [1, 2] });
  page.drawText(text, { x: start + 3, y, size, font: fonts.regular, color: BLACK });
}

/** Coupe l'adresse sur les deux lignes du modèle, entre deux mots. */
export function splitAddress(font: PDFFont, address: string, width: number): [string, string] {
  const words = pdfText(address).split(" ");
  let first = "";
  while (words.length && font.widthOfTextAtSize(`${first} ${words[0]}`.trim(), SIZE) <= width) {
    first = `${first} ${words.shift()}`.trim();
  }
  return [first, words.join(" ")];
}

function checkbox(page: PDFPage, x: number, y: number, checked: boolean) {
  page.drawRectangle({ x, y: y - 2, width: 11, height: 11, borderColor: BLACK, borderWidth: 0.8 });
  if (!checked) return;
  page.drawLine({ start: { x: x + 2, y }, end: { x: x + 9, y: y + 7 }, thickness: 1.2, color: BLACK });
  page.drawLine({ start: { x: x + 2, y: y + 7 }, end: { x: x + 9, y }, thickness: 1.2, color: BLACK });
}

async function signature(pdf: PDFDocument, page: PDFPage, png: Uint8Array, x: number, top: number) {
  const image = await pdf.embedPng(png);
  const scale = Math.min(SIGNATURE.width / image.width, SIGNATURE.height / image.height, 1);
  const height = image.height * scale;
  page.drawImage(image, { x, y: top - height, width: image.width * scale, height });
}

/** Modèle classique : seule la signature de l'hébergeant figure sur le papier. */
export type AttestationSignatures = { hebergeant: Uint8Array; heberge?: Uint8Array };

/** Sans `signatures` : cases vides, chacun signe à la main sur le papier imprimé. */
export async function buildAttestationPdf(f: AttestationFields, signatures?: AttestationSignatures, modele: Modele = "gratuit") {
  if (modele === "classique") return buildClassiquePdf(f, signatures?.hebergeant);
  const pdf = await PDFDocument.create();
  pdf.setTitle("Attestation d’hébergement à titre gratuit");
  pdf.setLanguage("fr-FR");
  const page = pdf.addPage([PAGE.width, PAGE.height]);
  const fonts = { regular: await pdf.embedFont(StandardFonts.Helvetica), bold: await pdf.embedFont(StandardFonts.HelveticaBold) };

  const title = "A T T E S T A T I O N   D ’ H É B E R G E M E N T";
  const titleWidth = fonts.bold.widthOfTextAtSize(title, 18);
  page.drawText(title, { x: (PAGE.width - titleWidth) / 2, y: 748, size: 18, font: fonts.bold, color: rgb(0, 0.17, 0.45) });

  page.drawText("Je soussigné(e) :", { x: LEFT, y: 693, size: SIZE, font: fonts.bold, color: BLACK });
  field(page, fonts, 676, "Nom", f.hebergeantNom);
  field(page, fonts, 658, "Prénom", f.hebergeantPrenom);
  field(page, fonts, 641, "Né(e) le", dateFr(f.hebergeantNaissanceDate), LEFT, 200);
  field(page, fonts, 641, "à", f.hebergeantNaissanceLieu, 208);

  const addressStart = LEFT + fonts.regular.widthOfTextAtSize("Demeurant : ", SIZE) + 3;
  const [line1, line2] = splitAddress(fonts.regular, f.adresse, RIGHT - addressStart - 3);
  field(page, fonts, 623, "Demeurant", line1);
  field(page, fonts, 606, "", line2);
  field(page, fonts, 589, "Code postal", f.codePostal, LEFT, 180);
  field(page, fonts, 589, "Ville", f.ville, 188);

  page.drawText("Déclare sur l’honneur héberger à titre gratuit à mon domicile ci-dessus mentionné :", {
    x: LEFT,
    y: 535,
    size: SIZE,
    font: fonts.bold,
    color: BLACK,
  });

  checkbox(page, 52, 507, f.civilite === "M.");
  page.drawText("M.", { x: 69, y: 507, size: SIZE, font: fonts.regular, color: BLACK });
  checkbox(page, 107, 507, f.civilite === "Mme");
  page.drawText("Mme", { x: 124, y: 507, size: SIZE, font: fonts.regular, color: BLACK });

  field(page, fonts, 469, "Nom", f.hebergeNom);
  field(page, fonts, 452, "Prénom", f.hebergePrenom);
  field(page, fonts, 434, "Né(e) le", dateFr(f.hebergeNaissanceDate), LEFT, 200);
  field(page, fonts, 434, "à", f.hebergeNaissanceLieu, 208);
  field(page, fonts, 405, "Et ce, depuis", dateFr(f.depuis));

  field(page, fonts, 351, "Fait à", f.faitA, LEFT, 370);
  field(page, fonts, 351, "le", dateFr(f.faitLe), 378);

  page.drawText("Signature de l’hébergeant :", { x: LEFT, y: 297, size: SIZE, font: fonts.bold, color: BLACK });
  page.drawText("Signature de l’hébergé(e) :", { x: SECOND_COLUMN, y: 297, size: SIZE, font: fonts.bold, color: BLACK });
  if (signatures) {
    await signature(pdf, page, signatures.hebergeant, LEFT, 285);
    if (signatures.heberge) await signature(pdf, page, signatures.heberge, SECOND_COLUMN, 285);
  }

  return pdf.save();
}

/** Coupe un texte en lignes qui tiennent dans `width`, entre deux mots. */
function wrap(font: PDFFont, text: string, size: number, width: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of pdfText(text).split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (line && font.widthOfTextAtSize(next, size) > width) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

const ARTICLE_441_1 = [
  "Constitue un faux toute altération frauduleuse de la vérité, de nature à causer un préjudice et accomplie par quelque moyen que ce soit, dans un écrit ou tout autre support d’expression de la pensée qui a pour objet ou qui peut avoir pour effet d’établir la preuve d’un droit ou d’un fait ayant des conséquences juridiques.",
  "Le faux et l’usage de faux sont punis de trois ans d’emprisonnement et de 45 000 euros d’amende.",
];

/**
 * Modèle classique : titre encadré, libellés en gras suivis de pointillés, civilité
 * à rayer, pièces à joindre et article 441-1 du Code pénal en bas de page.
 */
async function buildClassiquePdf(f: AttestationFields, hebergeantSignature?: Uint8Array) {
  const pdf = await PDFDocument.create();
  pdf.setTitle("Attestation d’hébergement");
  pdf.setLanguage("fr-FR");
  const page = pdf.addPage([PAGE.width, PAGE.height]);
  const serif = { regular: await pdf.embedFont(StandardFonts.TimesRoman), bold: await pdf.embedFont(StandardFonts.TimesRomanBold) };
  const sans = await pdf.embedFont(StandardFonts.Helvetica);
  const sansBold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const left = 70;
  const right = PAGE.width - 70;
  const size = 11.5;

  /** « Nom........ » : libellé en gras, pointillés jusqu'à `end`, valeur posée dessus. */
  const line = (y: number, label: string, value: string, x = left, end = right) => {
    const start = label ? x + serif.bold.widthOfTextAtSize(label, size) + 4 : x;
    if (label) page.drawText(label, { x, y, size, font: serif.bold, color: BLACK });
    page.drawLine({ start: { x: start, y: y - 1 }, end: { x: end, y: y - 1 }, thickness: 0.8, color: DOTS, dashArray: [0.8, 2.2] });
    const text = pdfText(value);
    let s = size;
    while (s > MIN_SIZE && serif.regular.widthOfTextAtSize(text, s) > end - start - 6) s -= 0.5;
    if (text) page.drawText(text, { x: start + 4, y: y + 1, size: s, font: serif.regular, color: BLACK });
  };

  // Titre dans un cadre épais.
  page.drawRectangle({ x: 85, y: 732, width: PAGE.width - 170, height: 58, borderColor: BLACK, borderWidth: 3 });
  const title = "ATTESTATION D’HÉBERGEMENT";
  page.drawText(title, { x: (PAGE.width - serif.bold.widthOfTextAtSize(title, 22)) / 2, y: 753, size: 22, font: serif.bold, color: BLACK });

  page.drawText("Je soussigné(e),", { x: left, y: 690, size, font: serif.bold, color: BLACK });
  line(662, "Nom", f.hebergeantNom, left, 420);
  line(634, "Prénom", f.hebergeantPrenom, left, 420);
  line(606, "né(e) le", dateFr(f.hebergeantNaissanceDate), left, 285);
  line(606, "à", f.hebergeantNaissanceLieu, 293);

  page.drawText("demeurant", { x: left, y: 578, size, font: serif.bold, color: BLACK });
  const [address1, address2] = splitAddress(serif.regular, f.adresse, right - left - 10);
  line(552, "", address1);
  line(526, "", address2);
  line(500, "", `${f.codePostal} ${f.ville}`);

  page.drawText("certifie sur l’honneur héberger à mon domicile ci-dessus mentionné :", { x: left, y: 462, size: 12.5, font: serif.bold, color: BLACK });

  // « Mme, Melle, M (*) » : les mentions inutiles sont rayées.
  const civilites: [string, string][] = [["Mme", "Mme"], ["Melle", "Mlle"], ["M", "M."]];
  let x = left;
  for (const [i, [printed, value]] of civilites.entries()) {
    page.drawText(printed, { x, y: 434, size, font: serif.bold, color: BLACK });
    const width = serif.bold.widthOfTextAtSize(printed, size);
    if (f.civilite && f.civilite !== value) page.drawLine({ start: { x: x - 1, y: 438 }, end: { x: x + width + 1, y: 438 }, thickness: 1.2, color: BLACK });
    x += width;
    const sep = i < civilites.length - 1 ? ", " : " (*)";
    page.drawText(sep, { x, y: 434, size, font: serif.bold, color: BLACK });
    x += serif.bold.widthOfTextAtSize(sep, size);
  }

  line(406, "Nom", f.hebergeNom, left, 420);
  line(378, "Prénom", f.hebergePrenom, left, 420);
  line(350, "né(e) le", dateFr(f.hebergeNaissanceDate), left, 285);
  line(350, "à", f.hebergeNaissanceLieu, 293);
  line(322, "de nationalité", f.hebergeNationalite);

  line(282, "Fait à", f.faitA, left, 330);
  line(282, "le", dateFr(f.faitLe), 338, 470);

  page.drawText("Signature", { x: left, y: 254, size, font: serif.bold, color: BLACK });
  if (hebergeantSignature) await signature(pdf, page, hebergeantSignature, left, 246);

  page.drawText("(*) Rayer la mention inutile", { x: left, y: 140, size: 10.5, font: serif.regular, color: BLACK });

  // « JOINDRE » souligné, puis la liste des pièces.
  const joindre = "JOINDRE";
  page.drawText(joindre, { x: left, y: 116, size, font: serif.bold, color: BLACK });
  const joindreWidth = serif.bold.widthOfTextAtSize(joindre, size);
  page.drawLine({ start: { x: left, y: 114 }, end: { x: left + joindreWidth, y: 114 }, thickness: 0.9, color: BLACK });
  const pieces = wrap(
    serif.regular,
    ": la photocopie de la carte nationale d’identité ou la carte de séjour, ainsi que la dernière facture d’électricité ou quittance de loyer.",
    10.5,
    right - left - joindreWidth - 4,
  );
  pieces.forEach((text, i) =>
    page.drawText(text, { x: i === 0 ? left + joindreWidth + 4 : left, y: 116 - i * 12, size: 10.5, font: serif.regular, color: BLACK }),
  );

  // Article 441-1 du Code pénal, encadré.
  const boxTop = 84;
  const lines = ARTICLE_441_1.flatMap((p) => wrap(sans, p, 7.5, right - left - 24).map((text, j) => ({ text, indent: j === 0 ? 10 : 0 })));
  const boxHeight = 20 + lines.length * 9;
  page.drawRectangle({ x: left - 6, y: boxTop - boxHeight, width: right - left + 12, height: boxHeight, borderColor: BLACK, borderWidth: 1 });
  const heading = "Article 441-1";
  page.drawText(heading, { x: (PAGE.width - sansBold.widthOfTextAtSize(heading, 8.5)) / 2, y: boxTop - 12, size: 8.5, font: sansBold, color: BLACK });
  lines.forEach(({ text, indent }, i) => page.drawText(text, { x: left + 4 + indent, y: boxTop - 23 - i * 9, size: 7.5, font: sans, color: BLACK }));

  return pdf.save();
}

export const attestationFileName = (f: AttestationFields) => {
  const name = pdfText(f.hebergeNom)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `attestation-hebergement${name ? `-${name}` : ""}.pdf`;
};
