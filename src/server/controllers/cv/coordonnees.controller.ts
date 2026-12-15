import { NextResponse } from "next/server";
import { readAccountInfo } from "@/server/services/attestation/account";
import type { CvContact } from "@/lib/cv/model";
import { getAuthContext } from "@/server/middlewares/session";

/**
 * CV : coordonnées que le compte connaît déjà (nom, ville, téléphone, mail), pour remplir l'en-tête
 * sur l'appareil. Elles ne passent jamais par Gemini. 401 sans compte.
 */
export async function GET() {
  const { supabase, user } = await getAuthContext();
  if (!supabase || !user) return NextResponse.json({ error: "Connexion requise." }, { status: 401 });
  const info = await readAccountInfo(supabase, user.id);
  const contact: Partial<CvContact> = {
    firstName: info.firstName,
    lastName: info.lastName,
    phone: info.phone,
    email: user.email ?? undefined,
    city: info.city,
  };
  return NextResponse.json({ contact }, { headers: { "Cache-Control": "no-store" } });
}
