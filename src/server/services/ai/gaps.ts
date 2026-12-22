import "server-only";
import type { ReportedGap } from "@/lib/language/unknown-tag";
import { getSupabaseAdminClient } from "@/server/config/supabase-admin";

/*
 * Carnet de Tamilya (table awa_gaps) : ce qu'elle n'a pas su faire, noté par
 * elle-même (balise <<manque: …>>), et réglé quand son administrateur le lui dit
 * (balise <<regle: …>>, prise en compte pour un administrateur seulement).
 * Demandé le 2026-11-29 : qu'elle sache ce qui lui manque, sans page de plus à lire.
 */

/** Ajoute les manques au carnet (ou compte un retour de plus). */
export async function reportGaps(gaps: readonly ReportedGap[], source: "chat" | "voix" = "chat"): Promise<void> {
  const admin = getSupabaseAdminClient();
  if (!admin || gaps.length === 0) return;
  for (const gap of gaps) {
    const { error } = await admin.rpc("report_tamilya_gap", { p_topic: gap.topic, p_detail: gap.detail, p_source: source });
    if (error) {
      console.error("[tamilya] Manque non noté (migration awa_gaps appliquée ?)", error);
      return;
    }
  }
}

/** L'administrateur a dit que ces manques sont réglés. */
export async function resolveGaps(topics: readonly string[]): Promise<void> {
  const admin = getSupabaseAdminClient();
  if (!admin || topics.length === 0) return;
  for (const topic of topics) {
    const { error } = await admin.rpc("resolve_tamilya_gap", { p_topic: topic });
    if (error) {
      console.error("[tamilya] Manque non marqué réglé (migration awa_gaps appliquée ?)", error);
      return;
    }
  }
}

/** Mayotte est à UTC+3 toute l'année (pas d'heure d'été). */
const MAYOTTE_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Minuit à Mayotte, le jour de « now ». */
export function mayotteMidnight(now: number): number {
  return Math.floor((now + MAYOTTE_OFFSET_MS) / DAY_MS) * DAY_MS - MAYOTTE_OFFSET_MS;
}

/** Marge pour les horloges du serveur et de la base : le message en cours n'est pas compté. */
const CLOCK_MARGIN_MS = 2000;
const WAIT_MS = 1500;

/**
 * Premier message de l'administrateur aujourd'hui (heure de Mayotte) ? Alors
 * Tamilya commence par dire où elle en est. En cas de doute (base lente ou
 * illisible), non : mieux vaut un bilan oublié qu'un bilan à chaque message.
 */
export async function isFirstMessageToday(userId: string, startedAt: number): Promise<boolean> {
  const admin = getSupabaseAdminClient();
  if (!admin) return false;
  const since = new Date(mayotteMidnight(startedAt)).toISOString();
  const before = new Date(startedAt - CLOCK_MARGIN_MS).toISOString();
  const query = admin
    .from("messages")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("role", "user")
    .gte("created_at", since)
    .lt("created_at", before)
    .then(({ count, error }) => (error ? false : (count ?? 0) === 0));
  return Promise.race([query, new Promise<boolean>((resolve) => setTimeout(() => resolve(false), WAIT_MS))]).catch(() => false);
}
