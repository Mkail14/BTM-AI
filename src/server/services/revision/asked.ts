import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Combien d'anciennes séries relire : assez pour varier, peu pour la longueur du message système. */
const PAST_SERIES = 8;

/**
 * Dernières séries de révision écrites par Tamilya pour ce compte (blocs revision), toutes
 * conversations confondues, les plus récentes d'abord. Toujours filtré sur ce compte ; vide en cas de souci.
 */
export async function getPastRevisionReplies(client: SupabaseClient, userId: string): Promise<string[]> {
  const { data, error } = await client
    .from("messages")
    .select("content")
    .eq("user_id", userId)
    .eq("role", "assistant")
    .like("content", "%```revision%")
    .order("created_at", { ascending: false })
    .limit(PAST_SERIES);
  if (error) throw error;
  return (data ?? []).map((row: { content: string }) => row.content);
}
