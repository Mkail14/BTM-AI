import "server-only";
import { getSupabaseAdminClient } from "@/server/config/supabase-admin";
import { CHAT_ATTACHMENT_PARTS_MAX, CHAT_ATTACHMENT_TYPES, CHAT_ATTACHMENTS_MAX_TOTAL_BYTES, isChatAttachmentType } from "@/lib/chat/attachment";
import type { ChatAttachment } from "@/lib/chat/types";

/**
 * Photos et PDF joints à une conversation, gardés pour que Tamilya puisse les relire aux messages
 * suivants (« refais-le avec les infos du premier CV » : elle répondait qu'elle ne pouvait pas lire
 * le PDF, essai du 2026-12-23). Avant, seul leur nom restait (« 📎 CV.pdf »).
 *
 * Stockage Supabase privé (comme la carte de l'eau), sans migration à appliquer : un dossier par
 * compte et par conversation, lu et écrit par le serveur seul (clé secrète), toujours avec le compte
 * de la session. Effacé avec la conversation ou le compte, et de toute façon au bout de 10 jours
 * (demande de l'utilisateur, 2026-12-23) : chaque nuit (sweepOldChatFiles), et jamais relu après.
 */

const BUCKET = "conversation-fichiers";
/** Un fichier lisible par Tamilya fait 4 Mo au plus ; un peu de marge. */
const FILE_LIMIT = 5 * 1024 * 1024;

type Admin = NonNullable<ReturnType<typeof getSupabaseAdminClient>>;

let bucketReady: Promise<void> | null = null;
function ensureBucket(admin: Admin) {
  bucketReady ??= (async () => {
    const { data } = await admin.storage.getBucket(BUCKET);
    if (data) return;
    const { error } = await admin.storage.createBucket(BUCKET, { public: false, fileSizeLimit: FILE_LIMIT, allowedMimeTypes: [...CHAT_ATTACHMENT_TYPES] });
    if (error && !/exist/i.test(error.message)) throw new Error(error.message);
  })().catch((error: unknown) => {
    bucketReady = null;
    throw error;
  });
  return bucketReady;
}

/** Durée de garde d'un fichier joint. */
export const KEEP_DAYS = 10;
const KEEP_MS = KEEP_DAYS * 86_400_000;

/** Heure d'envoi d'un fichier gardé (dans son nom) ; null si le nom n'est pas de nous. */
export function storedAt(stored: string): number | null {
  const match = /^(\d{14})-\d+\./.exec(stored);
  return match ? Number(match[1]) : null;
}

/** Trop vieux pour être gardé (plus de 10 jours), ou d'un nom inconnu. */
export const expired = (stored: string, now = Date.now()) => {
  const at = storedAt(stored);
  return at === null || now - at > KEEP_MS;
};

const SAFE_ID = /^[0-9a-f-]{36}$/i;
const folderOf = (userId: string, conversationId: string) => `${userId}/${conversationId}`;

/** Nom du fichier dans le stockage : l'heure (pour l'ordre), son rang, et son vrai nom en base64url. */
export function storedName(name: string, at: number, index: number): string {
  return `${at.toString().padStart(14, "0")}-${index}.${Buffer.from(name, "utf8").toString("base64url")}`;
}

/** Vrai nom d'un fichier gardé ; null si le nom n'est pas de nous. */
export function originalName(stored: string): string | null {
  const match = /^\d{14}-\d+\.([A-Za-z0-9_-]+)$/.exec(stored);
  if (!match) return null;
  const name = Buffer.from(match[1], "base64url").toString("utf8");
  return name.trim() ? name : null;
}

/** Garde les fichiers joints à ce message (après la réponse : la personne n'attend pas). */
export async function saveChatFiles(userId: string, conversationId: string, files: readonly ChatAttachment[]): Promise<void> {
  const admin = getSupabaseAdminClient();
  if (!admin || !files.length || !SAFE_ID.test(userId) || !SAFE_ID.test(conversationId)) return;
  await ensureBucket(admin);
  const at = Date.now();
  await Promise.all(
    files.map(async (file, index) => {
      const body = Buffer.from(file.data, "base64");
      const { error } = await admin.storage
        .from(BUCKET)
        .upload(`${folderOf(userId, conversationId)}/${storedName(file.name, at, index)}`, body, { contentType: file.mimeType, upsert: true, cacheControl: "0" });
      if (error) throw new Error(error.message);
    }),
  );
}

/**
 * Fichiers gardés de la conversation, du plus ancien au plus récent : les plus récents d'abord
 * s'il faut choisir (6 Mo et 10 pièces au plus, comme une question).
 */
export async function loadChatFiles(userId: string, conversationId: string, skip: readonly string[] = []): Promise<ChatAttachment[]> {
  const admin = getSupabaseAdminClient();
  if (!admin || !SAFE_ID.test(userId) || !SAFE_ID.test(conversationId)) return [];
  const folder = folderOf(userId, conversationId);
  const { data, error } = await admin.storage.from(BUCKET).list(folder, { limit: 100, sortBy: { column: "name", order: "desc" } });
  if (error || !data?.length) return [];
  let bytes = 0;
  // Plus de 10 jours : effacé tout de suite, sans attendre le passage de la nuit.
  const old = data.filter((object) => expired(object.name));
  if (old.length) await admin.storage.from(BUCKET).remove(old.map((object) => `${folder}/${object.name}`));
  // Un même fichier renvoyé plusieurs fois n’est pris qu’une fois (le plus récent), ni s’il est déjà joint à ce message.
  const seen = new Set(skip);
  const chosen: { path: string; name: string; mimeType: string }[] = [];
  for (const object of data.filter((one) => !expired(one.name))) {
    if (chosen.length >= CHAT_ATTACHMENT_PARTS_MAX) break;
    const name = originalName(object.name);
    const size = Number(object.metadata?.size ?? 0);
    const mimeType = String(object.metadata?.mimetype ?? "");
    if (!name || seen.has(name) || !isChatAttachmentType(mimeType) || bytes + size > CHAT_ATTACHMENTS_MAX_TOTAL_BYTES) continue;
    seen.add(name);
    bytes += size;
    chosen.push({ path: `${folder}/${object.name}`, name, mimeType });
  }
  // Téléchargés ensemble, pas l’un après l’autre.
  const files = await Promise.all(
    chosen.map(async ({ path, name, mimeType }) => {
      const file = await admin.storage.from(BUCKET).download(path);
      if (file.error || !file.data) return null;
      return { name, mimeType, data: Buffer.from(await file.data.arrayBuffer()).toString("base64") };
    }),
  );
  return files.filter((file): file is ChatAttachment => file !== null).reverse();
}

/** Efface les fichiers d'une conversation, ou de tout le compte (conversationId absent). */
export async function removeChatFiles(userId: string, conversationId?: string): Promise<void> {
  const admin = getSupabaseAdminClient();
  if (!admin || !SAFE_ID.test(userId) || (conversationId && !SAFE_ID.test(conversationId))) return;
  const folders = conversationId
    ? [folderOf(userId, conversationId)]
    : ((await admin.storage.from(BUCKET).list(userId, { limit: 1000 })).data ?? []).map((entry) => `${userId}/${entry.name}`);
  for (const folder of folders) {
    const { data } = await admin.storage.from(BUCKET).list(folder, { limit: 1000 });
    if (data?.length) await admin.storage.from(BUCKET).remove(data.map((object) => `${folder}/${object.name}`));
  }
}

/** Le message parle des fichiers déjà envoyés (« avec les infos du premier CV », « relis le PDF »). */
export function refersToFiles(message: string): boolean {
  return /\b(?:pdf|fichiers?|documents?|images?|photos?|captures?|mod[eè]les?|models?|cv|c\.v|curriculum|pi[eè]ces? jointes?|envoy[ée]s?|relis|relire)\b/i.test(message);
}

/**
 * Passage de la nuit (/api/cron/fichiers) : efface les fichiers de plus de 10 jours, dans tous les
 * comptes. Renvoie le nombre de fichiers effacés.
 */
export async function sweepOldChatFiles(now = Date.now()): Promise<number> {
  const admin = getSupabaseAdminClient();
  if (!admin) return 0;
  const { data: bucket } = await admin.storage.getBucket(BUCKET);
  if (!bucket) return 0;
  let removed = 0;
  const users = (await admin.storage.from(BUCKET).list("", { limit: 10_000 })).data ?? [];
  for (const user of users) {
    if (!SAFE_ID.test(user.name)) continue;
    const conversations = (await admin.storage.from(BUCKET).list(user.name, { limit: 10_000 })).data ?? [];
    for (const conversation of conversations) {
      const folder = `${user.name}/${conversation.name}`;
      const files = (await admin.storage.from(BUCKET).list(folder, { limit: 1000 })).data ?? [];
      const old = files.filter((file) => expired(file.name, now)).map((file) => `${folder}/${file.name}`);
      if (!old.length) continue;
      const { error } = await admin.storage.from(BUCKET).remove(old);
      if (error) throw new Error(error.message);
      removed += old.length;
    }
  }
  return removed;
}
