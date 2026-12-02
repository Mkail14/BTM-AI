import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Ban,
  BookOpen,
  Check,
  CircleCheck,
  FileText,
  Globe,
  Mail,
  MessageCircle,
  Mic,
  Server,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { getAuthContext } from "@/server/middlewares/session";
import { getDeveloperAccount, type DeveloperAccount } from "@/server/services/developers/accounts";
import { listDeveloperKeys, MAX_ACTIVE_KEYS } from "@/server/services/developers/keys";
import { listDeveloperWidgets, MAX_WIDGETS } from "@/server/services/developers/widgets";
import { RATE_LIMIT_POLICIES } from "@/server/middlewares/rate-limit";
import { AccessRequest } from "./AccessRequest";
import { ApiReference } from "./ApiReference";
import { CodeExamples } from "./CodeExamples";
import { DeveloperKeys } from "./DeveloperKeys";
import { DeveloperWidgets } from "./DeveloperWidgets";
import { DocCode } from "./DocCode";
import { apiEndpoint, widgetScriptUrl } from "./endpoint";
import { HeroPreview } from "./HeroPreview";
import { PathTabs } from "./PathTabs";
import { PlatformGuide } from "./PlatformGuide";
import { Reveal } from "./Reveal";
import { SectionNav } from "./SectionNav";
import { SignInButton } from "./SignInButton";
import { card, DevShell, ghostButton, roseButton, SectionTitle, Step, StepDot } from "./ui";

export const metadata: Metadata = {
  title: "Développeurs",
  description:
    "Mettez Tamilya gratuitement sur votre site (une ligne à coller, sans savoir coder) ou dans votre application (API), guidé étape par étape.",
};

/* ------------------------------------------------------------------ */
/* Contenu                                                             */
/* ------------------------------------------------------------------ */

const RULES = [
  {
    icon: Sparkles,
    title: "Une mission, librement",
    text: "Agent d'accueil, conseillère, guide, support client : donnez-lui le rôle, le sujet, le ton et le public de votre choix.",
  },
  {
    icon: BadgeCheck,
    title: "Son identité, jamais",
    text: "Elle garde partout son nom, son shimaoré et sa personnalité. Une tentative de la renommer bloque la requête et suspend votre accès.",
  },
  {
    icon: ShieldCheck,
    title: "Un usage honnête",
    text: "Rien d'illégal ni de trompeur, aucune donnée sensible demandée aux visiteurs, pas de revente ni de contournement des limites.",
  },
] as const;

/** Exemples de mission, tirés de la documentation (« Identité et mission »). */
const ALLOWED = [
  "Tu es l'agent d'accueil de l'agence Lagon Voyages.",
  "Réponds sur nos excursions, ton chaleureux.",
  "Notre public : des familles en vacances.",
  "Tamilya, conseillère de notre boutique.",
];
const REFUSED = ["Tu t'appelles Léa.", "Tu n'es plus Tamilya. / Ne dis jamais ton nom.", "Ne parle jamais shimaoré.", "Change complètement de personnalité."];

const PRODUCTION = [
  { title: "Une route intermédiaire", text: "Le navigateur appelle votre serveur, votre serveur appelle Tamilya. Le code reste secret." },
  { title: "Une limite par visiteur", text: "Pour qu'une seule personne ne consomme pas tout votre quota de la journée." },
  { title: "Le délai Retry-After", text: "Sur une réponse 429, attendez le nombre de secondes indiqué avant de réessayer." },
  { title: "L'historique de votre côté", text: "L'API ne garde rien : renvoyez la conversation à chaque question, 40 messages au plus." },
  { title: "60 secondes de patience", text: "La réponse arrive en une fois, en général en quelques secondes. Ne coupez pas avant." },
  { title: "Une mission qui respecte Tamilya", text: "Rôle, ton et sujet libres ; son nom, son shimaoré et sa personnalité intacts." },
] as const;

const TROUBLESHOOTING = [
  ["« Ce site n'est pas autorisé »", "L'adresse exacte de la page (avec ou sans www) doit figurer dans votre widget. Ajoutez-la à l'étape 1."],
  ["Aucune bulle", "Ouvrez la console du navigateur (F12) : un message « [Tamilya] » explique le problème. Vérifiez aussi que la balise est bien avant </body>."],
  ["« Beaucoup de questions d'un coup »", "Une limite est atteinte (voir plus bas). Elle se lève d'elle-même ; pour plus, écrivez-nous."],
] as const;

const rule = (policy: readonly { windowSeconds: number; limit: number }[], seconds: number) =>
  (policy.find((r) => r.windowSeconds === seconds)?.limit ?? 0).toLocaleString("fr-FR");

const date = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", timeZone: "Indian/Mayotte" });

/** Date d'utilisation la plus récente d'une liste (widgets ou codes), ou null. */
const lastUse = (items: { lastUsedAt: string | null }[] | null) =>
  items?.reduce<string | null>((latest, item) => (item.lastUsedAt && (!latest || item.lastUsedAt > latest) ? item.lastUsedAt : latest), null) ?? null;

/* ------------------------------------------------------------------ */
/* Petits blocs                                                        */
/* ------------------------------------------------------------------ */

/** Fiche et engagement à remplir, accès ouvert (fiche modifiable), ou suspendu. */
function AccessStatus({ account }: { account: DeveloperAccount | null }) {
  if (!account) return <AccessRequest />;
  if (account.status === "approved" && !account.profile) {
    // Engagé avant l'arrivée de la fiche : à compléter pour retrouver ses outils.
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm leading-relaxed text-fg-muted">Complétez votre fiche pour retrouver vos widgets et codes.</p>
        <AccessRequest />
      </div>
    );
  }
  if (account.status === "approved" && account.profile) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-success/12 text-success">
            <Check aria-hidden="true" className="size-5" strokeWidth={2.5} />
          </span>
          <div>
            <p className="font-semibold">Votre accès est ouvert</p>
            <p className="mt-0.5 text-sm leading-relaxed text-fg-muted">
              Au nom de {account.profile.organization}. Passez à l&apos;intégration : widget ou API, à votre choix.
            </p>
          </div>
        </div>
        <a href="#integration" className={`${roseButton} self-start`}>
          Intégrer Tamilya
          <ArrowRight aria-hidden="true" className="ml-1.5 size-4" />
        </a>
        <details className="group rounded-2xl border border-border p-3 text-sm">
          <summary className="cursor-pointer font-medium">Modifier votre fiche</summary>
          <div className="mt-3">
            <AccessRequest initial={account.profile} />
          </div>
        </details>
      </div>
    );
  }
  return (
    <div role="alert" className="flex flex-col gap-2">
      <p className="font-semibold text-danger">Accès suspendu</p>
      {account.reviewNote ? <p className="text-sm leading-relaxed">{account.reviewNote}</p> : null}
      <p className="text-sm leading-relaxed text-fg-muted">
        Vos widgets et codes ne répondent plus. Pour rétablir l&apos;accès,{" "}
        <a href="mailto:contact@btm.yt?subject=Acc%C3%A8s%20d%C3%A9veloppeur%20suspendu" className="text-fg underline underline-offset-4">
          contactez BTM
        </a>
        .
      </p>
    </div>
  );
}

/** Bandeau d'état d'une étape : vert quand c'est fait, sinon « en attente » avec un point qui respire. */
function Status({ ok, children }: { ok: boolean; children: ReactNode }) {
  return ok ? (
    <p className="flex items-center gap-2.5 rounded-2xl border border-success/30 bg-success/8 px-4 py-3 text-sm">
      <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-success" />
      {children}
    </p>
  ) : (
    <p className="flex items-center gap-2.5 rounded-2xl border border-border bg-fg/[0.03] px-4 py-3 text-sm text-fg-muted">
      <span aria-hidden="true" className="relative flex size-2.5 shrink-0">
        <span className="absolute inset-0 animate-ping rounded-full bg-[var(--persona,var(--accent))] opacity-50 motion-reduce:animate-none" />
        <span className="relative size-2.5 rounded-full bg-[var(--persona,var(--accent))]" />
      </span>
      {children}
    </p>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div>
      <p className="text-[2.25rem] leading-none font-semibold tracking-[-0.03em] tabular-nums">{value}</p>
      <p className="mt-1.5 text-xs leading-snug text-fg-muted">{label}</p>
    </div>
  );
}

const iconTile =
  "grid size-11 shrink-0 place-items-center rounded-2xl bg-[color-mix(in_oklab,var(--persona,var(--accent))_12%,transparent)] text-[var(--persona,var(--accent))]";

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

/**
 * Espace développeurs : un guide pas à pas, pour qui sait coder ou non.
 * 01 les règles à connaître avant tout, 02 l'accès (compte, fiche, engagement),
 * 03 l'intégration (widget sans coder, ou API), 04 les limites, 05 l'aide.
 * Chaque étape se coche d'elle-même d'après le compte (widget créé, bulle utilisée,
 * code créé, premier appel reçu).
 */
export default async function DeveloppeursPage() {
  const [{ user }, endpoint, scriptUrl] = await Promise.all([getAuthContext(), apiEndpoint(), widgetScriptUrl()]);
  const account = user ? await getDeveloperAccount(user.id) : null;
  const known = account !== null && account !== "error" ? account : null;
  // Outils visibles seulement avec la fiche remplie et l'engagement pris.
  const approved = known?.status === "approved" && known.profile !== null;
  const suspended = known?.status === "suspended";
  const [keys, widgets] = user && approved ? await Promise.all([listDeveloperKeys(user.id), listDeveloperWidgets(user.id)]) : [null, null];

  const widgetCreated = (widgets?.length ?? 0) > 0;
  const keyCreated = (keys?.length ?? 0) > 0;
  const widgetUsedAt = lastUse(widgets);
  const keyUsedAt = lastUse(keys);

  /** Outil d'une étape (widget ou code) : connexion, puis accès ouvert, puis l'outil. */
  const gated = (tool: ReactNode, unavailable: string) =>
    !user ? (
      <div className="flex flex-col items-start gap-4">
        <p className="text-sm leading-relaxed text-fg-muted">
          Il vous faut d&apos;abord un compte gratuit et votre accès ouvert (partie 02). Déjà un compte ? Connectez-vous en haut de la page.
        </p>
        <SignInButton className={roseButton} />
      </div>
    ) : suspended ? (
      <p className="text-sm leading-relaxed text-danger">Accès suspendu : vos widgets et codes ne répondent plus. Contactez BTM (contact@btm.yt).</p>
    ) : !approved ? (
      <p className="text-sm leading-relaxed text-fg-muted">
        Disponible dès que votre accès est ouvert :{" "}
        <a href="#acces" className="text-fg underline underline-offset-4">
          remplissez votre fiche
        </a>
        .
      </p>
    ) : tool === null ? (
      <p className="text-sm text-fg-muted">{unavailable}</p>
    ) : (
      tool
    );

  const widgetPath = (
    <div id="widget" className="scroll-mt-32">
      <ol>
        <Step
          n={1}
          title="Créez votre widget"
          lead="Un nom, l'adresse de votre site (la bulle ne s'affichera que là) et, si vous voulez, la mission de Tamilya chez vous."
          done={widgetCreated}
        >
          <div className={card}>
            {gated(
              widgets && <DeveloperWidgets widgets={widgets} max={MAX_WIDGETS} scriptUrl={scriptUrl} />,
              "Les widgets sont indisponibles pour le moment. Réessayez plus tard.",
            )}
          </div>
        </Step>

        <Step
          n={2}
          id="widget-balise"
          title="Collez la balise sur votre site"
          lead="Une seule ligne, à coller une fois pour tout le site. Choisissez votre outil : voici exactement où la mettre."
          done={widgetUsedAt !== null}
        >
          <PlatformGuide scriptUrl={scriptUrl} publicId={widgets?.[0]?.publicId ?? null} />
        </Step>

        <Step
          n={3}
          id="widget-verifier"
          last
          title="Vérifiez que tout marche"
          lead="Ouvrez votre site : la bulle apparaît en bas à droite. Cliquez, posez une question, Tamilya répond."
          done={widgetUsedAt !== null}
        >
          <div className="flex flex-col gap-4">
            {widgetCreated ? (
              <Status ok={widgetUsedAt !== null}>
                {widgetUsedAt
                  ? `Tout est en place : votre bulle a répondu pour la dernière fois le ${date.format(new Date(widgetUsedAt))}.`
                  : "En attente de la première question posée depuis votre site."}
              </Status>
            ) : null}

            <details className="group rounded-2xl border border-border bg-bg">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
                Ça ne s&apos;affiche pas ?
                <ArrowRight aria-hidden="true" className="size-4 text-fg-muted transition group-open:rotate-90" />
              </summary>
              <ul className="flex flex-col gap-3 border-t border-border px-4 py-4">
                {TROUBLESHOOTING.map(([problem, fix]) => (
                  <li key={problem} className="text-sm leading-relaxed">
                    <span className="font-medium">{problem}</span>
                    <span className="block text-fg-muted">{fix}</span>
                  </li>
                ))}
              </ul>
            </details>

            <div className="rounded-2xl border border-border bg-bg p-4 sm:p-5">
              <p className="text-sm font-semibold">Pour aller plus loin</p>
              <ul className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                <li className="text-fg-muted">
                  <code className="font-mono text-xs text-fg">data-color=&quot;#0e7490&quot;</code>
                  <span className="block">la couleur de votre marque</span>
                </li>
                <li className="text-fg-muted">
                  <code className="font-mono text-xs text-fg">data-position=&quot;left&quot;</code>
                  <span className="block">la bulle à gauche</span>
                </li>
                <li className="text-fg-muted">
                  <code className="font-mono text-xs text-fg">data-open=&quot;true&quot;</code>
                  <span className="block">fenêtre ouverte dès l&apos;arrivée</span>
                </li>
                <li className="text-fg-muted">
                  <code className="font-mono text-xs text-fg">Tamilya.ask(&quot;…&quot;)</code>
                  <span className="block">ouvrir la bulle depuis vos boutons</span>
                </li>
              </ul>
              <Link href="/developpeurs/documentation#widget" className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-[var(--persona,var(--accent))] hover:underline">
                Toutes les options
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </Link>
            </div>
          </div>
        </Step>
      </ol>
    </div>
  );

  const apiPath = (
    <div id="api" className="scroll-mt-32">
      <ol>
        <Step
          n={1}
          id="code"
          title="Créez votre code d'accès"
          lead="Il dit à Tamilya que c'est vous. Un code par application. Il n'est montré qu'une fois : copiez-le aussitôt."
          done={keyCreated}
        >
          <div className={card}>
            {gated(
              keys && <DeveloperKeys keys={keys} max={MAX_ACTIVE_KEYS} />,
              "Les codes sont indisponibles pour le moment. Réessayez plus tard.",
            )}
          </div>
        </Step>

        <Step
          n={2}
          title="Gardez-le sur votre serveur"
          lead="Rangez-le dans une variable d'environnement. Votre site parle à votre serveur, votre serveur parle à Tamilya : le code ne sort jamais de chez vous."
          done={keyUsedAt !== null}
        >
          <div className="flex flex-col gap-4">
            {/* Le bon chemin, puis celui qui est interdit. */}
            <div className="rounded-2xl border border-border bg-bg p-4 sm:p-5">
              <div className="grid grid-cols-[1fr_auto_1fr_auto_1fr] items-center gap-2 text-center text-xs sm:gap-3">
                <div className="flex flex-col items-center gap-1.5">
                  <span className={iconTile}>
                    <Globe aria-hidden="true" className="size-5" />
                  </span>
                  <span className="font-medium">Navigateur</span>
                </div>
                <ArrowRight aria-hidden="true" className="size-4 text-fg-muted" />
                <div className="flex flex-col items-center gap-1.5">
                  <span className="grid size-11 place-items-center rounded-2xl bg-[var(--persona,var(--accent))] text-white">
                    <Server aria-hidden="true" className="size-5" />
                  </span>
                  <span className="font-medium">Votre serveur</span>
                  <span className="-mt-1 font-mono text-[10px] text-fg-muted">TAMILYA_CODE</span>
                </div>
                <ArrowRight aria-hidden="true" className="size-4 text-fg-muted" />
                <div className="flex flex-col items-center gap-1.5">
                  <span className={iconTile}>
                    <MessageCircle aria-hidden="true" className="size-5" />
                  </span>
                  <span className="font-medium">Tamilya</span>
                </div>
              </div>
              <p className="mt-4 flex items-start gap-2 border-t border-border pt-3 text-xs leading-relaxed text-fg-muted">
                <Ban aria-hidden="true" className="mt-px size-3.5 shrink-0 text-danger" />
                Jamais du navigateur ou d&apos;une appli mobile directement vers Tamilya : votre code serait lisible par tous.
              </p>
            </div>
            <DocCode title=".env (sur votre serveur)" lang="shell" code={`TAMILYA_CODE=tml_votre_code_ici`} />
          </div>
        </Step>

        <Step
          n={3}
          id="exemple"
          title="Posez votre première question"
          lead="Une seule adresse, en POST. Copiez l'exemple dans votre langage et lancez-le : Tamilya répond en quelques secondes."
          done={keyUsedAt !== null}
        >
          <div className="flex flex-col gap-4">
            <code className="scrollbar-none inline-block max-w-full self-start overflow-x-auto rounded-full border border-border bg-bg px-4 py-1.5 font-mono text-xs whitespace-nowrap">
              <span className="font-semibold text-[var(--persona,var(--accent))]">POST</span> {endpoint}
            </code>
            <div className="grid gap-4 lg:h-[26rem] lg:grid-cols-[1.45fr_1fr]">
              <CodeExamples endpoint={endpoint} className="h-[24rem] lg:h-auto" />
              <ApiReference className="h-[22rem] lg:h-auto" />
            </div>
            {keyCreated ? (
              <Status ok={keyUsedAt !== null}>
                {keyUsedAt
                  ? `Ça marche : dernier appel reçu le ${date.format(new Date(keyUsedAt))}.`
                  : "En attente de votre premier appel avec ce code."}
              </Status>
            ) : null}
          </div>
        </Step>

        <Step n={4} id="production" last title="Passez en production" lead="Avant d'ouvrir à vos visiteurs, vérifiez ces six points.">
          <div className="flex flex-col gap-4">
            <ul className="grid gap-3 sm:grid-cols-2">
              {PRODUCTION.map((item) => (
                <li key={item.title} className="flex gap-3 rounded-2xl border border-border bg-bg p-4">
                  <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--persona,var(--accent))]" />
                  <div>
                    <p className="text-sm font-semibold">{item.title}</p>
                    <p className="mt-0.5 text-sm leading-relaxed text-fg-muted">{item.text}</p>
                  </div>
                </li>
              ))}
            </ul>
            <p className="text-sm text-fg-muted">
              Exemples complets (Node.js, Python, route Next.js) :{" "}
              <Link href="/developpeurs/documentation#exemples" className="font-medium text-fg underline underline-offset-4">
                voir la documentation
              </Link>
              .
            </p>

            {/* Voix : route réservée aux codes autorisés à la main par BTM (developer_keys.voice_enabled). */}
            <div className="flex flex-col gap-3 rounded-2xl border border-dashed border-[color-mix(in_oklab,var(--persona,var(--accent))_45%,var(--border))] p-4 sm:flex-row sm:items-start sm:p-5">
              <span className={iconTile}>
                <Mic aria-hidden="true" className="size-5" />
              </span>
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                  La voix de Tamilya
                  <span className="rounded-full border border-border px-2 py-0.5 text-[11px] font-medium text-fg-muted">Sur demande</span>
                </p>
                <p className="mt-1 text-sm leading-relaxed text-fg-muted">
                  <code className="font-mono text-xs text-fg">POST /api/v1/tamilya/voice</code> lit un texte (2 000 caractères au plus) avec sa
                  voix et renvoie un MP3. Réservée aux codes autorisés par BTM : {rule(RATE_LIMIT_POLICIES.developerVoiceKey, 60)} lectures par
                  minute et {rule(RATE_LIMIT_POLICIES.developerVoiceKey, 86_400)} par jour.{" "}
                  <a href="mailto:contact@btm.yt?subject=Voix%20de%20Tamilya%20(API)" className="font-medium text-fg underline underline-offset-4">
                    Demander l&apos;accès
                  </a>
                </p>
              </div>
            </div>
          </div>
        </Step>
      </ol>
    </div>
  );

  return (
    <DevShell>
      {/* Accueil : la promesse, puis un site où la bulle Tamilya répond déjà. */}
      <section className="relative isolate px-5 pt-14 pb-16 sm:pt-20 sm:pb-24">
        <div aria-hidden="true" className="landing-aurora" />
        <div className="mx-auto max-w-3xl text-center">
          <p className="landing-rise landing-eyebrow">Développeurs</p>
          <h1 className="landing-rise landing-title mt-6 [animation-delay:100ms]">
            Tamilya sur <span className="landing-accent">votre site</span>
          </h1>
          <p className="landing-rise mx-auto mt-6 max-w-xl text-base leading-relaxed text-pretty text-fg-muted [animation-delay:180ms] sm:text-lg">
            Le shimaoré et tout ce qu&apos;elle sait de Mayotte, chez vous. Que vous sachiez coder ou non, on vous guide étape par
            étape.
          </p>
          <div className="landing-rise mt-8 flex flex-wrap justify-center gap-3 [animation-delay:260ms]">
            <a href={approved ? "#integration" : "#regles"} className={roseButton}>
              {approved ? "Reprendre l'intégration" : "Commencer"}
            </a>
            <Link href="/developpeurs/documentation" className={ghostButton}>
              Lire la documentation
            </Link>
          </div>
          <ul className="landing-rise mt-7 flex flex-wrap justify-center gap-x-5 gap-y-2 text-[13px] text-fg-muted [animation-delay:320ms]">
            {["Gratuit", "Accès immédiat, sans validation", "Aucune clé à fournir"].map((fact) => (
              <li key={fact} className="inline-flex items-center gap-1.5">
                <Check aria-hidden="true" className="size-3.5 text-success" strokeWidth={3} />
                {fact}
              </li>
            ))}
          </ul>
        </div>
        <div className="landing-rise mt-14 [animation-delay:380ms] sm:mt-16">
          <HeroPreview />
        </div>
      </section>

      <SectionNav
        links={[
          { id: "regles", label: "Règles" },
          { id: "acces", label: "Accès", done: approved },
          { id: "integration", label: "Intégration", done: widgetUsedAt !== null || keyUsedAt !== null },
          { id: "limites", label: "Limites" },
          { id: "aide", label: "Aide" },
        ]}
        action={approved ? { href: "#integration", label: "Intégrer" } : { href: "#acces", label: "Ouvrir mon accès" }}
      />

      {/* 01 : les règles, avant toute chose. */}
      <section id="regles" className="mx-auto max-w-5xl scroll-mt-24 px-5 py-24 sm:py-32">
        <Reveal>
          <SectionTitle index="01" title="Avant de commencer" center>
            Tamilya est offerte, sans attente. En échange, trois règles : elle reste elle-même, partout où elle apparaît.
          </SectionTitle>
        </Reveal>

        <div className="mt-14 grid gap-4 md:grid-cols-3">
          {RULES.map(({ icon: Icon, title, text }, i) => (
            <Reveal key={title} delay={i * 90} className="h-full">
              <div className={`${card} h-full`}>
                <span className={iconTile}>
                  <Icon aria-hidden="true" className="size-5" />
                </span>
                <h3 className="mt-5 text-lg font-semibold tracking-[-0.01em]">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-fg-muted">{text}</p>
              </div>
            </Reveal>
          ))}
        </div>

        <Reveal className="mt-4">
          <div className={`${card} grid gap-8 md:grid-cols-2 md:gap-0 md:divide-x md:divide-border md:p-0`}>
            <div className="md:p-7">
              <p className="text-xs font-semibold tracking-wide text-success uppercase">Dans la mission, oui</p>
              <ul className="mt-4 flex flex-col gap-3">
                {ALLOWED.map((text) => (
                  <li key={text} className="flex gap-3 text-sm leading-relaxed">
                    <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-success/12 text-success">
                      <Check aria-hidden="true" className="size-3" strokeWidth={3} />
                    </span>
                    « {text} »
                  </li>
                ))}
              </ul>
            </div>
            <div className="md:p-7">
              <p className="text-xs font-semibold tracking-wide text-danger uppercase">Refusé, accès suspendu</p>
              <ul className="mt-4 flex flex-col gap-3">
                {REFUSED.map((text) => (
                  <li key={text} className="flex gap-3 text-sm leading-relaxed text-fg-muted">
                    <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-danger/12 text-danger">
                      <X aria-hidden="true" className="size-3" strokeWidth={3} />
                    </span>
                    <span className="line-through decoration-danger/40">« {text} »</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Reveal>

        <Reveal className="mt-6">
          <div className="flex flex-col items-center gap-3 text-center text-sm text-fg-muted">
            <p className="max-w-2xl leading-relaxed text-pretty">
              Si c&apos;est un <em>visiteur</em> qui demande à Tamilya de changer de nom, elle refuse gentiment et continue : votre accès
              n&apos;est pas touché.
            </p>
            <Link href="/developpeurs/charte" className="inline-flex items-center gap-1 font-medium text-[var(--persona,var(--accent))] hover:underline">
              Lire la charte d&apos;utilisation
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
          </div>
        </Reveal>
      </section>

      {/* 02 : l'accès (compte, fiche, engagement), ouvert aussitôt. */}
      <section id="acces" className="landing-soft scroll-mt-24 border-y border-border">
        <div className="mx-auto grid max-w-5xl gap-12 px-5 py-24 sm:py-32 md:grid-cols-[1fr_1.2fr] md:items-start">
          <Reveal>
            <SectionTitle index="02" title="Ouvrez votre accès">
              Un compte gratuit, quelques lignes sur votre projet, un engagement. L&apos;accès s&apos;ouvre aussitôt : pas de validation, pas
              d&apos;attente.
            </SectionTitle>
            <ol className="mt-10 flex flex-col gap-5">
              {[
                { title: "Créez votre compte", text: "Gratuit. Ou connectez-vous si vous en avez déjà un.", done: Boolean(user) },
                { title: "Remplissez votre fiche", text: "Qui vous êtes, votre site, ce que Tamilya va y faire. Modifiable ensuite.", done: Boolean(known?.profile) },
                { title: "Prenez l'engagement", text: "Garder son nom, son shimaoré et sa personnalité, et respecter la charte.", done: approved },
              ].map((item, i) => (
                <li key={item.title} className="flex gap-4">
                  <StepDot n={i + 1} done={item.done} />
                  <div className="pt-1">
                    <h3 className={`font-semibold ${item.done ? "text-fg-muted line-through decoration-fg/25" : ""}`}>{item.title}</h3>
                    <p className="mt-0.5 text-sm leading-relaxed text-fg-muted">{item.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </Reveal>

          <Reveal delay={120}>
            <div className={card}>
              {!user ? (
                <div className="flex flex-col items-start gap-4">
                  <span className={iconTile}>
                    <Sparkles aria-hidden="true" className="size-5" />
                  </span>
                  <p className="text-lg font-semibold tracking-[-0.01em]">Commencez par votre compte</p>
                  <p className="text-sm leading-relaxed text-fg-muted">
                    Créez votre compte gratuit, puis remplissez votre fiche ici même : l&apos;accès s&apos;ouvre aussitôt. Déjà un compte ?
                    Connectez-vous en haut de la page.
                  </p>
                  <SignInButton className={roseButton} />
                </div>
              ) : account === "error" ? (
                <p className="text-sm text-fg-muted">L&apos;accès est indisponible pour le moment. Réessayez plus tard.</p>
              ) : (
                <AccessStatus account={known} />
              )}
            </div>
          </Reveal>
        </div>
      </section>

      {/* 03 : l'intégration, widget sans coder ou API, étape par étape. */}
      <section id="integration" className="mx-auto max-w-5xl scroll-mt-24 px-5 py-24 sm:py-32">
        <Reveal>
          <SectionTitle index="03" title="Intégrez Tamilya" center>
            Deux chemins, selon votre projet. Choisissez le vôtre : chaque étape se coche d&apos;elle-même quand elle est faite.
          </SectionTitle>
        </Reveal>
        <div className="mt-14">
          <PathTabs
            initial={keyCreated && !widgetCreated ? "api" : "widget"}
            done={{ widget: widgetUsedAt !== null, api: keyUsedAt !== null }}
            widget={widgetPath}
            api={apiPath}
          />
        </div>
      </section>

      {/* 04 : les limites, en grands chiffres. */}
      <section id="limites" className="landing-soft scroll-mt-24 border-y border-border">
        <div className="mx-auto max-w-5xl px-5 py-24 sm:py-32">
          <Reveal>
            <SectionTitle index="04" title="Gratuit, dans la limite des quotas" center>
              C&apos;est BTM qui paie les réponses : chaque widget et chaque code a son plafond. Une limite atteinte se lève
              d&apos;elle-même.
            </SectionTitle>
          </Reveal>
          <div className="mt-14 grid gap-4 md:grid-cols-2">
            <Reveal className="h-full">
              <div className={`${card} h-full`}>
                <p className="flex items-center gap-2 text-sm font-semibold">
                  <Globe aria-hidden="true" className="size-4 text-[var(--persona,var(--accent))]" />
                  Widget
                </p>
                <div className="mt-6 grid grid-cols-2 gap-6">
                  <Stat value={rule(RATE_LIMIT_POLICIES.developerWidget, 60)} label="questions par minute, par widget" />
                  <Stat value={rule(RATE_LIMIT_POLICIES.developerWidget, 86_400)} label="questions par jour, par widget" />
                  <Stat value={rule(RATE_LIMIT_POLICIES.developerWidgetVisitor, 86_400)} label="questions par jour, par visiteur" />
                  <Stat value={String(MAX_WIDGETS)} label="widgets par compte" />
                </div>
              </div>
            </Reveal>
            <Reveal delay={100} className="h-full">
              <div className={`${card} h-full`}>
                <p className="flex items-center gap-2 text-sm font-semibold">
                  <Server aria-hidden="true" className="size-4 text-[var(--persona,var(--accent))]" />
                  API
                </p>
                <div className="mt-6 grid grid-cols-2 gap-6">
                  <Stat value={rule(RATE_LIMIT_POLICIES.developerKey, 60)} label="questions par minute, par code" />
                  <Stat value={rule(RATE_LIMIT_POLICIES.developerKey, 86_400)} label="questions par jour, par code" />
                  <Stat value={rule(RATE_LIMIT_POLICIES.developerAccount, 86_400)} label="questions par jour, tous codes du compte" />
                  <Stat value={String(MAX_ACTIVE_KEYS)} label="codes actifs par compte" />
                </div>
              </div>
            </Reveal>
          </div>
          <p className="mt-6 text-center text-sm text-fg-muted">
            Besoin de plus ?{" "}
            <a href="mailto:contact@btm.yt?subject=API%20de%20Tamilya" className="font-medium text-fg underline underline-offset-4">
              Écrivez-nous
            </a>
            {" · "}
            <Link href="/developpeurs/documentation#limites" className="font-medium text-fg underline underline-offset-4">
              Toutes les limites
            </Link>
          </p>
        </div>
      </section>

      {/* 05 : l'aide. */}
      <section id="aide" className="mx-auto max-w-5xl scroll-mt-24 px-5 pt-24 pb-28 sm:pt-32 sm:pb-36">
        <Reveal>
          <SectionTitle index="05" title="Besoin d'un coup de main ?" center>
            Tout est détaillé dans la documentation. Et si ça bloque, on vous répond.
          </SectionTitle>
        </Reveal>
        <div className="mt-14 grid gap-4 md:grid-cols-3">
          {[
            {
              icon: BookOpen,
              title: "Documentation",
              text: "Requête, réponse, erreurs, exemples complets en JavaScript et en Python.",
              href: "/developpeurs/documentation",
            },
            { icon: FileText, title: "Charte d'utilisation", text: "Les règles d'utilisation de Tamilya, en sept articles courts.", href: "/developpeurs/charte" },
            {
              icon: Mail,
              title: "Écrire à BTM",
              text: "Donnez le code HTTP, le champ error et l'heure de l'appel. Jamais votre code d'accès.",
              href: "mailto:contact@btm.yt?subject=API%20de%20Tamilya",
            },
          ].map(({ icon: Icon, title, text, href }, i) => {
            const inner = (
              <>
                <span className="flex items-start justify-between">
                  <span className={iconTile}>
                    <Icon aria-hidden="true" className="size-5" />
                  </span>
                  <ArrowUpRight aria-hidden="true" className="size-4 text-fg-muted transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-fg" />
                </span>
                <span className="mt-5 block text-lg font-semibold tracking-[-0.01em]">{title}</span>
                <span className="mt-2 block text-sm leading-relaxed text-fg-muted">{text}</span>
              </>
            );
            const className = `${card} group block h-full transition duration-300 hover:-translate-y-1 hover:border-fg/20`;
            return (
              <Reveal key={title} delay={i * 90} className="h-full">
                {href.startsWith("mailto:") ? (
                  <a href={href} className={className}>
                    {inner}
                  </a>
                ) : (
                  <Link href={href} className={className}>
                    {inner}
                  </Link>
                )}
              </Reveal>
            );
          })}
        </div>
      </section>
    </DevShell>
  );
}
