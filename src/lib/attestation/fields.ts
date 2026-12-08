/** Champs de l'attestation : uniquement ce que les modèles demandent. */

/**
 * Modèles proposés. « gratuit » : à titre gratuit, depuis une date, deux signatures.
 * « classique » : modèle courant avec la nationalité, signé par l'hébergeant seul.
 */
export type Modele = "gratuit" | "classique";

export const MODELES: { id: Modele; titre: string; detail: string }[] = [
  { id: "gratuit", titre: "À titre gratuit", detail: "Hébergement gratuit, depuis une date. Signé par les deux personnes." },
  { id: "classique", titre: "Modèle classique", detail: "Avec la nationalité de la personne hébergée. Signé par l'hébergeant seul." },
];

export type Civilite = "M." | "Mme" | "Mlle";

/** Cases de civilité de chaque modèle, dans l'ordre du papier. */
export const CIVILITES: Record<Modele, Civilite[]> = { gratuit: ["M.", "Mme"], classique: ["Mme", "Mlle", "M."] };

export type AttestationFields = {
  hebergeantNom: string;
  hebergeantPrenom: string;
  hebergeantNaissanceDate: string;
  hebergeantNaissanceLieu: string;
  adresse: string;
  codePostal: string;
  ville: string;
  civilite: Civilite | "";
  hebergeNom: string;
  hebergePrenom: string;
  hebergeNaissanceDate: string;
  hebergeNaissanceLieu: string;
  hebergeNationalite: string;
  depuis: string;
  faitA: string;
  faitLe: string;
};

export const EMPTY_FIELDS: AttestationFields = {
  hebergeantNom: "",
  hebergeantPrenom: "",
  hebergeantNaissanceDate: "",
  hebergeantNaissanceLieu: "",
  adresse: "",
  codePostal: "",
  ville: "",
  civilite: "",
  hebergeNom: "",
  hebergePrenom: "",
  hebergeNaissanceDate: "",
  hebergeNaissanceLieu: "",
  hebergeNationalite: "",
  depuis: "",
  faitA: "",
  faitLe: "",
};

const LIMITS: Partial<Record<keyof AttestationFields, number>> = { adresse: 160 };
const MAX_LENGTH = 80;
const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** « 2026-11-05 » → « 05 / 11 / 2026 », comme sur le modèle. */
export function dateFr(iso: string) {
  const m = ISO.exec(iso);
  return m ? `${m[3]} / ${m[2]} / ${m[1]}` : "";
}

const realDate = (iso: string) => {
  const m = ISO.exec(iso);
  if (!m) return false;
  const date = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return date.getUTCMonth() === +m[2] - 1 && date.getUTCDate() === +m[3];
};

/** Champs absents du papier de chaque modèle : ni demandés ni vérifiés. */
const UNUSED: Record<Modele, (keyof AttestationFields)[]> = { gratuit: ["hebergeNationalite"], classique: ["depuis"] };

/** Champs à remplir pour ce modèle. */
export const fieldsOf = (modele: Modele) => (Object.keys(EMPTY_FIELDS) as (keyof AttestationFields)[]).filter((key) => !UNUSED[modele].includes(key));

/** Erreurs par champ, en français simple. Aucune erreur : le document peut être préparé. */
export function checkFields(f: AttestationFields, today: string, modele: Modele = "gratuit") {
  const errors: Partial<Record<keyof AttestationFields, string>> = {};
  for (const key of fieldsOf(modele)) {
    const value = f[key].trim();
    if (!value) errors[key] = "À remplir";
    else if (value.length > (LIMITS[key] ?? MAX_LENGTH)) errors[key] = "Trop long";
  }
  if (f.civilite && !CIVILITES[modele].includes(f.civilite)) errors.civilite = "À choisir";
  if (f.codePostal.trim() && !/^\d{5}$/.test(f.codePostal.trim())) errors.codePostal = "5 chiffres";

  const past: (keyof AttestationFields)[] = ["hebergeantNaissanceDate", "hebergeNaissanceDate", "depuis", "faitLe"];
  for (const key of past) {
    if (!f[key] || UNUSED[modele].includes(key)) continue;
    if (!realDate(f[key])) errors[key] = "Date incorrecte";
    else if (f[key] > today) errors[key] = "Date dans le futur";
  }
  if (modele === "gratuit" && !errors.depuis && f.hebergeNaissanceDate && f.depuis && f.depuis < f.hebergeNaissanceDate) {
    errors.depuis = "Avant sa naissance";
  }
  return errors;
}

/** Date du jour à Mayotte, au format des champs date. */
export const todayMayotte = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Indian/Mayotte", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
