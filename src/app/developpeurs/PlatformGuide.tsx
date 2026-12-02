"use client";

import { Check } from "lucide-react";
import { useState, type ReactNode } from "react";
import { CodeView, type CodeLang } from "./highlight";

const PLATFORMS = ["HTML", "WordPress", "Wix", "Shopify", "React / Next.js"] as const;
type Platform = (typeof PLATFORMS)[number];

const Kbd = ({ children }: { children: ReactNode }) => (
  <span className="rounded-md border border-border bg-fg/[0.04] px-1.5 py-0.5 text-[0.85em] font-medium text-fg">{children}</span>
);

const Tag = ({ children }: { children: ReactNode }) => (
  <code className="rounded bg-fg/[0.06] px-1.5 py-0.5 font-mono text-[0.85em] text-fg">{children}</code>
);

/** Où coller la balise, plateforme par plateforme, en gestes simples. */
const GUIDES: Record<Platform, { steps: ReactNode[]; note?: ReactNode }> = {
  HTML: {
    steps: [
      <>Ouvrez votre page (ou le gabarit commun à toutes vos pages) dans votre éditeur.</>,
      <>
        Collez la balise juste avant <Tag>&lt;/body&gt;</Tag>.
      </>,
      <>Enregistrez et mettez le fichier en ligne, comme d&apos;habitude.</>,
    ],
  },
  WordPress: {
    steps: [
      <>
        Dans l&apos;administration : <Kbd>Extensions</Kbd> → <Kbd>Ajouter</Kbd>, cherchez « WPCode » et installez-la (gratuite).
      </>,
      <>
        Ouvrez <Kbd>Code Snippets</Kbd> → <Kbd>Header &amp; Footer</Kbd>.
      </>,
      <>
        Collez la balise dans la case <Kbd>Footer</Kbd>, puis <Kbd>Save Changes</Kbd>.
      </>,
    ],
    note: (
      <>
        Vous préférez sans extension ? Collez-la dans <Tag>footer.php</Tag> de votre thème, juste avant <Tag>&lt;/body&gt;</Tag>.
      </>
    ),
  },
  Wix: {
    steps: [
      <>
        Tableau de bord du site : <Kbd>Paramètres</Kbd> → <Kbd>Code personnalisé</Kbd> (partie « Avancé »).
      </>,
      <>
        <Kbd>+ Ajouter un code personnalisé</Kbd>, collez la balise et donnez-lui un nom (ex. Tamilya).
      </>,
      <>
        Choisissez <Kbd>Toutes les pages</Kbd>, l&apos;emplacement <Kbd>Corps – fin</Kbd>, puis <Kbd>Appliquer</Kbd>.
      </>,
    ],
    note: <>Wix n&apos;accepte le code personnalisé que sur un site Premium relié à son propre domaine.</>,
  },
  Shopify: {
    steps: [
      <>
        <Kbd>Boutique en ligne</Kbd> → <Kbd>Thèmes</Kbd>, puis <Kbd>…</Kbd> → <Kbd>Modifier le code</Kbd>.
      </>,
      <>
        Ouvrez <Tag>layout/theme.liquid</Tag>.
      </>,
      <>
        Collez la balise juste avant <Tag>&lt;/body&gt;</Tag>, puis <Kbd>Enregistrer</Kbd>.
      </>,
    ],
  },
  "React / Next.js": {
    steps: [
      <>
        React, Vue, Vite : collez la balise dans <Tag>index.html</Tag>, juste avant <Tag>&lt;/body&gt;</Tag>.
      </>,
      <>
        Next.js : ajoutez le composant <Tag>Script</Tag> dans <Tag>app/layout.tsx</Tag>, comme ci-dessous.
      </>,
      <>Une seule fois pour tout le site : la bulle suit le visiteur de page en page.</>,
    ],
  },
};

function nextSnippet(scriptUrl: string, publicId: string) {
  return `import Script from "next/script";

// Dans <body>, après {children} :
<Script src="${scriptUrl}" data-site="${publicId}" strategy="afterInteractive" />`;
}

/** Fenêtre de code sombre avec bouton Copier (même style que le reste de la page). */
function CopyBlock({ code, lang, title }: { code: string; lang: CodeLang; title: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="overflow-hidden rounded-xl border border-[#2b2b2b] bg-[#1e1e1e]">
      <div className="flex h-8 items-center justify-between gap-2 bg-[#252526] pl-4">
        <span className="truncate font-mono text-[11px] text-[#cccccc]/70">{title}</span>
        <button type="button" onClick={copy} className="h-full shrink-0 px-3 text-[11px] text-[#cccccc] transition hover:bg-white/10">
          {copied ? (
            <span className="inline-flex items-center gap-1">
              Copié <Check aria-hidden="true" className="size-3.5" />
            </span>
          ) : (
            "Copier"
          )}
        </button>
      </div>
      <CodeView code={code} lang={lang} />
    </div>
  );
}

/**
 * Où coller la balise du widget, selon l'outil du site. La balise montrée est celle
 * du premier widget de l'utilisateur s'il en a un, sinon un exemple.
 */
export function PlatformGuide({ scriptUrl, publicId }: { scriptUrl: string; publicId: string | null }) {
  const [platform, setPlatform] = useState<Platform>("HTML");
  const id = publicId ?? "pub_votre_identifiant";
  const tag = `<script src="${scriptUrl}" data-site="${id}" async></script>`;
  const guide = GUIDES[platform];

  return (
    <div className="flex flex-col gap-5">
      <div>
        <CopyBlock code={tag} lang="shell" title={publicId ? "Votre balise" : "Exemple de balise"} />
        {!publicId ? (
          <p className="mt-2 text-xs text-fg-muted">Créez d&apos;abord votre widget (étape 1) : votre propre balise s&apos;affichera ici.</p>
        ) : null}
      </div>

      <div className="rounded-2xl border border-border bg-bg">
        <div role="tablist" aria-label="Votre outil" className="scrollbar-none flex gap-1 overflow-x-auto border-b border-border p-1.5">
          {PLATFORMS.map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={platform === name}
              onClick={() => setPlatform(name)}
              className="shrink-0 rounded-full px-3 py-1.5 text-xs font-medium whitespace-nowrap text-fg-muted transition hover:text-fg aria-selected:bg-fg aria-selected:text-bg"
            >
              {name}
            </button>
          ))}
        </div>
        <div role="tabpanel" className="flex flex-col gap-4 p-4 sm:p-5">
          <ol className="flex flex-col gap-3">
            {guide.steps.map((step, i) => (
              <li key={i} className="flex gap-3 text-sm leading-relaxed">
                <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-fg/[0.07] font-mono text-[11px] font-semibold text-fg">
                  {i + 1}
                </span>
                <span className="text-fg-muted">{step}</span>
              </li>
            ))}
          </ol>
          {platform === "React / Next.js" ? <CopyBlock code={nextSnippet(scriptUrl, id)} lang="js" title="app/layout.tsx" /> : null}
          {guide.note ? <p className="rounded-xl bg-fg/[0.04] px-3 py-2 text-xs leading-relaxed text-fg-muted">{guide.note}</p> : null}
        </div>
      </div>
    </div>
  );
}
