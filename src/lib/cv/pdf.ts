import { PDFDocument, type PDFFont, type PDFPage, rgb, type RGB, StandardFonts } from "pdf-lib";
import { COLORS, rgbOf, tint, type CvDesign } from "./designs";
import { contactLine, fullName, isSimpleSection, type CvContact, type CvData, type CvEntry, type CvSection } from "./model";
import { BAND, CONTENT_WIDTH, DATE_COLUMN, INK, MARGIN, MIN_SCALE, PAGE, RULE, SCALE_STEP, SIDEBAR, SIZE, SOFT } from "./theme";

/**
 * CV en PDF A4, fait sur l'appareil, dans le design choisi (designs.ts). Tient sur une page :
 * si le texte déborde, tout rétrécit un peu (jusqu'à 80 %) avant de passer sur une deuxième page.
 * La page vue dans la conversation (CvPaper.tsx) suit les mêmes mesures (theme.ts).
 */

/**
 * Les polices du PDF ne savent écrire que le jeu WinAnsi (latin courant, plus – — • … € ’ “ ”).
 * Le reste perd son accent, ou disparaît.
 */
export function cvText(text: string) {
  return text
    .replace(/[  ]/g, " ")
    .replace(/[^\s\x20-\x7E -ÿŒœŠšŸŽžƒ–—‘’‚“”„†‡•…‰‹›€™]/gu, (c) => c.normalize("NFD").replace(/[^\x20-\x7E]/g, ""))
    .replace(/\s+/g, " ")
    .trim();
}

/** Coupe le texte en lignes qui tiennent dans la largeur, entre deux mots. */
export function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of cvText(text).split(" ").filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (!line || font.widthOfTextAtSize(next, size) <= width) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

type Fonts = { regular: PDFFont; bold: PDFFont; italic: PDFFont; head: PDFFont };
const color = (hex: string): RGB => rgb(...rgbOf(hex));

/** Pages du PDF, créées à la demande avec leur fond (colonne de couleur). En mesure, rien n'est dessiné. */
class Sheet {
  pages: PDFPage[] = [];
  count = 1;
  constructor(
    private pdf: PDFDocument,
    readonly draw: boolean,
    private background: (page: PDFPage) => void,
  ) {}
  page(index: number): PDFPage | null {
    this.count = Math.max(this.count, index + 1);
    if (!this.draw) return null;
    while (this.pages.length <= index) {
      const page = this.pdf.addPage([PAGE.width, PAGE.height]);
      this.background(page);
      this.pages.push(page);
    }
    return this.pages[index];
  }
}

type Line = { size: number; font: PDFFont; color?: RGB; lead?: number; indent?: number; width?: number; align?: "left" | "center" };

/** Une colonne de texte qui descend la page, et passe à la suivante en bas. */
class Column {
  pageIndex = 0;
  constructor(
    readonly sheet: Sheet,
    readonly x: number,
    readonly width: number,
    public y = PAGE.height - MARGIN.top,
  ) {}
  get page() {
    return this.sheet.page(this.pageIndex);
  }
  room(height: number) {
    if (this.y - height >= MARGIN.bottom) return;
    this.pageIndex += 1;
    this.y = PAGE.height - MARGIN.top;
  }
  text(value: string, x: number, size: number, font: PDFFont, ink: RGB = color(INK)) {
    this.page?.drawText(cvText(value), { x, y: this.y, size, font, color: ink });
  }
  rule(from: number, to: number, thickness: number, ink: RGB, y = this.y) {
    this.page?.drawLine({ start: { x: from, y }, end: { x: to, y }, thickness, color: ink });
  }
  /** Paragraphe coupé en lignes ; renvoie la ligne de base de la première ligne (pour une puce). */
  lines(value: string, o: Line): { y: number; page: PDFPage | null } | null {
    const lead = o.lead ?? 1.38;
    const x = this.x + (o.indent ?? 0);
    const width = o.width ?? this.width - (o.indent ?? 0);
    let first: { y: number; page: PDFPage | null } | null = null;
    for (const line of wrap(value, o.font, o.size, width)) {
      this.room(o.size * lead);
      this.y -= o.size;
      const left = o.align === "center" ? x + (width - o.font.widthOfTextAtSize(line, o.size)) / 2 : x;
      this.text(line, left, o.size, o.font, o.color);
      first ??= { y: this.y, page: this.page };
      this.y -= o.size * (o.lead ?? 1.38) - o.size;
    }
    return first;
  }
}

/** Taille qui fait tenir le texte sur une ligne (un mail long dans la colonne). */
function fitSize(text: string, font: PDFFont, size: number, width: number) {
  let fitted = size;
  while (fitted > size * 0.7 && font.widthOfTextAtSize(cvText(text), fitted) > width) fitted -= 0.25;
  return fitted;
}

function layout(pdf: PDFDocument, fonts: Fonts, cv: CvData, contact: CvContact, scale: number, draw: boolean) {
  const s = (n: number) => n * scale;
  const d: CvDesign = cv.design;
  const hex = COLORS[d.color];
  const accent = color(hex);
  const soft = color(SOFT);
  const ink = color(INK);
  const name = cvText(fullName(contact) || "Prénom NOM");
  const contacts = contactLine(contact, cv.extra);
  const simple = cv.sections.filter(isSimpleSection);

  const sheet = new Sheet(pdf, draw, (page) => {
    if (d.layout === "colonne") page.drawRectangle({ x: 0, y: 0, width: SIDEBAR.width, height: PAGE.height, color: color(tint(hex, 0.9)) });
  });
  const main =
    d.layout === "colonne"
      ? new Column(sheet, SIDEBAR.width + SIDEBAR.gap, PAGE.width - MARGIN.x - SIDEBAR.width - SIDEBAR.gap)
      : new Column(sheet, MARGIN.x, CONTENT_WIDTH);
  sheet.page(0);

  // ——— En-tête ———
  if (d.layout === "classique" || d.layout === "chrono") {
    const big = d.layout === "chrono" ? 26 : SIZE.name;
    main.lines(name, { size: s(big), font: fonts.head, lead: 1.15 });
    main.y -= s(6);
    if (cv.title) main.lines(cv.title, { size: s(d.layout === "chrono" ? 12.5 : SIZE.title), font: fonts.regular, color: accent, lead: 1.3 });
    if (contacts.length) {
      main.y -= s(3);
      main.lines(contacts.join("  ·  "), { size: s(SIZE.contact), font: fonts.regular, color: soft });
    }
    main.y -= s(8);
    if (d.layout === "chrono") main.rule(main.x, main.x + main.width, 0.6, ink);
    else main.rule(main.x, main.x + main.width, 1.2, accent);
    main.y -= s(14);
  } else if (d.layout === "centre") {
    main.lines(name, { size: s(SIZE.name), font: fonts.head, lead: 1.15, align: "center" });
    main.y -= s(6);
    if (cv.title) main.lines(cv.title, { size: s(12.5), font: fonts.regular, color: accent, lead: 1.3, align: "center" });
    if (contacts.length) {
      main.y -= s(3);
      main.lines(contacts.join("  ·  "), { size: s(9.3), font: fonts.regular, color: soft, align: "center" });
    }
    main.y -= s(10);
    const middle = main.x + main.width / 2;
    main.rule(middle - s(30), middle + s(30), 1.5, accent);
    main.y -= s(16);
  } else if (d.layout === "bandeau") {
    // Hauteur du bandeau calculée d'abord : il est dessiné sous le texte.
    const nameLines = wrap(name, fonts.head, s(26), main.width).length;
    const titleLines = cv.title ? wrap(cv.title, fonts.regular, s(12.5), main.width).length : 0;
    const contactLines = contacts.length ? wrap(contacts.join("  ·  "), fonts.regular, s(SIZE.contact), main.width).length : 0;
    const height =
      s(BAND.top) +
      nameLines * s(26) * 1.15 +
      (titleLines ? s(6) + titleLines * s(12.5) * 1.3 : 0) +
      (contactLines ? s(6) + contactLines * s(SIZE.contact) * 1.4 : 0) +
      s(BAND.bottom);
    main.page?.drawRectangle({ x: 0, y: PAGE.height - height, width: PAGE.width, height, color: accent });
    main.y = PAGE.height - s(BAND.top);
    main.lines(name, { size: s(26), font: fonts.head, color: rgb(1, 1, 1), lead: 1.15 });
    if (cv.title) {
      main.y -= s(6);
      main.lines(cv.title, { size: s(12.5), font: fonts.regular, color: rgb(1, 1, 1), lead: 1.3 });
    }
    if (contacts.length) {
      main.y -= s(6);
      main.lines(contacts.join("  ·  "), { size: s(SIZE.contact), font: fonts.regular, color: color(tint(hex, 0.72)), lead: 1.4 });
    }
    main.y = PAGE.height - height - s(BAND.after);
  }

  // ——— Colonne de couleur : nom, titre, coordonnées et rubriques courtes ———
  let side: Column | null = null;
  if (d.layout === "colonne") {
    side = new Column(sheet, SIDEBAR.padX, SIDEBAR.width - 2 * SIDEBAR.padX);
    const col = side;
    col.lines(name, { size: s(19), font: fonts.head, color: accent, lead: 1.15 });
    col.y -= s(6);
    if (cv.title) col.lines(cv.title, { size: s(10.5), font: fonts.regular, lead: 1.3 });
    const sideTitle = (title: string) => {
      col.room(s(40));
      col.y -= s(14) + s(9);
      col.text(title.toLocaleUpperCase("fr"), col.x, s(9), fonts.head, accent);
      col.y -= s(4);
      col.rule(col.x, col.x + col.width, 0.6, color(tint(hex, 0.6)));
      col.y -= s(8);
    };
    if (contacts.length) {
      sideTitle("Contact");
      for (const item of contacts) {
        col.lines(item, { size: fitSize(item, fonts.regular, s(8.8), col.width), font: fonts.regular, lead: 1.45 });
      }
    }
    for (const section of simple) {
      sideTitle(section.title);
      for (const entry of section.entries) {
        col.lines(entry.head, { size: s(9), font: fonts.regular, lead: 1.4 });
        col.y -= s(2);
      }
    }
  }

  // ——— Accroche ———
  if (cv.summary) {
    if (d.layout === "centre") main.lines(cv.summary, { size: s(10), font: fonts.italic, lead: 1.45, align: "center" });
    else main.lines(cv.summary, { size: s(SIZE.summary), font: fonts.regular, lead: 1.45 });
    main.y -= s(6);
  }

  // ——— Rubriques ———
  const sectionTitle = (title: string) => {
    const col = main;
    col.room(s(46));
    const upper = cvText(title.toLocaleUpperCase("fr"));
    if (d.layout === "bandeau") {
      col.y -= s(12) + s(12);
      col.page?.drawRectangle({ x: col.x, y: col.y - s(1), width: s(3.2), height: s(12), color: accent });
      col.text(title, col.x + s(10), s(12), fonts.head, ink);
      col.y -= s(9);
      return;
    }
    col.y -= s(d.layout === "centre" ? 12 : 10) + s(SIZE.section);
    if (d.layout === "centre") {
      const width = fonts.head.widthOfTextAtSize(upper, s(SIZE.section));
      const middle = col.x + col.width / 2;
      col.text(upper, middle - width / 2, s(SIZE.section), fonts.head, accent);
      const lineY = col.y + s(SIZE.section) * 0.35;
      col.rule(col.x, middle - width / 2 - s(10), 0.6, color(RULE), lineY);
      col.rule(middle + width / 2 + s(10), col.x + col.width, 0.6, color(RULE), lineY);
      col.y -= s(10);
      return;
    }
    col.text(upper, col.x, s(SIZE.section), fonts.head, d.layout === "chrono" ? ink : accent);
    col.y -= s(5);
    if (d.layout === "colonne") col.rule(col.x, col.x + s(28), 1.5, accent);
    else if (d.layout === "chrono") col.rule(col.x, col.x + col.width, 0.9, accent);
    else col.rule(col.x, col.x + col.width, 0.6, color(RULE));
    col.y -= s(9);
  };

  const bullets = (details: string[], indent: number, mark: "dot" | "square") => {
    for (const detail of details) {
      main.room(s(SIZE.detail) * 1.4);
      const first = main.lines(detail, { size: s(SIZE.detail), font: fonts.regular, lead: 1.4, indent: indent + s(11) });
      if (!first?.page) continue;
      const cy = first.y + s(SIZE.detail) * 0.33;
      if (mark === "square") first.page.drawRectangle({ x: main.x + indent + s(2.2), y: cy - s(1.3), width: s(2.6), height: s(2.6), color: accent });
      else first.page.drawCircle({ x: main.x + indent + s(3.4), y: cy, size: s(1.3), color: soft });
    }
  };

  const entry = (item: CvEntry, index: number) => {
    if (index) main.y -= s(7);
    const size = s(SIZE.head);
    main.room(size * 1.4 + s(24));
    if (d.layout === "chrono") {
      // Dates dans leur colonne à gauche, le reste à droite.
      const top = main.y;
      const page = main.page;
      const dateLines = item.dates ? wrap(item.dates, fonts.regular, s(9.3), s(DATE_COLUMN) - s(10)) : [];
      dateLines.forEach((line, i) => page?.drawText(line, { x: main.x, y: top - size - i * s(9.3) * 1.35, size: s(9.3), font: fonts.regular, color: soft }));
      const indent = s(DATE_COLUMN);
      main.lines(item.head, { size, font: fonts.bold, lead: 1.3, indent });
      if (item.place) main.lines(item.place, { size: s(SIZE.place), font: fonts.italic, color: soft, lead: 1.35, indent });
      if (item.details.length) main.y -= s(2);
      bullets(item.details, indent, "dot");
      if (main.page === page) main.y = Math.min(main.y, top - size - (dateLines.length - 1) * s(9.3) * 1.35 - s(4));
      return;
    }
    if (d.layout === "bandeau") {
      main.lines(item.head, { size, font: fonts.bold, lead: 1.3 });
      const meta = [item.place, item.dates].filter(Boolean).join("  ·  ");
      if (meta) main.lines(meta, { size: s(SIZE.dates), font: fonts.regular, color: accent, lead: 1.4 });
      if (item.details.length) main.y -= s(2);
      bullets(item.details, 0, "square");
      return;
    }
    const dates = item.dates ? cvText(item.dates) : "";
    const datesWidth = dates ? fonts.regular.widthOfTextAtSize(dates, s(SIZE.dates)) + s(12) : 0;
    const first = main.lines(item.head, { size, font: fonts.bold, lead: 1.3, width: main.width - datesWidth });
    if (dates && first?.page) first.page.drawText(dates, { x: main.x + main.width - datesWidth + s(12), y: first.y, size: s(SIZE.dates), font: fonts.regular, color: soft });
    if (item.place) main.lines(item.place, { size: s(SIZE.place), font: fonts.italic, color: soft, lead: 1.35 });
    if (item.details.length) main.y -= s(2);
    bullets(item.details, 0, "dot");
  };

  const simpleList = (section: CvSection) => {
    const size = s(SIZE.simple);
    const heads = section.entries.map((e) => e.head);
    if (d.layout === "centre" || d.layout === "chrono") {
      main.lines(heads.join("  ·  "), { size, font: fonts.regular, lead: 1.5, align: d.layout === "centre" ? "center" : "left", indent: d.layout === "chrono" ? s(DATE_COLUMN) : 0 });
      return;
    }
    if (d.layout === "bandeau") {
      // Étiquettes sur fond clair, à la suite.
      const padX = s(6);
      const height = size + s(7);
      const widths = heads.map((h) => fonts.regular.widthOfTextAtSize(cvText(h), size) + 2 * padX);
      if (widths.some((w) => w > main.width)) {
        main.lines(heads.join("  ·  "), { size, font: fonts.regular, lead: 1.5 });
        return;
      }
      let x = main.x;
      main.room(height + s(5));
      let top = main.y;
      heads.forEach((head, i) => {
        if (x + widths[i] > main.x + main.width) {
          x = main.x;
          main.y = top - height - s(5);
          main.room(height + s(5));
          top = main.y;
        }
        main.page?.drawRectangle({ x, y: top - height, width: widths[i], height, color: color(tint(hex, 0.88)) });
        main.page?.drawText(cvText(head), { x: x + padX, y: top - height + s(4.6), size, font: fonts.regular, color: ink });
        x += widths[i] + s(5);
      });
      main.y = top - height - s(4);
      return;
    }
    // Classique : deux colonnes si chaque élément tient sur une ligne de la colonne.
    const column = (main.width - s(16)) / 2;
    const twoColumns = heads.length >= 3 && heads.every((h) => wrap(h, fonts.regular, size, column - s(10)).length === 1);
    if (!twoColumns) {
      for (const head of heads) {
        main.room(size * 1.5);
        const first = main.lines(head, { size, font: fonts.regular, lead: 1.45, indent: s(10) });
        first?.page?.drawCircle({ x: main.x + s(2.2), y: first.y + size * 0.33, size: s(1.4), color: accent });
      }
      return;
    }
    const half = Math.ceil(heads.length / 2);
    for (let row = 0; row < half; row += 1) {
      main.room(size * 1.5);
      main.y -= size;
      [heads[row], heads[row + half]].forEach((head, i) => {
        if (!head) return;
        const x = main.x + i * (column + s(16));
        main.page?.drawCircle({ x: x + s(2.2), y: main.y + size * 0.33, size: s(1.4), color: accent });
        main.text(head, x + s(10), size, fonts.regular);
      });
      main.y -= size * 0.5;
    }
  };

  for (const section of cv.sections) {
    if (d.layout === "colonne" && isSimpleSection(section)) continue;
    sectionTitle(section.title);
    if (isSimpleSection(section)) simpleList(section);
    else section.entries.forEach(entry);
  }

  return { fits: sheet.count === 1 && main.pageIndex === 0 && (side?.pageIndex ?? 0) === 0 };
}

/** Échelle la plus grande qui tient sur une page, sans descendre sous 80 %. */
export function bestScale(measure: (scale: number) => boolean): number {
  for (let scale = 1; scale > MIN_SCALE; scale = Math.round((scale - SCALE_STEP) * 100) / 100) {
    if (measure(scale)) return scale;
  }
  return MIN_SCALE;
}

async function fontsFor(pdf: PDFDocument, design: CvDesign): Promise<Fonts> {
  const serif = design.font === "serif";
  const [regular, bold, italic] = await Promise.all([
    pdf.embedFont(serif ? StandardFonts.TimesRoman : StandardFonts.Helvetica),
    pdf.embedFont(serif ? StandardFonts.TimesRomanBold : StandardFonts.HelveticaBold),
    pdf.embedFont(serif ? StandardFonts.TimesRomanItalic : StandardFonts.HelveticaOblique),
  ]);
  const head = design.font === "sans" ? bold : await pdf.embedFont(StandardFonts.TimesRomanBold);
  return { regular, bold, italic, head };
}

export async function buildCvPdf(cv: CvData, contact: CvContact): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const fonts = await fontsFor(pdf, cv.design);
  const scale = bestScale((value) => layout(pdf, fonts, cv, contact, value, false).fits);
  layout(pdf, fonts, cv, contact, scale, true);
  const name = fullName(contact);
  pdf.setTitle(name ? `CV de ${cvText(name)}` : "CV");
  pdf.setCreator("Tamilya (BTM AI)");
  pdf.setProducer("BTM AI");
  return pdf.save();
}
