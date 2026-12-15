import { contactLine, type CvContact, type CvData } from "./model";
import type { CvDesign } from "./designs";

/**
 * Retouches faites à la main sur la feuille, avant de télécharger (demande de l'utilisateur,
 * 2026-12-16 : « modifier le CV sur place, couleur, taille, police, italique, tout ce qu'il y a
 * dans Word »). La feuille (CvPaper) et le PDF (pdf.ts) lisent les mêmes retouches : ce qu'on
 * voit est ce qu'on télécharge.
 *
 * Chaque morceau de texte a une clé, la même que celle du curseur d'écriture (model.ts, tail) :
 *   name, title, contact, summary,
 *   s1 (titre de la rubrique 1), s1e0 (intitulé de son premier élément),
 *   s1e0p (lieu), s1e0t (dates), s1e0d2 (troisième mission).
 * Un texte vidé disparaît du CV. Les clés restent celles du CV écrit par Tamilya : supprimer
 * une ligne ne décale pas le style des autres.
 */

/** Famille de lettres d'un morceau : les trois polices que le PDF sait écrire sans rien embarquer. */
export const TEXT_FONTS = ["sans", "serif", "mono"] as const;
export type TextFont = (typeof TEXT_FONTS)[number];

export type CvStyle = {
  font?: TextFont;
  /** Multiplie la taille prévue par le design (1 = taille d'origine). */
  size?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  /** « #rrggbb » */
  color?: string;
  align?: "left" | "center" | "right";
};

export type CvEdits = {
  text: Record<string, string>;
  style: Record<string, CvStyle>;
  /** Modèle, couleur ou police de tout le CV changés à la main. */
  design?: CvDesign;
};

export const NO_EDITS: CvEdits = { text: {}, style: {} };

export const SIZE_STEPS = { min: 0.6, max: 2, step: 0.1 } as const;

const HEX = /^#[0-9a-f]{6}$/i;

/** Retouches relues depuis l'appareil : tout ce qui n'a pas la bonne forme est jeté. */
export function cleanEdits(value: unknown): CvEdits {
  if (!value || typeof value !== "object") return NO_EDITS;
  const raw = value as Partial<CvEdits>;
  const text: Record<string, string> = {};
  for (const [key, v] of Object.entries(raw.text ?? {})) if (typeof v === "string") text[key] = v.slice(0, 300);
  const style: Record<string, CvStyle> = {};
  for (const [key, v] of Object.entries(raw.style ?? {})) {
    if (!v || typeof v !== "object") continue;
    const s: CvStyle = {};
    if (TEXT_FONTS.includes(v.font as TextFont)) s.font = v.font;
    if (typeof v.size === "number" && v.size >= SIZE_STEPS.min && v.size <= SIZE_STEPS.max) s.size = v.size;
    if (typeof v.bold === "boolean") s.bold = v.bold;
    if (typeof v.italic === "boolean") s.italic = v.italic;
    if (typeof v.underline === "boolean") s.underline = v.underline;
    if (typeof v.color === "string" && HEX.test(v.color)) s.color = v.color;
    if (v.align === "left" || v.align === "center" || v.align === "right") s.align = v.align;
    style[key] = s;
  }
  const d = raw.design;
  const design = d && typeof d === "object" && typeof d.layout === "string" && typeof d.color === "string" && HEX.test(d.color) && typeof d.font === "string" ? d : undefined;
  return { text, style, design };
}

/** Le CV avec ses textes retouchés (un texte vidé devient vide : il n'est pas dessiné). */
export function applyEdits(cv: CvData, edits: CvEdits): CvData {
  const t = (key: string, value: string) => edits.text[key] ?? value;
  return {
    ...cv,
    design: edits.design ?? cv.design,
    title: t("title", cv.title),
    summary: t("summary", cv.summary),
    sections: cv.sections.map((section, i) => ({
      title: t(`s${i}`, section.title),
      entries: section.entries.map((e, j) => {
        const k = `s${i}e${j}`;
        return {
          head: t(k, e.head),
          place: t(`${k}p`, e.place ?? "") || undefined,
          dates: t(`${k}t`, e.dates ?? "") || undefined,
          details: e.details.map((d, n) => t(`${k}d${n}`, d)),
        };
      }),
    })),
  };
}

/** La ligne des coordonnées : celle retouchée à la main, sinon ville, téléphone, mail et infos. */
export function contactsOf(contact: CvContact, cv: CvData, edits: CvEdits): string[] {
  const typed = edits.text.contact;
  if (typed === undefined) return contactLine(contact, cv.extra);
  return typed
    .split(/\s*[·•|]\s*/)
    .map((v) => v.trim())
    .filter(Boolean);
}

/** « Amina Madi » tapé sur la feuille : prénom puis nom. */
export function splitName(value: string): Pick<CvContact, "firstName" | "lastName"> {
  const [first = "", ...rest] = value.replace(/\s+/g, " ").trim().split(" ");
  return { firstName: first, lastName: rest.join(" ") };
}
