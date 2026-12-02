import { Check } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { LandingNav } from "@/components/landing/LandingNav";

/** Éléments communs aux pages Développeurs (style de l'accueil). */

export const roseButton = "btn-rose h-11 rounded-full px-6 text-[15px] font-medium";
export const ghostButton =
  "inline-flex h-11 items-center rounded-full border border-border bg-bg/60 px-6 text-[15px] font-medium backdrop-blur transition hover:bg-bg";
export const card = "rounded-3xl border border-border bg-bg p-6 shadow-[0_18px_40px_-30px_rgb(0_0_0/0.35)]";
/** Un écran entier sous la barre du haut (3 rem au téléphone, 2,75 rem sur ordinateur). */
export const screen = "min-h-[calc(100dvh-3rem-env(safe-area-inset-top))] md:min-h-[calc(100dvh-2.75rem-env(safe-area-inset-top))]";

export function SectionTitle({
  index,
  title,
  children,
  center = false,
}: {
  index: string;
  title: string;
  children?: ReactNode;
  center?: boolean;
}) {
  return (
    <div className={center ? "mx-auto max-w-2xl text-center" : "max-w-xl"}>
      <span aria-hidden="true" className="landing-index">
        {index}
      </span>
      <h2 className="landing-h2 mt-2">{title}</h2>
      {children ? <p className="mt-4 text-base leading-relaxed text-pretty text-fg-muted sm:text-lg">{children}</p> : null}
    </div>
  );
}

/** Pastille ronde d'une étape : son numéro, ou une coche verte une fois faite. */
export function StepDot({ n, done, size = "md" }: { n: number; done?: boolean; size?: "sm" | "md" }) {
  const box = size === "sm" ? "size-6 text-[11px]" : "size-9 text-sm";
  return done ? (
    <span className={`grid shrink-0 place-items-center rounded-full bg-success text-white ${box}`}>
      <Check aria-label="fait" className={size === "sm" ? "size-3.5" : "size-4"} strokeWidth={3} />
    </span>
  ) : (
    <span
      className={`grid shrink-0 place-items-center rounded-full bg-[color-mix(in_oklab,var(--persona,var(--accent))_14%,transparent)] font-semibold text-[var(--persona,var(--accent))] ${box}`}
    >
      {n}
    </span>
  );
}

/**
 * Une étape d'un chemin : pastille numérotée reliée à la suivante par un trait,
 * titre, phrase d'explication, puis l'outil ou le guide de l'étape.
 */
export function Step({
  n,
  id,
  title,
  lead,
  done,
  last = false,
  children,
}: {
  n: number;
  id?: string;
  title: string;
  lead: ReactNode;
  done?: boolean;
  last?: boolean;
  children?: ReactNode;
}) {
  return (
    <li id={id} className="relative grid scroll-mt-32 grid-cols-[2.25rem_minmax(0,1fr)] gap-x-4 sm:gap-x-6">
      <div className="flex flex-col items-center">
        <StepDot n={n} done={done} />
        {!last ? <span aria-hidden="true" className="mt-2 w-px flex-1 bg-gradient-to-b from-border to-border/30" /> : null}
      </div>
      <div className={last ? "" : "pb-14"}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1.5">
          <h3 className="text-xl font-semibold tracking-[-0.02em]">
            <span className="sr-only">Étape {n} : </span>
            {title}
          </h3>
          {done ? <span className="rounded-full bg-success/12 px-2 py-0.5 text-[11px] font-medium text-success">Fait</span> : null}
        </div>
        <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-pretty text-fg-muted">{lead}</p>
        {children ? <div className="mt-6">{children}</div> : null}
      </div>
    </li>
  );
}

export function DevShell({ children }: { children: ReactNode }) {
  return (
    <div className="landing fixed inset-0 overflow-x-hidden overflow-y-auto overscroll-contain bg-bg text-fg">
      <div aria-hidden="true" className="fond-lagon fond-lagon--page" />
      <LandingNav />
      <main id="contenu" className="landing-content relative">
        {children}
      </main>
      <footer className="landing-content relative z-10 border-t border-border landing-soft">
        <div className="mx-auto flex max-w-5xl flex-col gap-3 px-5 py-8 pb-[max(2rem,env(safe-area-inset-bottom))] text-xs text-fg-muted sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <BrandLogo size="sm" />
            <span>© {new Date().getFullYear()} GROUPE BTM</span>
          </div>
          <div className="flex gap-5">
            <Link href="/aide" className="zone-appui relative transition hover:text-fg">
              Aide
            </Link>
            <Link href="/conditions" className="zone-appui relative transition hover:text-fg">
              Conditions d&apos;utilisation
            </Link>
            <Link href="/confidentialite" className="zone-appui relative transition hover:text-fg">
              Données et confidentialité
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
