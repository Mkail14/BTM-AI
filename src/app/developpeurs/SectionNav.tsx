"use client";

import { Check } from "lucide-react";
import { useEffect, useState } from "react";

export type SectionLink = { id: string; label: string; done?: boolean };

/**
 * Sous-barre collante façon Apple, sous la barre du site : les parties de la page,
 * celle qu'on lit en ce moment soulignée, et un bouton d'action à droite.
 */
export function SectionNav({ links, action }: { links: SectionLink[]; action: { href: string; label: string } }) {
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    const sections = links.map((link) => document.getElementById(link.id)).filter((el): el is HTMLElement => el !== null);
    // La partie active est celle qui traverse la bande au tiers haut de l'écran.
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) if (entry.isIntersecting) setActive(entry.target.id);
      },
      { rootMargin: "-30% 0px -60% 0px" },
    );
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, [links]);

  return (
    <div className="sticky top-[calc(3rem+env(safe-area-inset-top))] z-20 border-b border-border bg-bg/75 backdrop-blur-xl backdrop-saturate-150 md:top-[calc(2.75rem+env(safe-area-inset-top))]">
      <div className="mx-auto flex h-12 max-w-5xl items-center gap-4 px-5">
        <p className="hidden shrink-0 text-[15px] font-semibold tracking-[-0.01em] sm:block">Développeurs</p>
        <nav aria-label="Parties de la page" className="scrollbar-none -mx-2 flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto sm:justify-end">
          {links.map((link) => (
            <a
              key={link.id}
              href={`#${link.id}`}
              aria-current={active === link.id ? "true" : undefined}
              className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs whitespace-nowrap text-fg-muted transition hover:text-fg aria-[current]:bg-fg/[0.06] aria-[current]:text-fg"
            >
              {link.done ? <Check aria-label="fait" className="size-3 text-success" strokeWidth={3} /> : null}
              {link.label}
            </a>
          ))}
        </nav>
        <a href={action.href} className="btn-rose h-7 shrink-0 rounded-full px-3.5 text-xs font-medium">
          {action.label}
        </a>
      </div>
    </div>
  );
}
