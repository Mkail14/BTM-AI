import type { ChatAttachment } from "./types";

/**
 * Photo ou document joint à une question (« + » de la barre de conversation).
 * Le fichier est rangé dans le Drive ; une copie part avec la question suivante
 * pour que Tamilya la lise. Seulement les formats que les modèles savent lire.
 */

export const CHAT_ATTACHMENT_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export type ChatAttachmentType = (typeof CHAT_ATTACHMENT_TYPES)[number];

/** 4 Mo : la requête reste sous la limite du proxy (10 Mo) une fois en base64. */
export const CHAT_ATTACHMENT_MAX_BYTES = 4 * 1024 * 1024;

/** Plusieurs fichiers d'un coup (un CV et le modèle à copier) : 5 au plus. */
export const CHAT_ATTACHMENTS_MAX_COUNT = 5;

/** Pièces envoyées au plus : chaque fichier, plus l'image de la première page d'un PDF. */
export const CHAT_ATTACHMENT_PARTS_MAX = CHAT_ATTACHMENTS_MAX_COUNT * 2;

/** Poids de tous les fichiers d'une question : 6 Mo, soit 8 Mo en base64, sous la limite du proxy. */
export const CHAT_ATTACHMENTS_MAX_TOTAL_BYTES = 6 * 1024 * 1024;

export const isChatAttachmentType = (type: string): type is ChatAttachmentType =>
  (CHAT_ATTACHMENT_TYPES as readonly string[]).includes(type);

/** Fichier joint par le « + » à la prochaine question, si Tamilya sait le lire. */
export type SentFile = {
  name: string;
  /** null : format ou poids que Tamilya ne sait pas lire (`unreadable` dit pourquoi). */
  attachment: ChatAttachment | null;
  unreadable: string | null;
  /**
   * PDF : sa première page en image, faite sur l'appareil. Tous les modèles d'IA voient ainsi la
   * mise en page d'un CV modèle, même ceux qui ne lisent que le texte d'un PDF.
   */
  preview?: ChatAttachment | null;
};

/** Nom de l'image de la première page d'un PDF : « CV modèle.pdf (page 1 en image) ». */
export const PREVIEW_SUFFIX = " (page 1 en image)";
export const isPreviewName = (name: string) => name.endsWith(PREVIEW_SUFFIX);

/** Noms à garder dans la conversation (« 📎 nom ») : les fichiers, pas leurs images de page. */
export const labelNames = (files: readonly { name: string }[] | undefined) => (files ?? []).map((file) => file.name).filter((name) => !isPreviewName(name));

const bytesOf = (files: readonly ChatAttachment[]) => files.reduce((sum, one) => sum + Math.ceil((one.data.length * 3) / 4), 0);

/** Ce qui part vraiment d'un fichier joint : lui, et l'image de sa première page s'il en a une. */
export const filesOf = (file: SentFile): ChatAttachment[] => (file.attachment ? [file.attachment, ...(file.preview ? [file.preview] : [])] : []);

/** Fichiers renvoyés avec les messages qui suivent (le serveur ne garde que leurs noms). */
export const CARRY_MESSAGES = 6;

/**
 * Fichiers à renvoyer avec les prochains messages : les précédents, puis ceux qui viennent de
 * partir. Si tout ne tient pas à côté de nouveaux fichiers (5 et 6 Mo en tout), les plus anciens
 * tombent les premiers.
 */
export function carriedFiles(earlier: readonly ChatAttachment[], sent: readonly ChatAttachment[]): ChatAttachment[] {
  const all = [...earlier.filter((old) => !sent.some((now) => now.name === old.name && now.data === old.data)), ...sent];
  while (all.length > CHAT_ATTACHMENT_PARTS_MAX || bytesOf(all) > CHAT_ATTACHMENTS_MAX_TOTAL_BYTES) all.shift();
  return all;
}

/** Fichiers d'avant qui tiennent encore à côté de ceux de cette question (les plus récents d'abord). */
export function earlierThatFit(earlier: readonly ChatAttachment[], now: readonly ChatAttachment[]): ChatAttachment[] {
  const kept = [...earlier];
  while (kept.length && bytesOf([...now, ...kept]) > CHAT_ATTACHMENTS_MAX_TOTAL_BYTES) kept.shift();
  return kept;
}

/** Fichiers donnés au modèle : ceux de cette question, puis ceux d'avant, marqués « envoyé plus tôt ». */
export function withEarlierFiles(now: readonly ChatAttachment[] | undefined, earlier: readonly ChatAttachment[] | undefined): { attachments?: ChatAttachment[] } {
  const files = [...(now ?? []), ...(earlier ?? []).map((file) => ({ ...file, name: `envoyé plus tôt : ${file.name}` }))];
  return files.length ? { attachments: files } : {};
}

/**
 * Ajoute un fichier à ceux qui partiront avec la question : 5 au plus, 6 Mo en tout.
 * Au-delà du poids, sa vignette dit pourquoi il ne partira pas (il ne prend la place d'aucun autre).
 */
export function withSentFile(current: readonly SentFile[], file: SentFile): SentFile[] {
  if (current.length >= CHAT_ATTACHMENTS_MAX_COUNT) return [...current];
  if (!file.attachment) return [...current, file];
  const kept = current.flatMap(filesOf);
  if (bytesOf([...kept, file.attachment]) > CHAT_ATTACHMENTS_MAX_TOTAL_BYTES) {
    return [...current, { name: file.name, attachment: null, unreadable: "Trop lourd avec les autres fichiers (6 Mo en tout)." }];
  }
  // L'image de la première page part seulement s'il reste de la place.
  if (file.preview && bytesOf([...kept, file.attachment, file.preview]) > CHAT_ATTACHMENTS_MAX_TOTAL_BYTES) return [...current, { ...file, preview: null }];
  return [...current, file];
}

/** Ce qui reste des fichiers dans la conversation enregistrée (le contenu, lui, n'est pas gardé). */
export const attachmentLabel = (name: string) => `📎 ${name}`;

/** Message enregistré : ses fichiers (lignes « 📎 nom » du début) à part du texte, pour les montrer en cartes. */
export function splitAttachmentLabel(content: string): { names: string[]; text: string } {
  const lines = content.split("\n");
  const names: string[] = [];
  while (lines.length && lines[0].startsWith("📎 ")) names.push(lines.shift()!.slice(3).trim());
  return { names, text: names.length ? lines.join("\n").trim() : content };
}

export function withAttachmentLabel(message: string, names: readonly string[] | undefined): string {
  return names?.length ? `${names.map(attachmentLabel).join("\n")}\n${message}` : message;
}
