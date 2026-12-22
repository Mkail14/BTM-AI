import type { CvContact } from "./model";

/**
 * CV en page HTML libre (bloc ```cv-html```), pour reproduire un modèle envoyé au pixel près :
 * colonnes, formes, couleurs exactes, polices, icônes, jauges de niveau, photo d'identité
 * (demande de l'utilisateur, 2026-12-22 : « débloque les limites »).
 *
 *   ```cv-html
 *   titre: Vendeuse en boulangerie
 *   <style>.cv { display: grid; … }</style>
 *   <div class="cv"><aside>{{photo}}<h1>{{prenom}} {{nom}}</h1>…</aside>…</div>
 *   ```
 *
 * Le nom, les coordonnées et la photo ne passent jamais par le modèle d'IA : Tamilya place
 * {{prenom}}, {{nom}}, {{telephone}}, {{email}}, {{ville}} et {{photo}}, remplis sur l'appareil.
 *
 * Sécurité, en trois couches : ce nettoyage (pas de script, de lien, d'image ou de police
 * venus d'internet), une règle CSP dans la page, et un cadre (iframe) sans scripts.
 */

export const CV_HTML_BLOCK = "cv-html";

/** Feuille A4 à 96 points par pouce : 210 × 297 mm. */
export const PAGE_WIDTH = 794;
export const PAGE_HEIGHT = 1123;

export const CV_FIELDS = ["prenom", "nom", "telephone", "email", "ville", "photo"] as const;
export type CvField = (typeof CV_FIELDS)[number];

/** Ce qu'affiche une case vide pendant les retouches (rien dans le PDF). */
const FIELD_LABELS: Record<CvField, string> = {
  prenom: "Prénom",
  nom: "NOM",
  telephone: "Téléphone",
  email: "E-mail",
  ville: "Ville",
  photo: "Photo",
};

const FENCE = "```";

/** Bloc ```name dans la réponse entière : son texte, et s'il est fini (fermé). */
export function blockIn(content: string, name: string): { text: string; closed: boolean } | null {
  const start = content.indexOf(FENCE + name + "\n");
  if (start < 0) return null;
  const from = start + FENCE.length + name.length + 1;
  const end = content.indexOf("\n" + FENCE, from - 1);
  return end < 0 ? { text: content.slice(from), closed: false } : { text: content.slice(from, end + 1), closed: true };
}

export type CvHtml = { title: string; css: string; body: string };

const ATTR_VALUE = String.raw`(?:"[^"]*"|'[^']*'|[^\s>]+)`;
/** Éléments retirés avec tout leur contenu. */
const DROPPED = /<(script|iframe|frame|frameset|object|embed|noscript|template|textarea|select|title|audio|video|canvas|math)\b[\s\S]*?(?:<\/\1\s*>|$)/gi;
/** Balises retirées seules (leur texte reste) : formulaires, liens vers l'extérieur, métadonnées. */
const STRIPPED = /<\/?(?:form|input|button|base|meta|link|source|track|param|applet|portal|html|head|body|!doctype)\b[^>]*>/gi;
const HANDLERS = new RegExp(String.raw`\s(?:on[a-z]+|formaction|action|srcset|background|poster|ping)\s*=\s*${ATTR_VALUE}`, "gi");
const URL_ATTRS = new RegExp(String.raw`\s((?:xlink:)?href|src|data)\s*=\s*(${ATTR_VALUE})`, "gi");
/** Images dessinées dans la page elle-même : seules adresses gardées. */
const SAFE_URL = /^(?:data:image\/(?:png|jpe?g|gif|webp|svg\+xml)[;,]|#|\{\{photo\}\})/i;

/** CSS sans rien qui aille chercher ailleurs (polices, images, @import) ni d'ancien code exécutable. */
export function cleanCss(css: string): string {
  return css
    .replace(/@import[^;]*;?/gi, "")
    .replace(/@font-face\s*\{[^}]*\}/gi, "")
    .replace(/url\(\s*(['"]?)([^)'"]*)\1\s*\)/gi, (match, _quote: string, url: string) => (/^(?:data:image\/|#)/i.test(url.trim()) ? match : "none"))
    .replace(/expression\s*\(/gi, "(")
    .replace(/(?:-moz-binding|behavior)\s*:[^;}]*/gi, "")
    .replace(/javascript:/gi, "")
    .replace(/<\/?style[^>]*>/gi, "");
}

/** Le CSS du modèle vise la page : body et html deviennent la feuille du CV. */
function scopeCss(css: string): string {
  return css.replace(/:root\b/gi, ".cv-root").replace(/(^|[\s,{};>+~])(html|body)(?=[\s,{.:#[>+~]|$)/gi, (_m, before: string, tag: string) => `${before}${tag.toLowerCase() === "html" ? ".cv-root" : ".cv-body"}`);
}

/** HTML sans script, sans gestionnaire d'événement, sans lien ni image venus d'internet. */
export function cleanHtml(html: string): string {
  return html
    .replace(DROPPED, "")
    .replace(STRIPPED, "")
    .replace(HANDLERS, "")
    .replace(URL_ATTRS, (match, _name: string, raw: string) => {
      const value = raw.replace(/^["']|["']$/g, "").trim();
      // Une image SVG en adresse pourrait porter du code : seules les images ordinaires restent.
      return SAFE_URL.test(value) && !/^data:image\/svg/i.test(value) ? match : "";
    })
    .replace(/javascript:/gi, "")
    .replace(/(\s)style\s*=\s*("([^"]*)"|'([^']*)')/gi, (_m, space: string, _all: string, double?: string, single?: string) => `${space}style="${cleanCss(double ?? single ?? "").replace(/"/g, "'")}"`);
}

/**
 * Lit le bloc : le titre (« titre: … » en première ligne), le CSS et le HTML, nettoyés.
 * partial : le bloc s'écrit encore. Une balise à moitié écrite en fin de texte est mise de côté
 * (elle apparaîtra entière), et la page reste vide tant que le style s'écrit.
 */
export function parseCvHtml(block: string, { partial = false }: { partial?: boolean } = {}): CvHtml | null {
  let text = block.replace(/\r/g, "");
  let title = "";
  const titleLine = /^\s*titre\s*:\s*(.*)\n/i.exec(text);
  if (titleLine) {
    title = titleLine[1].trim().slice(0, 120);
    text = text.slice(titleLine[0].length);
  } else if (partial && /^\s*t?i?t?r?e?\s*:?[^\n<]*$/i.test(text)) return null;

  text = text.replace(/<!--[\s\S]*?(?:-->|$)/g, "");
  if (partial) text = text.replace(/<[^>]*$/, "");

  let css = "";
  let styleOpen = false;
  text = text.replace(/<style\b[^>]*>([\s\S]*?)(<\/style\s*>|$)/gi, (_m, inner: string, end: string) => {
    css += `${inner}\n`;
    if (!end) styleOpen = true;
    return "";
  });
  // Le style s'écrit encore : rien à montrer, la page se dessinera d'un coup avec ses couleurs.
  if (partial && styleOpen) return title ? { title, css: "", body: "" } : null;
  // Une page complète (<html><head>…<body>) : seulement ce qu'il y a dans le corps.
  const body = /<body\b[^>]*>([\s\S]*?)(?:<\/body\s*>|$)/i.exec(text);
  if (body) text = body[1];
  else text = text.replace(/<head\b[\s\S]*?(?:<\/head\s*>|$)/i, "");

  const html = cleanHtml(text).trim();
  if (!title && !html) return null;
  return { title, css: scopeCss(cleanCss(css)), body: html };
}

const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Valeur d'une case : le nom en majuscules, comme sur le CV classique. */
function fieldValue(field: CvField, contact: CvContact): string {
  switch (field) {
    case "prenom":
      return contact.firstName.trim();
    case "nom":
      return contact.lastName.trim().toLocaleUpperCase("fr");
    case "telephone":
      return contact.phone.trim();
    case "email":
      return contact.email.trim();
    case "ville":
      return contact.city.trim();
    default:
      return "";
  }
}

const TRANSPARENT = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
const PLACEHOLDER = /\{\{\s*(prenom|nom|telephone|email|ville|photo)\s*\}\}/gi;

/**
 * Remplace {{prenom}}, {{photo}}… par ce qui est rempli sur l'appareil.
 * Dans le texte, chaque case devient un élément marqué data-cv-field (non modifiable sur la
 * feuille : elle se remplit sous le CV). Une case vide montre son nom en pâle, retiré du PDF.
 * Dans un attribut (alt="{{prenom}}", src="{{photo}}"), juste la valeur.
 */
export function fillFields(html: string, contact: CvContact, photo: string | null): string {
  return html
    .split(/(<[^>]*>)/)
    .map((part) => {
      if (part.startsWith("<")) {
        return part.replace(PLACEHOLDER, (_m, name: string) => {
          const field = name.toLowerCase() as CvField;
          return field === "photo" ? (photo ?? TRANSPARENT) : escapeHtml(fieldValue(field, contact));
        });
      }
      return part.replace(PLACEHOLDER, (_m, name: string) => {
        const field = name.toLowerCase() as CvField;
        if (field === "photo") {
          return photo
            ? `<img data-cv-field="photo" src="${photo}" alt="" style="display:block;width:100%;height:100%;object-fit:cover">`
            : `<span data-cv-field="photo" class="cv-empty cv-photo-empty">${FIELD_LABELS.photo}</span>`;
        }
        const value = fieldValue(field, contact);
        return value
          ? `<span data-cv-field="${field}" contenteditable="false">${escapeHtml(value)}</span>`
          : `<span data-cv-field="${field}" contenteditable="false" class="cv-empty">${FIELD_LABELS[field]}</span>`;
      });
    })
    .join("");
}

/** Feuille de base : A4, couleurs gardées à l'impression, cases vides pâles et absentes du PDF. */
export const BASE_CSS = [
  "@page { size: A4; margin: 0 }",
  "html, body { margin: 0; padding: 0; background: #fff }",
  // Le cadre prend la hauteur de la feuille : jamais de barre de défilement dedans.
  "html { overflow: hidden }",
  `.cv-root { width: ${PAGE_WIDTH}px; background: #fff }`,
  `.cv-body { box-sizing: border-box; width: ${PAGE_WIDTH}px; min-height: ${PAGE_HEIGHT}px; margin: 0; overflow: hidden; position: relative; font-family: Arial, Helvetica, sans-serif; font-size: 12px; line-height: 1.4; color: #222; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact }`,
  ".cv-body *, .cv-body *::before, .cv-body *::after { box-sizing: border-box }",
  ".cv-body img { max-width: 100% }",
  ".cv-body [contenteditable='false'] { cursor: default }",
  ".cv-empty { opacity: 0.4 }",
  ".cv-photo-empty { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; min-height: 60px; border: 1px dashed currentColor; font-size: 11px }",
  "@media print { .cv-empty { visibility: hidden } }",
  // La page écrite par Tamilya, posée dans .cv-fit : agrandie ou réduite pour remplir juste la feuille (fitSheet).
  ".cv-fit { position: absolute; top: 0; left: 0; transform-origin: 0 0 }",
].join("\n");

/** Règle CSP de la page : rien ne s'exécute, rien ne vient d'internet. */
export const CV_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:";

/** La page vide où le CV s'écrit (cadre sans scripts) ; son contenu est posé par la carte. */
export function cvShell(): string {
  return `<!DOCTYPE html><html lang="fr" class="cv-root"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CV_CSP}"><style>${BASE_CSS}</style><style id="cv-css"></style><style id="cv-fit-css"></style></head><body class="cv-body"></body></html>`;
}

/**
 * Retouches enregistrées : les cases remplies redeviennent {{prenom}}, {{photo}}… pour que de
 * nouvelles coordonnées ou une nouvelle photo s'y mettent encore.
 */
export function unfillFields(html: string): string {
  return html
    .replace(/<img\b[^>]*data-cv-field="photo"[^>]*>/gi, "{{photo}}")
    .replace(/<span\b[^>]*data-cv-field="(prenom|nom|telephone|email|ville|photo)"[^>]*>[^<]*<\/span>/gi, (_m, field: string) => `{{${field}}}`);
}

/** Les cases vides retirées : la version du PDF. */
export function withoutEmpty(html: string): string {
  return html.replace(/<span\b[^>]*class="cv-empty[^"]*"[^>]*>[^<]*<\/span>/gi, "");
}

/** Agrandissement au plus (une page presque vide) et réduction au plus (une page qui déborde). */
export const FIT_MAX = 1.45;
export const FIT_MIN = 0.8;

/**
 * Échelle qui remplit la feuille : la plus grande pour laquelle la page tient sur une hauteur A4.
 * heightAt(z) : hauteur affichée de la page à l'échelle z (sa largeur étant 794 / z).
 * Une page trop longue même à 80 % garde 80 % (elle passe sur une deuxième page).
 */
export function fitScale(heightAt: (z: number) => number, target = PAGE_HEIGHT): number {
  const natural = heightAt(1);
  if (natural > target) {
    if (heightAt(FIT_MIN) > target) return FIT_MIN;
    let low = FIT_MIN;
    let high = 1;
    for (let step = 0; step < 8; step += 1) {
      const mid = (low + high) / 2;
      if (heightAt(mid) <= target) low = mid;
      else high = mid;
    }
    return low;
  }
  // Moins de 3 % de blanc : rien à changer.
  if (natural >= target * 0.97) return 1;
  let low = 1;
  let high = FIT_MAX;
  if (heightAt(high) <= target) return high;
  for (let step = 0; step < 8; step += 1) {
    const mid = (low + high) / 2;
    if (heightAt(mid) <= target) low = mid;
    else high = mid;
  }
  return low;
}

/**
 * CV écrit sans les trois accents graves (un petit modèle l'a fait : « [bloc cv-html] », « cv-html »,
 * « titre: … », la page, « [/bloc cv-html] ») : remis dans un bloc, pour qu'il s'affiche en carte.
 */
export function fenceCvHtml(text: string): string {
  if (text.includes("```" + CV_HTML_BLOCK)) return text;
  const start = text.search(/^[ \t]*(?:\[bloc cv-html\][ \t]*\n[ \t]*)?cv-html[ \t]*\n[ \t]*titre\s*:/m);
  if (start < 0) return text;
  const rest = text.slice(start);
  const closing = rest.indexOf("[/bloc cv-html]");
  const lastTag = (closing >= 0 ? rest.slice(0, closing) : rest).lastIndexOf(">");
  if (lastTag < 0) return text;
  const end = start + lastTag + 1;
  const body = text
    .slice(start, end)
    .replace(/^[ \t]*\[bloc cv-html\][ \t]*\n/, "")
    .replace(/^[ \t]*cv-html[ \t]*\n/, "")
    .trim();
  const after = text.slice(end).replace(/^[ \t]*\n?[ \t]*\[\/bloc cv-html\]/, "");
  return `${text.slice(0, start)}\`\`\`${CV_HTML_BLOCK}\n${body}\n\`\`\`${after}`;
}
