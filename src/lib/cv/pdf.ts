import { PDFDocument, type PDFFont, type PDFPage, rgb, type RGB, StandardFonts } from "pdf-lib";
import { rgbOf, SIDE_LAYOUTS, tint, type CvDesign } from "./designs";
import { applyEdits, contactsOf, NO_EDITS, type CvEdits, type TextFont } from "./edits";
import { fullName, isSimpleSection, type CvContact, type CvData, type CvEntry, type CvSection } from "./model";
import { BAND, CONTENT_WIDTH, DATE_COLUMN, INK, MARGIN, MAX_SCALE, MIN_SCALE, PAGE, RULE, SCALE_STEP, SIDEBAR, SIZE, SOFT } from "./theme";

/**
 * CV en PDF A4, fait sur l'appareil, dans le design choisi (designs.ts) et avec les retouches
 * faites à la main sur la feuille (edits.ts). Tient sur une page : si le texte déborde, tout
 * rétrécit un peu (jusqu'à 80 %) avant de passer sur une deuxième page ; s'il y a peu de texte,
 * tout grandit un peu (jusqu'à 112 %).
 * La page vue dans la conversation (CvPaper.tsx) suit les mêmes mesures (theme.ts).
 */

/**
 * Les polices du PDF ne savent écrire que le jeu WinAnsi (latin courant, plus – — • … € ’ “ ”).
 * Le reste perd son accent, ou disparaît.
 */
export function cvText(text: string) {
  return text
    .replace(/[  ]/g, " ")
    .replace(/[^\s\x20-\x7E -ÿŒœŠšŸŽžƒ–—‘’‚“”„†‡•…‰‹›€™]/gu, (c) => c.normalize("NFD").replace(/[^\x20-\x7E]/g, ""))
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

/** Les 12 polices standard du PDF : 3 familles × normal, gras, italique, gras italique. */
type FontSet = (family: TextFont, bold?: boolean, italic?: boolean) => PDFFont;
const color = (hex: string): RGB => rgb(...rgbOf(hex));

type Align = "left" | "center" | "right";
/** Allure finale d'un morceau de texte : celle du design, puis les retouches. */
type Look = { size: number; font: PDFFont; color: RGB; underline?: boolean; align?: Align };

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

type Line = Look & { lead?: number; indent?: number; width?: number };
type Run = { text: string; look: Look };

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
  /** Un morceau de texte à x sur la ligne y ; souligné si demandé. */
  draw(value: string, x: number, look: Look, y = this.y, page = this.page) {
    const clean = cvText(value);
    if (!page || !clean) return;
    page.drawText(clean, { x, y, size: look.size, font: look.font, color: look.color });
    if (look.underline) {
      const under = y - look.size * 0.14;
      page.drawLine({
        start: { x, y: under },
        end: { x: x + look.font.widthOfTextAtSize(clean, look.size), y: under },
        thickness: Math.max(0.5, look.size * 0.06),
        color: look.color,
      });
    }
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
      const free = width - o.font.widthOfTextAtSize(line, o.size);
      this.draw(line, o.align === "center" ? x + free / 2 : o.align === "right" ? x + free : x, o);
      first ??= { y: this.y, page: this.page };
      this.y -= o.size * lead - o.size;
    }
    return first;
  }
  /** Plusieurs morceaux d'allures différentes à la suite, coupés entre deux mots. */
  flow(runs: Run[], o: { lead: number; indent?: number; align?: Align }) {
    const x = this.x + (o.indent ?? 0);
    const width = this.width - (o.indent ?? 0);
    type Word = { text: string; look: Look; width: number };
    const words: Word[] = runs.flatMap((run) =>
      cvText(run.text)
        .split(" ")
        .filter(Boolean)
        .map((text) => ({ text, look: run.look, width: run.look.font.widthOfTextAtSize(text, run.look.size) })),
    );
    const space = (w: Word) => w.look.font.widthOfTextAtSize(" ", w.look.size);
    const rows: Word[][] = [];
    let row: Word[] = [];
    let used = 0;
    for (const word of words) {
      const add = (row.length ? space(word) : 0) + word.width;
      if (row.length && used + add > width) {
        rows.push(row);
        row = [word];
        used = word.width;
      } else {
        row.push(word);
        used += add;
      }
    }
    if (row.length) rows.push(row);
    for (const line of rows) {
      const size = Math.max(...line.map((w) => w.look.size));
      this.room(size * o.lead);
      this.y -= size;
      const total = line.reduce((sum, w, i) => sum + w.width + (i ? space(w) : 0), 0);
      let left = o.align === "center" ? x + (width - total) / 2 : o.align === "right" ? x + width - total : x;
      line.forEach((w, i) => {
        if (i) left += space(w);
        this.draw(w.text, left, w.look);
        left += w.width;
      });
      this.y -= size * o.lead - size;
    }
  }
}

/** Taille qui fait tenir le texte sur une ligne (un mail long dans la colonne). */
function fitSize(text: string, font: PDFFont, size: number, width: number) {
  let fitted = size;
  while (fitted > size * 0.7 && font.widthOfTextAtSize(cvText(text), fitted) > width) fitted -= 0.25;
  return fitted;
}

/** Allure prévue par le design, avant les retouches. */
type Base = { size: number; family: TextFont; bold?: boolean; italic?: boolean; color: RGB; align?: Align };

function layout(pdf: PDFDocument, fonts: FontSet, cv: CvData, contact: CvContact, edits: CvEdits, scale: number, draw: boolean) {
  const s = (n: number) => n * scale;
  const d: CvDesign = cv.design;
  const hex = d.color;
  // Colonne de côté : à gauche ou à droite, claire ou foncée (texte blanc).
  const aside = SIDE_LAYOUTS[d.layout];
  const asideX = aside?.side === "right" ? PAGE.width - SIDEBAR.width : 0;
  const white = rgb(1, 1, 1);
  const accent = color(hex);
  const soft = color(SOFT);
  const ink = color(INK);
  const name = cvText(fullName(contact) || "Prénom NOM");
  const contacts = contactsOf(contact, cv, edits);
  const contactText = contacts.join("  ·  ");
  const simple = cv.sections.filter(isSimpleSection);
  const body: TextFont = d.font === "serif" ? "serif" : "sans";
  const headFamily: TextFont = d.font === "sans" ? "sans" : "serif";

  /** L'allure d'un morceau : celle du design (base), changée par ses retouches. */
  const look = (key: string, base: Base): Look => {
    const st = edits.style[key] ?? {};
    return {
      size: base.size * (st.size ?? 1),
      font: fonts(st.font ?? base.family, st.bold ?? base.bold, st.italic ?? base.italic),
      color: st.color ? color(st.color) : base.color,
      underline: st.underline,
      align: st.align ?? base.align,
    };
  };
  const regular = (size: number, more: Partial<Base> = {}): Base => ({ size, family: body, color: ink, ...more });
  const heading = (size: number, more: Partial<Base> = {}): Base => ({ size, family: headFamily, bold: true, color: ink, ...more });

  const sheet = new Sheet(pdf, draw, (page) => {
    if (aside) page.drawRectangle({ x: asideX, y: 0, width: SIDEBAR.width, height: PAGE.height, color: aside.dark ? accent : color(tint(hex, 0.9)) });
  });
  const mainWidth = PAGE.width - MARGIN.x - SIDEBAR.width - SIDEBAR.gap;
  const main = !aside
    ? new Column(sheet, MARGIN.x, CONTENT_WIDTH)
    : new Column(sheet, aside.side === "right" ? MARGIN.x : SIDEBAR.width + SIDEBAR.gap, mainWidth);
  sheet.page(0);

  // ——— En-tête ———
  if (d.layout === "classique" || d.layout === "chrono") {
    const big = d.layout === "chrono" ? 26 : SIZE.name;
    main.lines(name, { ...look("name", heading(s(big))), lead: 1.15 });
    main.y -= s(6);
    if (cv.title) main.lines(cv.title, { ...look("title", regular(s(d.layout === "chrono" ? 12.5 : SIZE.title), { color: accent })), lead: 1.3 });
    if (contacts.length) {
      main.y -= s(3);
      main.lines(contactText, look("contact", regular(s(SIZE.contact), { color: soft })));
    }
    main.y -= s(8);
    if (d.layout === "chrono") main.rule(main.x, main.x + main.width, 0.6, ink);
    else main.rule(main.x, main.x + main.width, 1.2, accent);
    main.y -= s(14);
  } else if (d.layout === "centre") {
    main.lines(name, { ...look("name", heading(s(SIZE.name), { align: "center" })), lead: 1.15 });
    main.y -= s(6);
    if (cv.title) main.lines(cv.title, { ...look("title", regular(s(12.5), { color: accent, align: "center" })), lead: 1.3 });
    if (contacts.length) {
      main.y -= s(3);
      main.lines(contactText, look("contact", regular(s(9.3), { color: soft, align: "center" })));
    }
    main.y -= s(10);
    const middle = main.x + main.width / 2;
    main.rule(middle - s(30), middle + s(30), 1.5, accent);
    main.y -= s(16);
  } else if (d.layout === "bandeau") {
    const nameLook = look("name", heading(s(26), { color: white }));
    const titleLook = look("title", regular(s(12.5), { color: white }));
    const contactLook = look("contact", regular(s(SIZE.contact), { color: color(tint(hex, 0.72)) }));
    // Hauteur du bandeau calculée d'abord : il est dessiné sous le texte.
    const nameLines = wrap(name, nameLook.font, nameLook.size, main.width).length;
    const titleLines = cv.title ? wrap(cv.title, titleLook.font, titleLook.size, main.width).length : 0;
    const contactLines = contacts.length ? wrap(contactText, contactLook.font, contactLook.size, main.width).length : 0;
    const height =
      s(BAND.top) +
      nameLines * nameLook.size * 1.15 +
      (titleLines ? s(6) + titleLines * titleLook.size * 1.3 : 0) +
      (contactLines ? s(6) + contactLines * contactLook.size * 1.4 : 0) +
      s(BAND.bottom);
    main.page?.drawRectangle({ x: 0, y: PAGE.height - height, width: PAGE.width, height, color: accent });
    main.y = PAGE.height - s(BAND.top);
    main.lines(name, { ...nameLook, lead: 1.15 });
    if (cv.title) {
      main.y -= s(6);
      main.lines(cv.title, { ...titleLook, lead: 1.3 });
    }
    if (contacts.length) {
      main.y -= s(6);
      main.lines(contactText, { ...contactLook, lead: 1.4 });
    }
    main.y = PAGE.height - height - s(BAND.after);
  }

  // ——— Colonne de couleur : nom, titre, coordonnées et rubriques courtes ———
  let side: Column | null = null;
  if (aside) {
    side = new Column(sheet, asideX + SIDEBAR.padX, SIDEBAR.width - 2 * SIDEBAR.padX);
    const col = side;
    const sideInk = aside.dark ? white : ink;
    const sideAccent = aside.dark ? white : accent;
    col.lines(name, { ...look("name", heading(s(19), { color: sideAccent })), lead: 1.15 });
    col.y -= s(6);
    if (cv.title) col.lines(cv.title, { ...look("title", regular(s(10.5), { color: aside.dark ? color(tint(hex, 0.75)) : ink })), lead: 1.3 });
    const sideTitle = (title: string, key: string) => {
      col.room(s(40));
      col.y -= s(14) + s(9);
      col.draw(title.toLocaleUpperCase("fr"), col.x, look(key, heading(s(9), { color: sideAccent })));
      col.y -= s(4);
      col.rule(col.x, col.x + col.width, 0.6, color(tint(hex, aside.dark ? 0.4 : 0.6)));
      col.y -= s(8);
    };
    if (contacts.length) {
      sideTitle("Contact", "contact-title");
      for (const item of contacts) {
        const l = look("contact", regular(s(8.8), { color: sideInk }));
        col.lines(item, { ...l, size: fitSize(item, l.font, l.size, col.width), lead: 1.45 });
      }
    }
    for (const section of simple) {
      const i = cv.sections.indexOf(section);
      if (!section.entries.some((e) => e.head)) continue;
      if (section.title) sideTitle(section.title, `s${i}`);
      section.entries.forEach((entry, j) => {
        if (!entry.head) return;
        col.lines(entry.head, { ...look(`s${i}e${j}`, regular(s(9), { color: sideInk })), lead: 1.4 });
        col.y -= s(2);
      });
    }
  }

  // ——— Accroche ———
  if (cv.summary) {
    if (d.layout === "centre") main.lines(cv.summary, { ...look("summary", regular(s(10), { italic: true, align: "center" })), lead: 1.45 });
    else main.lines(cv.summary, { ...look("summary", regular(s(SIZE.summary))), lead: 1.45 });
    main.y -= s(6);
  }

  // ——— Rubriques ———
  const sectionTitle = (title: string, key: string) => {
    const col = main;
    col.room(s(46));
    const upper = title.toLocaleUpperCase("fr");
    if (d.layout === "bandeau") {
      const l = look(key, heading(s(12)));
      col.y -= s(12) + l.size;
      col.page?.drawRectangle({ x: col.x, y: col.y - s(1), width: s(3.2), height: s(12), color: accent });
      col.draw(title, col.x + s(10), l);
      col.y -= s(9);
      return;
    }
    const l = look(key, heading(s(SIZE.section), { color: d.layout === "chrono" ? ink : accent }));
    col.y -= s(d.layout === "centre" ? 12 : 10) + l.size;
    const width = l.font.widthOfTextAtSize(cvText(upper), l.size);
    if (d.layout === "centre") {
      const middle = col.x + col.width / 2;
      col.draw(upper, middle - width / 2, l);
      const lineY = col.y + l.size * 0.35;
      col.rule(col.x, middle - width / 2 - s(10), 0.6, color(RULE), lineY);
      col.rule(middle + width / 2 + s(10), col.x + col.width, 0.6, color(RULE), lineY);
      col.y -= s(10);
      return;
    }
    const free = col.width - width;
    col.draw(upper, col.x + (l.align === "center" ? free / 2 : l.align === "right" ? free : 0), l);
    col.y -= s(5);
    if (aside) col.rule(col.x, col.x + s(28), 1.5, accent);
    else if (d.layout === "chrono") col.rule(col.x, col.x + col.width, 0.9, accent);
    else col.rule(col.x, col.x + col.width, 0.6, color(RULE));
    col.y -= s(9);
  };

  const bullets = (details: string[], key: string, indent: number, mark: "dot" | "square") => {
    details.forEach((detail, n) => {
      if (!detail) return;
      const l = look(`${key}d${n}`, regular(s(SIZE.detail)));
      main.room(l.size * 1.4);
      const first = main.lines(detail, { ...l, lead: 1.4, indent: indent + s(11) });
      if (!first?.page) return;
      const cy = first.y + l.size * 0.33;
      if (mark === "square") first.page.drawRectangle({ x: main.x + indent + s(2.2), y: cy - s(1.3), width: s(2.6), height: s(2.6), color: accent });
      else first.page.drawCircle({ x: main.x + indent + s(3.4), y: cy, size: s(1.3), color: soft });
    });
  };

  const entry = (item: CvEntry, key: string, index: number) => {
    if (index) main.y -= s(7);
    const headLook = look(key, regular(s(SIZE.head), { bold: true }));
    const size = headLook.size;
    main.room(size * 1.4 + s(24));
    const hasDetails = item.details.some(Boolean);
    if (d.layout === "chrono") {
      // Dates dans leur colonne à gauche, le reste à droite.
      const top = main.y;
      const page = main.page;
      const dateLook = look(`${key}t`, regular(s(9.3), { color: soft }));
      const dateLines = item.dates ? wrap(item.dates, dateLook.font, dateLook.size, s(DATE_COLUMN) - s(10)) : [];
      dateLines.forEach((line, i) => main.draw(line, main.x, dateLook, top - size - i * dateLook.size * 1.35, page));
      const indent = s(DATE_COLUMN);
      if (item.head) main.lines(item.head, { ...headLook, lead: 1.3, indent });
      if (item.place) main.lines(item.place, { ...look(`${key}p`, regular(s(SIZE.place), { italic: true, color: soft })), lead: 1.35, indent });
      if (hasDetails) main.y -= s(2);
      bullets(item.details, key, indent, "dot");
      if (main.page === page) main.y = Math.min(main.y, top - size - Math.max(0, dateLines.length - 1) * dateLook.size * 1.35 - s(4));
      return;
    }
    if (d.layout === "bandeau") {
      if (item.head) main.lines(item.head, { ...headLook, lead: 1.3 });
      const metaBase = regular(s(SIZE.dates), { color: accent });
      const meta: Run[] = [];
      if (item.place) meta.push({ text: item.place, look: look(`${key}p`, metaBase) });
      if (item.place && item.dates) meta.push({ text: "·", look: look("", metaBase) });
      if (item.dates) meta.push({ text: item.dates, look: look(`${key}t`, metaBase) });
      if (meta.length) main.flow(meta, { lead: 1.4 });
      if (hasDetails) main.y -= s(2);
      bullets(item.details, key, 0, "square");
      return;
    }
    const dateLook = look(`${key}t`, regular(s(SIZE.dates), { color: soft }));
    const dates = item.dates ? cvText(item.dates) : "";
    const datesWidth = dates ? dateLook.font.widthOfTextAtSize(dates, dateLook.size) + s(12) : 0;
    if (item.head) {
      const first = main.lines(item.head, { ...headLook, lead: 1.3, width: main.width - datesWidth });
      if (dates && first?.page) main.draw(dates, main.x + main.width - datesWidth + s(12), dateLook, first.y, first.page);
    } else if (dates) {
      main.lines(dates, { ...dateLook, lead: 1.3 });
    }
    if (item.place) main.lines(item.place, { ...look(`${key}p`, regular(s(SIZE.place), { italic: true, color: soft })), lead: 1.35 });
    if (hasDetails) main.y -= s(2);
    bullets(item.details, key, 0, "dot");
  };

  const simpleList = (section: CvSection, i: number) => {
    const base = regular(s(SIZE.simple));
    const items: Run[] = section.entries.map((e, j) => ({ text: e.head, look: look(`s${i}e${j}`, base) })).filter((item) => item.text);
    if (!items.length) return;
    const dotted = (list: Run[]) => list.flatMap((item, j) => (j ? [{ text: "·", look: look("", base) }, item] : [item]));
    if (d.layout === "centre" || d.layout === "chrono") {
      main.flow(dotted(items), { lead: 1.5, align: d.layout === "centre" ? "center" : "left", indent: d.layout === "chrono" ? s(DATE_COLUMN) : 0 });
      return;
    }
    if (d.layout === "bandeau") {
      // Étiquettes sur fond clair, à la suite.
      const padX = s(6);
      const height = Math.max(...items.map((item) => item.look.size)) + s(7);
      const widths = items.map((item) => item.look.font.widthOfTextAtSize(cvText(item.text), item.look.size) + 2 * padX);
      if (widths.some((w) => w > main.width)) {
        main.flow(dotted(items), { lead: 1.5 });
        return;
      }
      let x = main.x;
      main.room(height + s(5));
      let top = main.y;
      items.forEach((item, j) => {
        if (x + widths[j] > main.x + main.width) {
          x = main.x;
          main.y = top - height - s(5);
          main.room(height + s(5));
          top = main.y;
        }
        main.page?.drawRectangle({ x, y: top - height, width: widths[j], height, color: color(tint(hex, 0.88)) });
        main.draw(item.text, x + padX, item.look, top - height + s(4.6));
        x += widths[j] + s(5);
      });
      main.y = top - height - s(4);
      return;
    }
    // Classique : deux colonnes si chaque élément tient sur une ligne de la colonne.
    const column = (main.width - s(16)) / 2;
    const twoColumns = items.length >= 3 && items.every((item) => wrap(item.text, item.look.font, item.look.size, column - s(10)).length === 1);
    if (!twoColumns) {
      for (const item of items) {
        main.room(item.look.size * 1.5);
        const first = main.lines(item.text, { ...item.look, lead: 1.45, indent: s(10) });
        first?.page?.drawCircle({ x: main.x + s(2.2), y: first.y + item.look.size * 0.33, size: s(1.4), color: accent });
      }
      return;
    }
    const half = Math.ceil(items.length / 2);
    for (let row = 0; row < half; row += 1) {
      const pair = [items[row], items[row + half]];
      const rowSize = Math.max(...pair.filter(Boolean).map((item) => item.look.size));
      main.room(rowSize * 1.5);
      main.y -= rowSize;
      pair.forEach((item, k) => {
        if (!item) return;
        const x = main.x + k * (column + s(16));
        main.page?.drawCircle({ x: x + s(2.2), y: main.y + item.look.size * 0.33, size: s(1.4), color: accent });
        main.draw(item.text, x + s(10), item.look);
      });
      main.y -= rowSize * 0.5;
    }
  };

  cv.sections.forEach((section, i) => {
    if (aside && isSimpleSection(section)) return;
    const entries = section.entries.map((e, j) => ({ e, j })).filter(({ e }) => e.head || e.place || e.dates || e.details.some(Boolean));
    if (!entries.length) return;
    if (section.title) sectionTitle(section.title, `s${i}`);
    if (isSimpleSection(section)) simpleList(section, i);
    else entries.forEach(({ e, j }, n) => entry(e, `s${i}e${j}`, n));
  });

  return { fits: sheet.count === 1 && main.pageIndex === 0 && (side?.pageIndex ?? 0) === 0 };
}

/** Échelle la plus grande qui tient sur une page : jusqu'à 112 % s'il y a peu de texte, jamais sous 80 %. */
export function bestScale(measure: (scale: number) => boolean): number {
  for (let scale = MAX_SCALE; scale > MIN_SCALE; scale = Math.round((scale - SCALE_STEP) * 100) / 100) {
    if (measure(scale)) return scale;
  }
  return MIN_SCALE;
}

const STANDARD: Record<TextFont, StandardFonts[]> = {
  sans: [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.HelveticaBoldOblique],
  serif: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold, StandardFonts.TimesRomanItalic, StandardFonts.TimesRomanBoldItalic],
  mono: [StandardFonts.Courier, StandardFonts.CourierBold, StandardFonts.CourierOblique, StandardFonts.CourierBoldOblique],
};

async function fontSet(pdf: PDFDocument): Promise<FontSet> {
  const families = Object.keys(STANDARD) as TextFont[];
  const loaded = await Promise.all(families.map((family) => Promise.all(STANDARD[family].map((f) => pdf.embedFont(f)))));
  const table = Object.fromEntries(families.map((family, i) => [family, loaded[i]])) as Record<TextFont, PDFFont[]>;
  return (family, bold = false, italic = false) => table[family][(bold ? 1 : 0) + (italic ? 2 : 0)];
}

export async function buildCvPdf(written: CvData, contact: CvContact, edits: CvEdits = NO_EDITS): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const fonts = await fontSet(pdf);
  const cv = applyEdits(written, edits);
  const scale = bestScale((value) => layout(pdf, fonts, cv, contact, edits, value, false).fits);
  layout(pdf, fonts, cv, contact, edits, scale, true);
  const name = fullName(contact);
  pdf.setTitle(name ? `CV de ${cvText(name)}` : "CV");
  pdf.setCreator("Tamilya (BTM AI)");
  pdf.setProducer("BTM AI");
  return pdf.save();
}
