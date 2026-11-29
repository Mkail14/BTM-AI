import type { CSSProperties } from "react";
import type { Metadata } from "next";
import { LandingNav } from "@/components/landing/LandingNav";

export const metadata: Metadata = {
  title: "Tamilya Connect",
  description:
    "Écrire à Tamilya sans internet : le message passe de téléphone en téléphone. Uniquement dans l'application Tamilya.",
};

/*
 * Ce que dit cette page suit le code de Tamilya Connect (src/lib/mesh, src/server/services/mesh,
 * app Android .../connect) : 5 sauts au plus, 1 000 caractères, 24 h de validité, relais
 * seulement quand l'application est ouverte, SOS envoyé par e-mail aux proches.
 * Changer une limite là-bas : la changer ici aussi.
 *
 * La page tient sur un seul écran (ordinateur) : textes courts, pas de section en plus.
 * Animations : classes connect-* dans globals.css (coupées si l'appareil demande moins de mouvement).
 */

const HOPS = ["Toi", "Un voisin", "Un passant", "Internet", "Tamilya"] as const;

const CARDS = [
  {
    label: "Comment ça marche",
    icon: "M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01",
    title: "Tu écris, même sans réseau",
    text: "En bas de la conversation, tire vers le haut : Tamilya Connect s'allume. Ton message saute par Bluetooth et Wi-Fi vers les téléphones proches, cinq sauts au plus, et la réponse revient par le même chemin.",
  },
  {
    label: "Sécurité",
    icon: "M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5zM12 15v2",
    title: "Tes messages restent à toi",
    text: "Chiffré et signé sur ton téléphone : ceux qui le portent ne peuvent ni le lire ni le modifier. Sans internet au bout de 24 heures, il est abandonné.",
  },
  {
    label: "SOS",
    icon: "M12 3 2 20h20L12 3zM12 10v4M12 17h.01",
    title: "Prévenir tes proches",
    text: "Le SOS part avec ta position et ta batterie ; tes proches reçoivent un e-mail dès qu'il touche internet. Ajoute-les à l'avance dans tes paramètres. En danger, appelle d'abord le 112.",
  },
] as const;

const LIMITS = [
  "Compte Tamilya et application",
  "1 000 caractères par message",
  "Des téléphones proches avec l'application ouverte",
  "Délai : de quelques secondes à bien plus",
] as const;

export default function TamilyaConnectPage() {
  return (
    <div className="landing flex min-h-dvh flex-col bg-bg text-fg md:h-dvh md:overflow-hidden">
      <div aria-hidden="true" className="fond-lagon fond-lagon--page" />
      <LandingNav />

      <main
        id="contenu"
        className="relative z-10 flex flex-1 flex-col justify-center gap-[clamp(1.5rem,4.5vh,3rem)] px-5 py-[clamp(1.5rem,4vh,3rem)] pb-[max(1.5rem,env(safe-area-inset-bottom))]"
      >
        <div aria-hidden="true" className="landing-aurora" />

        {/* Une */}
        <section className="mx-auto max-w-3xl text-center">
          <p className="landing-rise inline-flex items-center gap-2 rounded-full border border-border px-3.5 py-1 text-xs font-medium text-fg-muted">
            <span aria-hidden="true" className="relative flex size-1.5">
              <span className="absolute inset-0 animate-ping rounded-full bg-[var(--accent)] opacity-60" />
              <span className="relative size-1.5 rounded-full bg-[var(--accent)]" />
            </span>
            Uniquement dans l&apos;application Tamilya
          </p>
          <h1 className="landing-rise mt-[clamp(0.75rem,2vh,1.25rem)] text-[clamp(2.2rem,min(6vw,8vh),4rem)] leading-[1.02] font-[650] tracking-[-0.04em] text-balance [animation-delay:80ms]">
            Tamilya <span className="landing-accent">Connect</span>
          </h1>
          <p className="landing-rise mx-auto mt-3 max-w-xl text-[clamp(1rem,min(2vw,2.4vh),1.2rem)] leading-relaxed text-balance text-fg-muted [animation-delay:160ms]">
            Écris à Tamilya même quand il n&apos;y a plus de réseau. Ton message
            passe de téléphone en téléphone jusqu&apos;à trouver internet.
          </p>
        </section>

        {/* Le chemin du message : un point lumineux le parcourt en boucle */}
        <section
          aria-label="Le chemin d'un message"
          className="landing-rise relative mx-auto w-full max-w-3xl [animation-delay:240ms]"
        >
          <span aria-hidden="true" className="connect-track">
            <span className="connect-track__fill" />
            <span className="connect-track__dot" />
          </span>
          <ol className="relative flex items-start justify-between gap-1">
            {HOPS.map((hop, index) => {
              const end = index === 0 || index === HOPS.length - 1;
              return (
                <li
                  key={hop}
                  className="relative flex flex-1 flex-col items-center gap-2 text-center"
                >
                  <span
                    style={{ "--i": index } as CSSProperties}
                    className={`connect-hop relative grid size-10 place-items-center rounded-full text-sm font-semibold ${
                      end
                        ? "bg-[var(--accent)] text-white"
                        : "border border-border bg-bg text-fg-muted"
                    }`}
                  >
                    {index + 1}
                  </span>
                  <span
                    className={`text-xs sm:text-sm ${end ? "font-semibold" : "text-fg-muted"}`}
                  >
                    {hop}
                  </span>
                </li>
              );
            })}
          </ol>
        </section>

        {/* Comment ça marche, sécurité, SOS */}
        <section className="mx-auto w-full max-w-5xl">
          <ul className="grid gap-3 md:grid-cols-3">
            {CARDS.map(({ label, icon, title, text }, index) => (
              <li
                key={label}
                style={{ animationDelay: `${320 + index * 90}ms` }}
                className="connect-card landing-rise rounded-3xl border border-border bg-bg/60 p-5 backdrop-blur-sm"
              >
                <div className="flex items-center gap-3">
                  <span aria-hidden="true" className="connect-icon">
                    <svg
                      viewBox="0 0 24 24"
                      className="size-[18px]"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d={icon} />
                    </svg>
                  </span>
                  <p className="text-xs font-semibold tracking-wide text-[var(--accent)] uppercase">
                    {label}
                  </p>
                </div>
                <h2 className="mt-3 text-base leading-snug font-semibold tracking-[-0.01em]">
                  {title}
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">
                  {text}
                </p>
              </li>
            ))}
          </ul>

          {/* Bon à savoir */}
          <div className="landing-rise mt-4 flex flex-wrap items-center justify-center gap-2 text-xs text-fg-muted [animation-delay:620ms]">
            <span className="font-semibold text-fg">Bon à savoir :</span>
            {LIMITS.map((limit) => (
              <span
                key={limit}
                className="rounded-full border border-border px-3 py-1"
              >
                {limit}
              </span>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
