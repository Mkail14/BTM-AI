/**
 * Designs des CV : 5 mises en page × 8 couleurs × 3 familles de lettres = 120 designs.
 * Deux CV de la même personne ne se ressemblent jamais (demande de l'utilisateur, 2026-12-15) :
 * le serveur choisit un design qu'elle n'a pas encore eu (pickDesign) et Tamilya l'écrit en
 * première ligne du bloc (« design: colonne-bordeaux-serif »). Elle ne garde l'ancien que pour
 * une modification, ou si la personne redemande le même.
 */

export const LAYOUTS = ["classique", "centre", "bandeau", "colonne", "chrono"] as const;
export type CvLayout = (typeof LAYOUTS)[number];

/** Couleurs sobres, assez foncées pour un texte blanc dessus (bandeau) et pour l'impression. */
export const COLORS = {
  marine: "#1a456b",
  petrole: "#0f5e63",
  bordeaux: "#7a1f2b",
  foret: "#2f5d3a",
  anthracite: "#33383f",
  prune: "#5b2a5e",
  brique: "#9a4a22",
  nuit: "#22305a",
} as const;
export type CvColor = keyof typeof COLORS;

/** sans : Helvetica partout ; mixte : titres en Times, texte en Helvetica ; serif : Times partout. */
export const FONTS = ["sans", "mixte", "serif"] as const;
export type CvFont = (typeof FONTS)[number];

export type CvDesign = { layout: CvLayout; color: CvColor; font: CvFont };

export const DEFAULT_DESIGN: CvDesign = { layout: "classique", color: "marine", font: "sans" };

export const designId = (d: CvDesign) => `${d.layout}-${d.color}-${d.font}`;

/** « colonne-bordeaux-serif » → design ; null si un morceau est inconnu. */
export function parseDesign(value: string): CvDesign | null {
  const [layout, color, font] = value.trim().toLowerCase().split("-");
  if (!(LAYOUTS as readonly string[]).includes(layout)) return null;
  if (!(color in COLORS)) return null;
  if (!(FONTS as readonly string[]).includes(font)) return null;
  return { layout: layout as CvLayout, color: color as CvColor, font: font as CvFont };
}

const ALL = LAYOUTS.flatMap((layout) => (Object.keys(COLORS) as CvColor[]).flatMap((color) => FONTS.map((font) => ({ layout, color, font }))));

/** Designs déjà donnés dans ces réponses de Tamilya (du plus ancien au plus récent). */
export function designsIn(replies: readonly string[]): string[] {
  const found: string[] = [];
  for (const reply of replies) {
    for (const match of reply.matchAll(/```cv\s*\n\s*design\s*:\s*([a-z-]+)/gi)) {
      const design = parseDesign(match[1]);
      if (design) found.push(designId(design));
    }
  }
  return found;
}

/**
 * Nouveau design : jamais un déjà donné ; et si possible, ni la mise en page ni la couleur
 * du dernier CV, pour que le changement se voie au premier coup d'œil.
 */
export function pickDesign(used: readonly string[], random: () => number = Math.random): CvDesign {
  const seen = new Set(used);
  const last = used.length ? parseDesign(used[used.length - 1]) : null;
  const fresh = ALL.filter((d) => !seen.has(designId(d)));
  const pool = fresh.length ? fresh : ALL.filter((d) => designId(d) !== used[used.length - 1]);
  const distinct = last ? pool.filter((d) => d.layout !== last.layout && d.color !== last.color) : pool;
  const choices = distinct.length ? distinct : pool;
  return choices[Math.min(choices.length - 1, Math.floor(random() * choices.length))];
}

/** Couleur « #rrggbb » → [r, g, b] entre 0 et 1. */
export function rgbOf(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Mélange avec du blanc : amount 0 = la couleur, 1 = blanc. */
export function tint(hex: string, amount: number): string {
  const [r, g, b] = rgbOf(hex).map((v) => Math.round((v + (1 - v) * amount) * 255));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}
