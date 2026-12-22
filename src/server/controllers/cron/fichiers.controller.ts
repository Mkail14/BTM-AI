import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { KEEP_DAYS, sweepOldChatFiles } from "@/server/services/chat/files-store";

function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Fichiers joints aux conversations (CV, modèles, photos) : appelée chaque nuit par Vercel
 * (vercel.json), efface ceux de plus de 10 jours. Protégée par CRON_SECRET.
 */
export async function GET(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ error: "Accès refusé." }, { status: 401 });
  try {
    const removed = await sweepOldChatFiles();
    return NextResponse.json({ ok: true, effaces: removed, jours: KEEP_DAYS }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[fichiers] Effacement des fichiers joints de plus de 10 jours", error);
    return NextResponse.json({ ok: false, error: "Effacement impossible." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
