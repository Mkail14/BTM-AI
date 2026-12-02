import { after, NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { mayotteClock } from "@/lib/ai/clock";
import { getAuthContext } from "@/server/middlewares/session";
import { canUse } from "@/server/services/site/features";
import { consumeRateLimits, RATE_LIMIT_POLICIES } from "@/server/middlewares/rate-limit";
import { canBuyBargeTickets } from "@/server/services/barge/access";
import { cycloneBlock } from "@/lib/cyclone/intent";
import { waterBlock } from "@/lib/water/intent";
import { waterContext } from "@/server/services/water/context";
import { canOrderFood } from "@/server/services/food/access";
import { getRecentMessages } from "@/server/models/conversations.model";
import { readingSpec, readingText, READING_BLOCK, type ReadingMode } from "@/lib/lecture/intent";
import { liveContextFor } from "@/server/services/live";
import { communePopulation } from "@/server/services/live/communes";
import { companiesBlockFor, companyAskFromVoice } from "@/server/services/live/companies";
import { directoryFor } from "@/server/services/entreprises/listings";
import { getProfileContact } from "@/server/services/profile-contact";
import { tripBlock } from "@/lib/trip/intent";
import { findTown } from "@/lib/mayotte/towns";
import { describeTrip, drivingRoute, planTrip } from "@/server/services/trip/plan";
import { getClientIp, hashIdentifier, isSameOrigin } from "@/server/middlewares/request";
import { liveToolBlock, readingSubject } from "@/server/services/voice-live/tools";

/**
 * Vocal en direct : Tamilya a actionné un bouton (réservation du code, repas,
 * barge, devis BTM). Renvoie le bloc à afficher dans la conversation, le même
 * qu'à l'écrit ; les droits du compte sont revérifiés ici.
 */

/** Au vocal, on n'attend pas plus : une source trop lente est laissée de côté. */
const VOICE_INFO_WAIT_MS = 3_000;
/** Cyclones : la toute première lecture de GDACS prend quelques secondes de plus (ensuite, elle est gardée). */
const CYCLONE_INFO_WAIT_MS = 8_000;
/** Route tracée sur la carte de Mayotte : le calcul (OSRM) répond en 1 à 2 s, on lui laisse un peu plus. */
const MAP_ROUTE_WAIT_MS = 6_500;

const bodySchema = z.object({
  name: z.string().max(40),
  args: z.record(z.string(), z.unknown()).default({}),
  /** Conversation en cours : la lecture en 3D y cherche l'histoire collée par la personne. */
  conversationId: z.uuid().nullish(),
});

/** Boutons de la carte de la page « Mayotte » qui demandent une donnée au site (ouverts sans compte). */
const isMapTool = (name: string): name is "montrer_ville" | "montrer_trajet" => name === "montrer_ville" || name === "montrer_trajet";

async function mapToolAnswer(name: "montrer_ville" | "montrer_trajet", args: Record<string, unknown>) {
  const said = (key: string) => String(args[key] ?? "").slice(0, 60);
  const within = <T,>(task: Promise<T>, ms: number) => Promise.race([task, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]).catch(() => null);
  // Les habitants de la commune montrée (le reste est su par le navigateur).
  if (name === "montrer_ville") return { population: await within(communePopulation(said("commune")), VOICE_INFO_WAIT_MS) };
  // La route entre deux villes de l'île : seulement des lieux connus du site, jamais des coordonnées libres.
  const [from, to] = [findTown(said("depart")), findTown(said("arrivee"))];
  if (!from || !to) return { route: null };
  const found = await within(drivingRoute(from.point, to.point), MAP_ROUTE_WAIT_MS);
  return { route: found ? { km: found.km, minutes: found.minutes, line: found.path.map(([lat, lng]) => [Number(lng.toFixed(5)), Number(lat.toFixed(5))]) } : null };
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Requête refusée." }, { status: 403 });
  const { supabase, user } = await getAuthContext();
  const raw: unknown = await request.json().catch(() => null);
  // Carte de la page « Mayotte », ouverte sans compte : seulement les habitants de la commune montrée.
  if (!user || !(await canUse(user, "vocal"))) {
    const asked = bodySchema.safeParse(raw);
    if (asked.success && isMapTool(asked.data.name)) {
      const allowed = await consumeRateLimits([{ key: hashIdentifier(`voice-map-tool:${getClientIp(request.headers)}`), rules: RATE_LIMIT_POLICIES.voiceMapGuestTool }]).catch(() => null);
      if (!allowed?.allowed) return NextResponse.json({ population: null, route: null });
      return NextResponse.json(await mapToolAnswer(asked.data.name, asked.data.args));
    }
  }
  if (!user) return NextResponse.json({ error: "Connexion requise." }, { status: 401 });
  if (!(await canUse(user, "vocal"))) return NextResponse.json({ error: "Le vocal en direct n'est pas ouvert pour l'instant." }, { status: 403 });
  const limit = await consumeRateLimits([{ key: `voice-live-tool:${user.id}`, rules: RATE_LIMIT_POLICIES.voiceLiveTool }]).catch(() => null);
  if (limit && !limit.allowed) return NextResponse.json({ error: "Trop de demandes, réessaie dans un instant." }, { status: 429 });
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "Demande invalide." }, { status: 400 });
  // Pas un tableau : juste une réponse pour Tamilya, lue sur l'horloge du serveur.
  if (parsed.data.name === "heure_mayotte") return NextResponse.json({ time: mayotteClock() });
  // Carte de la page « Mayotte » : les habitants de la commune montrée (le reste est su par le navigateur).
  if (isMapTool(parsed.data.name)) return NextResponse.json(await mapToolAnswer(parsed.data.name, parsed.data.args));
  // Pas un tableau : des informations à jour (météo, services publics, communes…) que Tamilya dit à voix haute.
  if (parsed.data.name === "infos_mayotte") {
    const question = String(parsed.data.args.question ?? "").slice(0, 300);
    const info = question ? await liveContextFor(question, { maxWaitMs: VOICE_INFO_WAIT_MS }).catch(() => null) : null;
    return NextResponse.json({
      info: info
        ? `${info}\n\nRéponds en une ou deux phrases, avec seulement ce qui répond à la question ; ne lis pas les liens.`
        : "Rien trouvé dans les sources officielles : dis-le simplement, sans inventer.",
    });
  }
  // Pas un tableau : les fiches de l'annuaire officiel des entreprises, que Tamilya résume à voix haute.
  if (parsed.data.name === "entreprises_mayotte") {
    const said = (key: string) => String(parsed.data.args[key] ?? "").trim().slice(0, 120);
    const ask = companyAskFromVoice({ name: said("nom"), trade: said("metier"), commune: said("commune"), closed: parsed.data.args.fermees === true });
    const wait = new Promise<null>((resolve) => setTimeout(() => resolve(null), VOICE_INFO_WAIT_MS + 1_500));
    // D'abord l'annuaire Tamilya (fiches vérifiées, avec téléphone et horaires), puis l'annuaire officiel.
    const asked = [said("nom"), said("metier"), said("commune")].filter(Boolean).join(" ");
    const verified = (await canUse(user, "entreprises"))
      ? await directoryFor(asked, ask, { channel: "vocal", count: !user.isAdmin }).catch(() => null)
      : null;
    if (verified) after(() => verified.counted);
    const official = await Promise.race([companiesBlockFor(ask), wait]).catch(() => null);
    const info = [verified?.block, official].filter(Boolean).join("\n\n") || null;
    return NextResponse.json({
      info: info
        ? `${info}\n\nRéponds en une ou deux phrases, avec seulement ce qui répond à la question ; ne lis ni les liens ni les numéros SIREN ou SIRET, sauf si on te les demande. Un numéro de téléphone : dis-le chiffre par chiffre, lentement.`
        : "L'annuaire des entreprises ne répond pas pour l'instant : dis-le simplement, sans inventer.",
    });
  }
  // Carte du trajet : le bloc s'affiche dans la conversation, et Tamilya dit les temps à voix haute.
  if (parsed.data.name === "itineraire") {
    const to = String(parsed.data.args.vers ?? "").trim().slice(0, 120);
    const from = String(parsed.data.args.depuis ?? "").trim().slice(0, 120) || null;
    if (!to) return NextResponse.json({ info: "Demande-lui où elle veut aller." });
    const home = from || !supabase ? null : (await getProfileContact(supabase, user.id).catch(() => null))?.address ?? null;
    const plan = await planTrip({ to, from, gps: null }, home).catch(() => "no_route" as const);
    if (typeof plan === "object" && "choose" in plan) {
      const { choices, side } = plan.choose;
      return NextResponse.json({
        trip: null,
        info: `« ${plan.choose.said} » : il y a plusieurs lieux de ce nom (${choices.join(", ")}). Ne choisis pas à sa place : demande-lui lequel en une courte question, puis rappelle itineraire avec son choix en ${side === "to" ? "« vers »" : "« depuis »"}.`,
      });
    }
    const said =
      plan === "no_destination"
        ? "Lieu introuvable à Mayotte : demande-lui un autre nom ou la commune."
        : plan === "no_origin"
          ? "Pas d'adresse enregistrée : la carte est à l'écran, dis-lui de toucher « Ma position » ou de dire d'où elle part."
          : plan === "no_route"
            ? "Le calcul du trajet n'a pas marché : dis-lui de réessayer dans un instant."
            : `${describeTrip(plan)} Dis seulement le temps en voiture et, si c'est utile, à pied, en une phrase.`;
    return NextResponse.json({ trip: plan === "no_destination" ? null : tripBlock({ to, from }).trim(), info: said });
  }
  // Lecture en 3D : l'histoire écrite ou collée plus haut dans la conversation est lue avec les voix
  // et les bruits ; l'appel se met en pause pendant la lecture (useLiveVoiceConversation).
  if (parsed.data.name === "lecture_3d") {
    // Une histoire demandée (sujet) est inventée ; sans sujet, le texte écrit plus haut est lu ;
    // sans texte non plus, c'est une histoire inventée (jamais de photo à prendre en plein appel).
    const subject = readingSubject(parsed.data.args);
    let mode: ReadingMode = { kind: "histoire", request: subject || "Une histoire" };
    if (!subject) {
      const recent = parsed.data.conversationId && supabase ? await getRecentMessages(supabase, parsed.data.conversationId, 8).catch(() => []) : [];
      const asked = recent.filter((m) => m.role === "user").map((m) => m.content).reverse();
      const story = asked.length ? readingText(asked[0], asked.slice(1)) : null;
      if (story) mode = { kind: "texte", text: story };
    }
    return NextResponse.json({
      reading: "```" + READING_BLOCK + "\n" + readingSpec(mode) + "\n```",
      // L'histoire met quelques secondes à se préparer : Tamilya occupe ce moment, avec ses mots.
      info: "La lecture en 3D se prépare : elle commence dans quelques secondes, à l'écran et dans ses écouteurs. En attendant, dis-lui une seule phrase courte, à ta façon et différente à chaque fois, pour la faire patienter (un détail qui intrigue, une taquinerie, un mot pour qu'elle s'installe…) ; les écouteurs, seulement de temps en temps. Pas de question, ne commence pas l'histoire. Ensuite l'appel se met en pause et reprendra après.",
    });
  }
  // Carte des cyclones : elle s'ajoute à la conversation, et Tamilya dit l'essentiel à voix haute.
  if (parsed.data.name === "carte_cyclones") {
    // Les cyclones (GDACS) et les articles des journaux de Mayotte qui en parlent, ensemble.
    // « monde » : la personne parle des autres cyclones (ailleurs sur la Terre).
    const zone = parsed.data.args.zone === "monde" ? "monde" : "ocean-indien";
    const said = await liveContextFor(zone === "monde" ? "cyclones du monde" : "cyclone", { maxWaitMs: CYCLONE_INFO_WAIT_MS }).catch(() => null);
    const world =
      zone === "monde" ? "La personne veut les cyclones du monde : parle de ceux d'ailleurs (nom, océan), trop loin pour toucher Mayotte ; ne dis jamais « aucun cyclone » s'il y en a ailleurs. " : "";
    return NextResponse.json({
      trip: cycloneBlock(zone).trim(),
      info: said
        ? `${said}\n\nLa carte est à l'écran. ${world}Dis en une ou deux phrases ce qui est sûr, ce qui est prévu et à quel point c'est probable pour Mayotte ; un effet (pluie, vent, mer) seulement si un journal le dit, en le nommant.`
        : "La carte est à l'écran, mais les données des cyclones ne répondent pas : dis-le simplement.",
    });
  }
  // Eau courante : la carte de l'eau s'ajoute à la conversation, et Tamilya dit le planning de la SMAE à voix haute.
  if (parsed.data.name === "eau_courante") {
    if (!(await canUse(user, "eau"))) return NextResponse.json({ error: "Ce bouton n'est pas disponible pour ce compte." }, { status: 404 });
    const lieu = String(parsed.data.args.lieu ?? "").trim().slice(0, 120);
    const found = await Promise.race([waterContext(lieu || "eau"), new Promise<null>((resolve) => setTimeout(() => resolve(null), VOICE_INFO_WAIT_MS))]).catch(() => null);
    if (!found) return NextResponse.json({ info: "Le planning de l'eau ne répond pas pour l'instant : dis-le simplement, sans inventer." });
    return NextResponse.json({
      trip: waterBlock(found.place).trim(),
      info: `${found.summary}\n\nLa carte de l'eau est à l'écran : ne la décris pas. ${lieu ? `Ta première phrase répond oui ou non : il y a de l'eau ou pas à « ${lieu} », puis quand elle revient ou sera coupée ; une ou deux phrases courtes en tout, rien d'autre (pas d'actualité, pas de conseil) ;` : "Demande-lui seulement son village, en une courte question ;"} les heures comme à l'oral, jamais un numéro de secteur. Si ce lieu n'est pas dans ces informations, dis que le planning officiel n'en parle pas et qu'elle peut le chercher sur la carte. N'invente jamais une heure.`,
    });
  }
  const [food, barge] = await Promise.all([canOrderFood(user).catch(() => false), canBuyBargeTickets(user).catch(() => false)]);
  const block = liveToolBlock(parsed.data.name, parsed.data.args, { food, barge });
  if (!block) return NextResponse.json({ error: "Ce bouton n'est pas disponible pour ce compte." }, { status: 404 });
  return NextResponse.json({ block });
}
