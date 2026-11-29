"use client";

import { Check, CodeXml, Globe } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

export type DevPath = "widget" | "api";

/** Ancres de chaque chemin : un lien vers l'une d'elles ouvre le bon chemin (liens de la documentation compris). */
const ANCHORS: Record<DevPath, string[]> = {
  widget: ["widget", "widget-balise", "widget-verifier"],
  api: ["api", "code", "exemple", "production"],
};

const pathOf = (hash: string): DevPath | null => {
  const id = decodeURIComponent(hash.replace(/^#/, ""));
  return ANCHORS.widget.includes(id) ? "widget" : ANCHORS.api.includes(id) ? "api" : null;
};

const OPTIONS: { path: DevPath; icon: typeof Globe; title: string; who: string; text: string; time: string }[] = [
  {
    path: "widget",
    icon: Globe,
    title: "Sur mon site",
    who: "Sans savoir coder",
    text: "Une bulle de discussion prête à l'emploi. Une ligne à coller : WordPress, Wix, Shopify, HTML…",
    time: "≈ 2 min",
  },
  {
    path: "api",
    icon: CodeXml,
    title: "Dans mon application",
    who: "Pour les développeurs",
    text: "Votre serveur pose les questions, Tamilya répond en JSON. Vous gardez votre propre affichage.",
    time: "≈ 10 min",
  },
];

/**
 * Choix du chemin, en deux grandes cartes (comme le choix d'un modèle chez Apple), puis
 * les étapes du chemin choisi. Les deux chemins restent montés (formulaires gardés) ;
 * seul l'autre est caché.
 */
export function PathTabs({
  initial,
  widget,
  api,
  done,
}: {
  initial: DevPath;
  widget: ReactNode;
  api: ReactNode;
  done: Record<DevPath, boolean>;
}) {
  const [path, setPath] = useState<DevPath>(initial);
  // Ancre à rejoindre une fois le bon chemin affiché (même rendu que le changement de chemin).
  const [pending, setPending] = useState<string | null>(null);

  // Lien vers une ancre d'un chemin caché : on ouvre ce chemin, puis on y descend.
  useEffect(() => {
    const follow = () => {
      const target = pathOf(window.location.hash);
      if (!target) return;
      setPath(target);
      setPending(decodeURIComponent(window.location.hash.slice(1)));
    };
    follow();
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);

  useEffect(() => {
    if (!pending) return;
    const frame = requestAnimationFrame(() => {
      document.getElementById(pending)?.scrollIntoView({ block: "start" });
      setPending(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [pending]);

  const choose = (next: DevPath) => {
    setPath(next);
    // Garde le choix dans l'adresse (partage, retour), sans faire sauter la page.
    history.replaceState(null, "", `#${next === "api" ? "api" : "widget"}`);
  };

  return (
    <div>
      <div role="tablist" aria-label="Votre chemin" className="grid gap-3 sm:grid-cols-2">
        {OPTIONS.map(({ path: option, icon: Icon, title, who, text, time }) => {
          const selected = path === option;
          return (
            <button
              key={option}
              type="button"
              role="tab"
              id={`chemin-${option}`}
              aria-selected={selected}
              aria-controls={`panneau-${option}`}
              onClick={() => choose(option)}
              className={`group relative flex flex-col items-start gap-3 rounded-3xl border p-5 text-left transition duration-300 sm:p-6 ${
                selected
                  ? "border-[var(--persona,var(--accent))] bg-bg shadow-[0_0_0_1px_var(--persona,var(--accent)),0_22px_44px_-30px_rgb(0_0_0/0.45)]"
                  : "border-border bg-bg/60 hover:border-fg/25 hover:bg-bg"
              }`}
            >
              <span className="flex w-full items-center justify-between gap-3">
                <span
                  className={`grid size-11 place-items-center rounded-2xl transition ${
                    selected
                      ? "bg-[var(--persona,var(--accent))] text-white"
                      : "bg-[color-mix(in_oklab,var(--persona,var(--accent))_12%,transparent)] text-[var(--persona,var(--accent))]"
                  }`}
                >
                  <Icon aria-hidden="true" className="size-5" />
                </span>
                <span className="flex items-center gap-2">
                  {done[option] ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-success/12 px-2 py-0.5 text-[11px] font-medium text-success">
                      <Check aria-hidden="true" className="size-3" strokeWidth={3} />
                      En place
                    </span>
                  ) : null}
                  <span className="rounded-full border border-border px-2 py-0.5 font-mono text-[11px] text-fg-muted">{time}</span>
                </span>
              </span>
              <span>
                <span className="block text-xs font-medium tracking-wide text-[var(--persona,var(--accent))] uppercase">{who}</span>
                <span className="mt-1 block text-xl font-semibold tracking-[-0.02em]">{title}</span>
                <span className="mt-1.5 block text-sm leading-relaxed text-fg-muted">{text}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div id="panneau-widget" role="tabpanel" aria-labelledby="chemin-widget" hidden={path !== "widget"} className="mt-14">
        {widget}
      </div>
      <div id="panneau-api" role="tabpanel" aria-labelledby="chemin-api" hidden={path !== "api"} className="mt-14">
        {api}
      </div>
    </div>
  );
}
