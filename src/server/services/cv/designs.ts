import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { designsIn } from "@/lib/cv/designs";

/**
 * Designs des CV déjà faits pour ce compte, toutes conversations confondues (du plus ancien au
 * plus récent) : le prochain CV en prendra un autre. Lu dans les réponses de Tamilya, sans table
 * à part. En cas d'erreur : liste vide, le choix se fait alors sur la conversation seule.
 */
export async function usedCvDesigns(supabase: SupabaseClient, userId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from("messages")
    .select("content")
    // Un administrateur lit tous les messages avec la RLS : filtre obligatoire sur le compte.
    .eq("user_id", userId)
    .eq("role", "assistant")
    .like("content", "%```cv%")
    .order("created_at", { ascending: false })
    .limit(30);
  if (error || !data) return [];
  return designsIn((data as { content: string }[]).map((row) => row.content).reverse());
}
