import { DEFAULT_DESIGN, parseDesign, type CvDesign } from "./designs";

/**
 * Contenu d'un CV, écrit par Tamilya dans le bloc ```cv``` :
 *
 *   design: colonne-bordeaux-serif
 *   titre: Employé libre-service
 *   accroche: Deux ans en grande surface à Petite-Terre…
 *   infos: Permis B · Véhicule personnel
 *   ## Expériences professionnelles
 *   - Employé libre-service | Carrefour Market, Petite-Terre | 2022 – 2024
 *     - Mise en rayon et rotation des produits frais
 *   ## Compétences
 *   - Accueil et conseil des clients
 *
 * Format en lignes plutôt qu'en JSON : il se lit même à moitié écrit (le CV se dessine en
 * direct pendant que Tamilya écrit), et Gemini s'y trompe moins.
 * Le nom, le téléphone, le mail et la ville ne sont jamais dans le bloc : ils sont remplis
 * sur l'appareil (CvCard) et ne passent pas par Gemini.
 */

export type CvEntry = { head: string; place?: string; dates?: string; details: string[] };
export type CvSection = { title: string; entries: CvEntry[] };
export type CvData = {
  design: CvDesign;
  title: string;
  summary: string;
  extra: string;
  sections: CvSection[];
  /**
   * Pendant l'écriture : ce que Tamilya est en train d'écrire, pour y poser le curseur.
   * « title », « summary », « extra », « s1 » (titre de la rubrique 1), « s1e0 » (son premier
   * élément), « s1e0d2 » (troisième mission de cet élément).
   */
  tail?: string;
};

/** Coordonnées remplies sur l'appareil. */
export type CvContact = { firstName: string; lastName: string; phone: string; email: string; city: string };

export const EMPTY_CONTACT: CvContact = { firstName: "", lastName: "", phone: "", email: "", city: "" };

const LIMITS = { sections: 8, entries: 10, details: 6, text: 300 } as const;

const clean = (value: string) =>
  value
    .replace(/\*\*|__/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, LIMITS.text);

function entryOf(text: string): CvEntry {
  const [head = "", place, dates] = text.split(/\s*\|\s*/).map(clean);
  return { head, place: place || undefined, dates: dates || undefined, details: [] };
}

/**
 * Lit le bloc. Null tant qu'il n'y a ni titre ni rubrique.
 * partial : le bloc s'écrit encore. Les rubriques sans élément restent (leur titre apparaît
 * dès qu'il s'écrit), et le design n'est lu qu'une fois sa ligne finie (pas de saut de couleur).
 */
export function parseCv(block: string, { partial = false }: { partial?: boolean } = {}): CvData | null {
  const data: CvData = { design: DEFAULT_DESIGN, title: "", summary: "", extra: "", sections: [] };
  let section: CvSection | null = null;
  const lines = block.replace(/\r/g, "").split("\n");
  const unfinished = partial && !block.endsWith("\n") ? lines.length - 1 : -1;

  lines.forEach((raw, index) => {
    if (!raw.trim()) return;
    const indent = raw.length - raw.trimStart().length;
    const line = raw.trim();

    const heading = /^#{1,4}\s*(.*)$/.exec(line);
    if (heading) {
      // Rubrique de trop : ignorée, avec tout ce qu'elle contient.
      if (data.sections.length >= LIMITS.sections) {
        section = null;
        data.tail = undefined;
        return;
      }
      section = { title: clean(heading[1]), entries: [] };
      data.sections.push(section);
      data.tail = `s${data.sections.length - 1}`;
      return;
    }

    const field = !section && /^(design|titre|accroche|infos?)\s*:\s*(.*)$/i.exec(line);
    if (field) {
      const key = field[1].toLowerCase();
      if (key === "design") {
        if (index !== unfinished) data.design = parseDesign(field[2]) ?? DEFAULT_DESIGN;
        return;
      }
      if (key === "titre") data.title = clean(field[2]);
      else if (key === "accroche") data.summary = clean(field[2]);
      else data.extra = clean(field[2]);
      data.tail = key === "titre" ? "title" : key === "accroche" ? "summary" : "extra";
      return;
    }
    if (!section) return;

    const bullet = /^(?:[-*•]|\d+[.)])(?:\s+(.*))?$/.exec(line);
    const text = bullet ? (bullet[1] ?? "") : line;
    const s = data.sections.length - 1;
    const last = section.entries.at(-1);
    // Sous-puce (décalée) : une mission de l'expérience au-dessus.
    if (bullet && indent >= 2 && last) {
      if (last.details.length < LIMITS.details && clean(text)) {
        last.details.push(clean(text));
        data.tail = `s${s}e${section.entries.length - 1}d${last.details.length - 1}`;
      }
      return;
    }
    if (section.entries.length < LIMITS.entries && clean(text)) {
      section.entries.push(entryOf(text));
      data.tail = `s${s}e${section.entries.length - 1}`;
    }
  });

  if (!partial) {
    data.sections = data.sections.filter((s) => s.title && s.entries.length);
    data.tail = undefined;
  }
  return data.title || data.sections.length ? data : null;
}

/** Rubrique faite d'éléments courts sans détail (compétences, langues…). */
export const isSimpleSection = (section: CvSection) => section.entries.every((e) => !e.place && !e.dates && !e.details.length);

/** « Amina MADI » ; vide si rien n'est rempli. */
export const fullName = (c: CvContact) => [c.firstName.trim(), c.lastName.trim().toLocaleUpperCase("fr")].filter(Boolean).join(" ");

/** Coordonnées sous le titre : ville, téléphone, mail, puis permis et mobilité (« · » sépare). */
export const contactLine = (c: CvContact, extra: string) => [c.city, c.phone, c.email, ...extra.split(/\s*·\s*/)].map((v) => v.trim()).filter(Boolean);

/** « CV-Amina-Madi.pdf » */
export function cvFileName(c: CvContact) {
  const name = [c.firstName, c.lastName]
    .join(" ")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `CV${name ? `-${name}` : ""}.pdf`;
}
