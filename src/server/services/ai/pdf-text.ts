import "server-only";

/**
 * Texte d'un PDF, lu sur le serveur avec pdf.js. Sert au relais du développement local
 * (relay.ts) : le relais du site en ligne ne transmettait que le texte des messages, et jetait
 * le PDF joint. Lu ici, son texte part avec la question et Tamilya le voit.
 *
 * Null : PDF illisible, ou scanné (des photos de pages, sans texte).
 */

/** Assez pour un CV ou quelques pages ; la question reste sous la limite d'un message (40 000). */
const MAX_CHARS = 20_000;

type TextItem = { str?: string; hasEOL?: boolean };

export async function pdfText(base64: string): Promise<string | null> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const data = new Uint8Array(Buffer.from(base64, "base64"));
  // verbosity 0 : pas d'avertissements de polices dans les journaux (le texte n'en a pas besoin).
  const task = pdfjs.getDocument({ data, verbosity: 0 });
  const doc = await task.promise;
  let text = "";
  try {
    for (let number = 1; number <= doc.numPages && text.length < MAX_CHARS; number += 1) {
      const page = await doc.getPage(number);
      const content = await page.getTextContent();
      text += (content.items as TextItem[]).map((item) => (item.str ?? "") + (item.hasEOL ? "\n" : " ")).join("") + "\n";
    }
  } finally {
    await task.destroy();
  }
  const clean = text
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_CHARS);
  return clean.length >= 20 ? clean : null;
}
