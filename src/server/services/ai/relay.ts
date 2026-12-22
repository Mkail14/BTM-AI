import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { AIConfig } from "@/lib/ai/config";
import { AIProviderError, type AIErrorCode, type AIProvider, type AIStreamChunk, type AIStreamInput } from "@/lib/ai/types";
import { consumeRateLimits, RATE_LIMIT_POLICIES } from "@/server/middlewares/rate-limit";
import type { ChatTurn } from "@/lib/chat/types";
import { pdfText } from "./pdf-text";

/**
 * Relais pour le développement local. Google refuse l'API Gemini depuis
 * Mayotte : sur l'ordinateur de l'équipe, Tamilya envoie donc sa demande au site
 * en ligne (serveurs en Irlande), qui interroge Gemini avec sa propre chaîne
 * d'API et renvoie la réponse au fil de l'eau.
 *
 * Signature : HMAC de l'heure et du corps avec le secret des clés (keysSecret), qui
 * déchiffre déjà les clés d'API en base (le poste local et le site l'ont
 * toutes les deux). Valable 5 minutes ; la clé elle-même ne circule jamais.
 */

const MAX_SKEW_MS = 5 * 60_000;

/**
 * Plafonds d'une demande relayée (plus bas que ceux d'une conversation stockée).
 * Le corps peut porter la photo ou le PDF joint (« + ») : jusqu'à 4,4 Mo, sous la limite de
 * Vercel (4,5 Mo par requête), soit un fichier d'environ 3 Mo une fois en base64.
 */
export const RELAY_LIMITS = {
  systemChars: 200_000,
  maxOutputTokens: 16_000,
  bodyBytes: 4_400_000,
  attachmentChars: 4_100_000,
} as const;

/**
 * Route du relais ouverte sur ce serveur ? Fermée par défaut : il faut
 * RELAY_ENABLED=1 sur le site en ligne pour que les postes de l'équipe s'en servent.
 */
export function relayEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.RELAY_ENABLED?.trim() === "1";
}

/** Adresse du site en ligne, seulement en développement local (AI_RELAY_URL). */
export function relayUrl(env: Record<string, string | undefined> = process.env): string | null {
  if (env.NODE_ENV !== "development") return null;
  const url = env.AI_RELAY_URL?.trim();
  return url ? url.replace(/\/+$/, "") : null;
}

export function signRelay(body: string, time: number, secret: string): string {
  const hash = createHash("sha256").update(body).digest("hex");
  return createHmac("sha256", secret).update(`${time}.${hash}`).digest("hex");
}

/** Vrai si la demande vient bien d'un poste qui connaît AI_KEYS_SECRET, il y a moins de 5 minutes. */
export function verifyRelay(body: string, time: string | null, signature: string | null, secret: string | undefined, now = Date.now()): boolean {
  if (!secret || !time || !signature || !/^\d{10,16}$/.test(time) || !/^[0-9a-f]{64}$/.test(signature)) return false;
  if (Math.abs(now - Number(time)) > MAX_SKEW_MS) return false;
  const expected = Buffer.from(signRelay(body, Number(time), secret), "hex");
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}

/**
 * Vrai la première fois qu'une signature (déjà vérifiée) arrive, faux si on l'a déjà vue :
 * une demande copiée en route ne peut pas être rejouée. Lève si les compteurs sont en panne.
 */
export async function claimRelaySignature(signature: string | null): Promise<boolean> {
  const decision = await consumeRateLimits([
    {
      key: `sig:${signature ?? ""}`,
      rules: RATE_LIMIT_POLICIES.relaySignature,
    },
  ]);
  return decision.allowed;
}

/** Réglages affichés et bornes de la chaîne locale (le site en ligne applique les siens). */
export function relayConfig(url: string): AIConfig {
  return {
    provider: "openai-compatible",
    apiKey: "relais",
    model: "relais vers le site en ligne",
    baseUrl: url,
    maxOutputTokens: 4096,
    timeoutMs: 115_000,
    effort: "low",
    disableReasoning: false,
  };
}

/**
 * PDF joint : lu ici, son texte part dans le message. Le relais du site en ligne gardait seulement
 * le texte des messages (il jetait le fichier) : sans ça, Tamilya ne voyait en local que le nom du
 * PDF (essai du 2026-12-15). Le texte suffit pour un CV ; une photo, elle, part telle quelle et ne
 * passe qu'avec un site en ligne à jour.
 */
export async function withPdfText(messages: readonly ChatTurn[], read: (base64: string) => Promise<string | null> = pdfText): Promise<ChatTurn[]> {
  return Promise.all(
    messages.map(async (message) => {
      const { attachments, ...turn } = message;
      const pdfs = attachments?.filter((file) => file.mimeType === "application/pdf") ?? [];
      if (!pdfs.length) return message;
      const notes = await Promise.all(
        pdfs.map(async (pdf) => {
          const text = await read(pdf.data).catch(() => null);
          return text
            ? `[Contenu du fichier joint « ${pdf.name} » :]\n${text}\n[Fin du fichier joint]`
            : `[Fichier joint « ${pdf.name} » : PDF sans texte lisible (scanné ?), son contenu n'a pas pu être lu.]`;
        }),
      );
      // Les photos (un modèle de CV, par exemple) partent telles quelles.
      const images = attachments?.filter((file) => file.mimeType !== "application/pdf") ?? [];
      return {
        ...turn,
        content: `${notes.join("\n\n")}\n\n${turn.content}`,
        ...(images.length ? { attachments: images } : {}),
      };
    }),
  );
}

/**
 * Message tel que le relais l'envoie. Une seule photo part aussi sous l'ancien nom « attachment » :
 * le site en ligne pas encore à jour la lit encore (il ignore « attachments »).
 */
export function toRelayMessage({ attachments, ...turn }: ChatTurn) {
  if (!attachments?.length) return turn;
  return attachments.length === 1 ? { ...turn, attachment: attachments[0] } : { ...turn, attachments };
}

/** Image assemblée : assez légère pour la limite du relais (4,4 Mo par demande, texte compris). */
const MERGED_MAX_BYTES = 2_600_000;

/**
 * Plusieurs images dans un message (l'aperçu de son CV et l'offre, par exemple) : assemblées l'une
 * sous l'autre en une seule. Le site en ligne pas encore à jour n'en lit qu'une (« attachment ») et
 * jetait les autres sans rien dire : en local, Tamilya ne voyait ni la mise en page du CV ni
 * l'offre (essai du 2026-12-23). Une image illisible pour sharp : le message part tel quel.
 */
export async function withMergedImages(messages: readonly ChatTurn[]): Promise<ChatTurn[]> {
  return Promise.all(
    messages.map(async (message) => {
      const images = message.attachments ?? [];
      if (images.length < 2) return message;
      try {
        const { default: sharp } = await import("sharp");
        for (const [width, quality] of [
          [1100, 82],
          [900, 72],
          [700, 62],
        ] as const) {
          const parts = await Promise.all(
            images.map(async (image) => {
              const { data, info } = await sharp(Buffer.from(image.data, "base64"))
                .rotate()
                .resize({ width, withoutEnlargement: true })
                .flatten({ background: "#ffffff" })
                .jpeg()
                .toBuffer({ resolveWithObject: true });
              return { data, width: info.width, height: info.height };
            }),
          );
          const gap = 24;
          const height = parts.reduce((sum, part) => sum + part.height, 0) + gap * (parts.length - 1);
          let top = 0;
          const layers = parts.map((part) => {
            const layer = { input: part.data, top, left: 0 };
            top += part.height + gap;
            return layer;
          });
          const merged = await sharp({
            create: {
              width: Math.max(...parts.map((part) => part.width)),
              height,
              channels: 3,
              background: "#d0d0d0",
            },
          })
            .composite(layers)
            .jpeg({ quality })
            .toBuffer();
          if (merged.length > MERGED_MAX_BYTES) continue;
          const names = images.map((image) => `« ${image.name} »`).join(", ");
          return {
            ...message,
            content: `[Les images jointes (${names}) sont assemblées dans une seule image, l'une sous l'autre, dans cet ordre, séparées par une bande grise.]\n\n${message.content}`,
            attachments: [
              {
                name: `Images jointes : ${images.map((image) => image.name).join(" + ")}`,
                mimeType: "image/jpeg",
                data: merged.toString("base64"),
              },
            ],
          };
        }
      } catch (error) {
        console.warn("[relais] Images non assemblées", error instanceof Error ? error.message : error);
      }
      return message;
    }),
  );
}

/**
 * Images retirées (le texte des PDF reste) : le site en ligne pas encore à jour renvoie une réponse
 * vide dès qu’une image est jointe (essai du 2026-12-23, même une petite image, tous les modèles).
 */
export function withoutImages(messages: readonly ChatTurn[]): ChatTurn[] {
  return messages.map(({ attachments, ...turn }) => {
    const images = attachments ?? [];
    if (!images.length) return turn;
    const names = images.map((image) => `« ${image.name} »`).join(", ");
    return {
      ...turn,
      content: `[Image(s) jointe(s) ${names} : pas lisible(s) ici. L’aperçu « page 1 en image » d’un PDF : son texte est déjà là, ne le redemande pas. Une autre image utile (une offre d’emploi, par exemple) : fais d’abord ce qui est demandé avec le reste, puis demande en une phrase son texte.]\n\n${turn.content}`,
    };
  });
}

/** Fournisseur local qui fait répondre Tamilya par le site en ligne. */
export function createRelayProvider(url: string, secret: string): AIProvider {
  return {
    id: "relay",
    async *stream(input) {
      const prepared = await withMergedImages(await withPdfText(input.messages));
      let text = false;
      let finish: AIStreamChunk | null = null;
      for await (const chunk of relayStream(url, secret, input, prepared)) {
        if (chunk.type === "finish") finish = chunk;
        else {
          if (chunk.type === "text" && chunk.text) text = true;
          yield chunk;
        }
      }
      // Réponse vide avec une image jointe : redemandée sans l’image.
      if (!text && prepared.some((message) => message.attachments?.length) && !input.signal.aborted) {
        console.warn("[relais] Réponse vide avec une image jointe : nouvel essai sans l’image");
        yield* relayStream(url, secret, input, withoutImages(prepared));
        return;
      }
      if (finish) yield finish;
    },
  };
}

async function* relayStream(url: string, secret: string, input: AIStreamInput, prepared: readonly ChatTurn[]): AsyncIterable<AIStreamChunk> {
  const body = JSON.stringify({
    system: input.system,
    messages: prepared.map(toRelayMessage),
    maxOutputTokens: input.maxOutputTokens,
    persona: input.persona ?? false,
    fast: input.fast ?? false,
    ...(input.model ? { model: input.model } : {}),
    ...(input.deep ? { deep: true } : {}),
    ...(input.search ? { search: true } : {}),
    ...(input.careful ? { careful: true } : {}),
  });
  const time = Date.now();
  const response = await fetch(`${url}/api/ai/relay`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-relay-time": String(time),
      "x-relay-signature": signRelay(body, time, secret),
    },
    body,
    signal: input.signal,
    cache: "no-store",
  }).catch((error: unknown) => {
    if (input.signal.aborted)
      throw new AIProviderError("aborted", "Relais interrompu", {
        cause: error,
      });
    throw new AIProviderError("unavailable", `Site en ligne injoignable (${url})`, { cause: error });
  });
  if (response.status === 401) throw new AIProviderError("auth", "Relais refusé : AI_KEYS_SECRET différente du site en ligne.");
  // 404 ou 405 : relais fermé (RELAY_ENABLED absente) ou site en ligne sans cette route.
  if (response.status === 404 || response.status === 405) {
    throw new AIProviderError("unavailable", "Relais fermé sur le site en ligne : mettez RELAY_ENABLED=1 dans ses variables (ou mettez le site à jour).");
  }
  if (response.status === 413) throw new AIProviderError("bad_request", "Relais : demande trop lourde (plus de 4,4 Mo : fichier joint de plus de 3 Mo ?).");
  if (!response.ok || !response.body) throw new AIProviderError("unavailable", `Relais : erreur ${response.status}`);

  // Une ligne JSON par morceau de réponse.
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      const chunk = JSON.parse(line) as AIStreamChunk | { type: "error"; code: AIErrorCode; message: string };
      if (chunk.type === "error") throw new AIProviderError(chunk.code, `Site en ligne : ${chunk.message}`);
      yield chunk;
    }
  }
}

/**
 * Voix de Tamilya en développement local : le site en ligne lit le texte avec
 * Gemini et renvoie le MP3 au fil de l'eau ; la réponse est transmise telle quelle.
 */
export async function relaySpeech(url: string, secret: string, payload: { text: string; voice: string }, signal: AbortSignal): Promise<Response> {
  const body = JSON.stringify(payload);
  const time = Date.now();
  // Signal de la requête suivi jusqu'aux en-têtes seulement : ensuite, c'est l'annulation du flux
  // par le navigateur qui coupe (sinon Next coupait le son en plein milieu).
  const upstream = new AbortController();
  const onAbort = () => upstream.abort();
  signal.addEventListener("abort", onAbort, { once: true });
  const response = await fetch(`${url}/api/ai/relay/speech`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-relay-time": String(time),
      "x-relay-signature": signRelay(body, time, secret),
    },
    body,
    signal: upstream.signal,
    cache: "no-store",
  })
    .catch((error: unknown) => {
      throw new AIProviderError("unavailable", `Site en ligne injoignable (${url})`, { cause: error });
    })
    .finally(() => signal.removeEventListener("abort", onAbort));
  if (response.status === 404 || response.status === 405) {
    throw new AIProviderError("unavailable", "Voix : relais fermé ou site en ligne pas encore à jour (route /api/ai/relay/speech).");
  }
  if (!response.ok) {
    const detail = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new AIProviderError("unavailable", `Voix (site en ligne) : ${detail?.error ?? `erreur ${response.status}`}`);
  }
  return response;
}
