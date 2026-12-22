import { z } from "zod";
import { CHAT_ATTACHMENT_MAX_BYTES, CHAT_ATTACHMENT_PARTS_MAX, CHAT_ATTACHMENT_TYPES, CHAT_ATTACHMENTS_MAX_COUNT, CHAT_ATTACHMENTS_MAX_TOTAL_BYTES } from "./attachment";
import { CHAT_LIMITS } from "./limits";

const turnSchema = z.strictObject({
  role: z.enum(["user", "assistant"]),
  content: z.string().max(CHAT_LIMITS.maxStoredMessageChars),
});

const userMessageSchema = z
  .string()
  .trim()
  .min(1, "Le message est vide.")
  .max(
    CHAT_LIMITS.maxUserMessageChars,
    `Le message dépasse ${CHAT_LIMITS.maxUserMessageChars} caractères.`,
  );

/** Photo ou PDF joint par le « + », en base64. */
const attachmentSchema = z.strictObject({
  name: z.string().trim().min(1).max(200),
  mimeType: z.enum(CHAT_ATTACHMENT_TYPES),
  data: z
    .string()
    .max(Math.ceil(CHAT_ATTACHMENT_MAX_BYTES / 3) * 4, "Fichier trop lourd pour que Tamilya le lise.")
    .regex(/^[A-Za-z0-9+/]+={0,2}$/, "Fichier illisible."),
});

/** Chaque fichier, plus l'image de la première page d'un PDF (faite sur l'appareil). */
const filesSchema = z.array(attachmentSchema).min(1).max(CHAT_ATTACHMENT_PARTS_MAX, `${CHAT_ATTACHMENTS_MAX_COUNT} fichiers au plus.`);

/** Poids des fichiers d'une question en base64 (joints maintenant et renvoyés), sous la limite du proxy. */
const MAX_FILES_BASE64 = Math.ceil(CHAT_ATTACHMENTS_MAX_TOTAL_BYTES / 3) * 4;
const base64Length = (files: readonly { data: string }[] | undefined) => (files ?? []).reduce((sum, file) => sum + file.data.length, 0);

/**
 * Corps de POST /api/chat.
 * - Visiteur : `history` contient l'échange précédent (conservé par le navigateur).
 * - Utilisateur connecté : `history` est ignoré, l'historique est relu en base.
 */
export const chatRequestSchema = z.strictObject({
  message: userMessageSchema,
  conversationId: z.uuid().optional(),
  /** Message dicté (mode vocal) : Tamilya en tient compte et répond pour être écoutée. */
  voice: z.boolean().optional(),
  /** Administrateur : leçon de shimaoré allumée (mode maître, Tamilya ne parle que shimaoré). */
  shimaoreLesson: z.boolean().optional(),
  /** Photos ou PDF envoyés par le « + » (plusieurs d'un coup) : Tamilya les lit pour répondre à la question. */
  attachments: filesSchema.optional(),
  /**
   * Fichiers joints à un message précédent, renvoyés par l'appareil (le serveur ne garde que leurs
   * noms) : Tamilya les revoit pour modifier le CV qu'elle en a tiré, sans qu'on les rejoigne.
   */
  earlierAttachments: filesSchema.optional(),
  history: z
    .array(turnSchema)
    .max(CHAT_LIMITS.anonymousMaxMessages)
    .refine(
      (turns) =>
        turns.reduce((sum, t) => sum + t.content.length, 0) <=
        CHAT_LIMITS.anonymousMaxHistoryChars,
      "L'historique est trop long.",
    )
    .optional(),
}).refine((body) => base64Length(body.attachments) + base64Length(body.earlierAttachments) <= MAX_FILES_BASE64, {
  message: "Fichiers trop lourds ensemble pour que Tamilya les lise.",
  path: ["attachments"],
});

export type ChatRequest = z.infer<typeof chatRequestSchema>;

/** Corps de POST /api/conversations : import d'une conversation anonyme. */
export const importConversationSchema = z.strictObject({
  messages: z
    .array(turnSchema.extend({ content: turnSchema.shape.content.min(1) }))
    .min(1)
    .max(CHAT_LIMITS.anonymousMaxMessages),
});

export const conversationIdSchema = z.uuid();

export const profileSchema = z.strictObject({
  displayName: z.string().trim().max(60, "60 caractères maximum."),
});
