/**
 * Mesures communes au PDF (pdf.ts) et à la page vue dans la conversation (CvPaper.tsx),
 * en points PDF (A4 = 595 × 842). La page web les reprend à l'échelle de l'écran : ce qu'on
 * voit s'écrire est ce qui sera imprimé.
 */

export const PAGE = { width: 595.28, height: 841.89 } as const;
export const MARGIN = { x: 50, top: 52, bottom: 46 } as const;
export const CONTENT_WIDTH = PAGE.width - 2 * MARGIN.x;

export const INK = "#171a21";
export const SOFT = "#545c6b";
export const RULE = "#d1d8e2";

/** Bandeau de couleur en haut (mise en page « bandeau »). */
export const BAND = { top: 34, bottom: 22, after: 20 } as const;
/** Colonne de couleur à gauche (mise en page « colonne »). */
export const SIDEBAR = { width: 190, padX: 24, gap: 24 } as const;
/** Colonne des dates (mise en page « chrono »). */
export const DATE_COLUMN = 96;

export const SIZE = {
  name: 24,
  title: 13,
  contact: 9.5,
  summary: 10.2,
  section: 10.5,
  head: 10.5,
  place: 9.8,
  dates: 9.5,
  detail: 9.8,
  simple: 9.8,
} as const;

/** Taille la plus petite : en dessous, le CV passe sur deux pages plutôt que de devenir illisible. */
export const MIN_SCALE = 0.8;
/** Peu de texte : tout grandit un peu (jusqu'à 112 %) pour que la page ne paraisse pas vide. */
export const MAX_SCALE = 1.12;
export const SCALE_STEP = 0.04;
