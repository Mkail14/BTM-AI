"use client";

import { useEffect, useId, useRef, useState } from "react";
import { FileText } from "lucide-react";
import { CV_BLOCK } from "@/lib/cv/intent";
import { cvFileName, EMPTY_CONTACT, parseCv, type CvContact } from "@/lib/cv/model";
import { pdfBase64 } from "@/lib/attestation/pdf-base64";
import { DRIVE_UPLOAD_MESSAGES, uploadToDrive } from "@/lib/drive/upload";
import { APP_USER_AGENT } from "@/components/ui/ThemeScript";
import { useMessageInfo } from "./message-context";
import { CvPaper } from "./CvPaper";

/**
 * CV écrit par Tamilya dans la conversation (bloc ```cv```) : la feuille se remplit en direct
 * pendant qu'elle écrit, dans son design ; puis les coordonnées à compléter et le PDF A4,
 * fait sur l'appareil.
 *
 * Nom, téléphone, mail et ville ne sont jamais envoyés à Gemini : ils viennent du compte
 * (/api/cv/coordonnees) ou de ce qu'on a tapé la dernière fois (gardé sur l'appareil).
 */

const PERSONA = "var(--persona,var(--accent))";
const FENCE = "```";
const STORE = "tamilya:cv-coordonnees";

/** Le bloc complet dans la réponse entière (le texte affiché s'écrit encore lettre à lettre). */
function fullBlock(content: string | undefined, typed: string): { text: string; closed: boolean } {
  if (!content) return { text: typed, closed: true };
  const start = content.indexOf(FENCE + CV_BLOCK + "\n");
  if (start < 0) return { text: typed, closed: true };
  const from = start + FENCE.length + CV_BLOCK.length + 1;
  const end = content.indexOf(FENCE, from);
  return end < 0 ? { text: content.slice(from), closed: false } : { text: content.slice(from, end), closed: true };
}

function readStored(): Partial<CvContact> {
  try {
    const value = JSON.parse(localStorage.getItem(STORE) ?? "null") as Partial<CvContact> | null;
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

export function CvCard({ spec }: { spec: string }) {
  const message = useMessageInfo();
  // Ce qui est déjà écrit à l'écran (lettre à lettre) ; la réponse entière seulement une fois tout écrit.
  const typed = spec.replace(/\r/g, "");
  const block = fullBlock(message?.content, typed);
  const writing = !block.closed || typed.trimEnd().length < block.text.trimEnd().length;
  const cv = parseCv(writing ? typed : block.text, { partial: writing });
  const uid = useId();
  const [contact, setContact] = useState<CvContact>(EMPTY_CONTACT);
  const [file, setFile] = useState<{ url: string; name: string; blob: Blob } | null>(null);
  const [building, setBuilding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [banked, setBanked] = useState<"sending" | "done" | string | null>(null);
  const fileUrl = useRef<string | null>(null);

  // Coordonnées : celles tapées la dernière fois, sinon celles du compte. Rien n'écrase une case remplie.
  useEffect(() => {
    const stored = readStored();
    setContact((c) => ({ ...c, ...Object.fromEntries(Object.entries(stored).filter(([, v]) => typeof v === "string" && v)) }));
    let alive = true;
    void fetch("/api/cv/coordonnees", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { contact?: Partial<CvContact> } | null) => {
        if (!alive || !data?.contact) return;
        setContact((c) => {
          const next = { ...c };
          for (const key of Object.keys(EMPTY_CONTACT) as (keyof CvContact)[]) {
            const value = data.contact?.[key];
            if (!next[key] && typeof value === "string") next[key] = value;
          }
          return next;
        });
      })
      .catch(() => {});
    return () => {
      alive = false;
      if (fileUrl.current) URL.revokeObjectURL(fileUrl.current);
    };
  }, []);

  if (!cv) {
    // Juste la ligne du design pour l'instant : la feuille arrive avec le titre.
    return writing ? (
      <div className="not-prose my-3 flex items-center gap-2 rounded-2xl border border-border bg-bg px-4 py-3 text-sm text-fg-muted">
        <FileText size={16} aria-hidden="true" className="shrink-0 animate-pulse text-accent" />
        Tamilya prend une feuille…
      </div>
    ) : null;
  }

  const edit = (key: keyof CvContact, value: string) => {
    const next = { ...contact, [key]: value };
    setContact(next);
    setFile(null);
    try {
      localStorage.setItem(STORE, JSON.stringify(next));
    } catch {
      // Stockage plein ou interdit : les coordonnées seront simplement à retaper.
    }
  };

  const named = Boolean(contact.firstName.trim() && contact.lastName.trim());

  const build = async () => {
    if (!named) {
      setProblem("Écris ton prénom et ton nom.");
      return;
    }
    setBuilding(true);
    setProblem(null);
    try {
      // Bibliothèque PDF chargée seulement ici : elle est lourde et sert rarement.
      const { buildCvPdf } = await import("@/lib/cv/pdf");
      const bytes = await buildCvPdf(cv, contact);
      const blob = new Blob([new Uint8Array(bytes)], { type: "application/pdf" });
      if (fileUrl.current) URL.revokeObjectURL(fileUrl.current);
      fileUrl.current = URL.createObjectURL(blob);
      const created = { url: fileUrl.current, name: cvFileName(contact), blob };
      setFile(created);
      setBanked(null);
      // Drive relié : la copie part toute seule dans Mes documents (dossier Travail).
      const drive = (await fetch("/api/drive", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null)) as { connected?: boolean } | null;
      if (drive?.connected) {
        setBanked("sending");
        const failed = await uploadToDrive(new File([blob], created.name, { type: "application/pdf" }), "travail");
        setBanked(failed ? DRIVE_UPLOAD_MESSAGES[failed] : "done");
      }
    } catch {
      setProblem("Le PDF n'a pas pu être créé. Réessaie.");
    } finally {
      setBuilding(false);
    }
  };

  // Application Android : elle ne peut pas ouvrir un lien blob:, elle enregistre le PDF elle-même.
  const saveInApp = typeof window !== "undefined" && Boolean(window.TamilyaFiles?.savePdf);
  const oldApp = !saveInApp && typeof navigator !== "undefined" && navigator.userAgent.includes(APP_USER_AGENT);
  const primary = "flex w-full items-center justify-center rounded-full px-4 py-3 font-medium text-white transition hover:brightness-110 active:scale-[0.99] disabled:opacity-45";

  const input = (key: keyof CvContact, label: string, options: { type?: string; wide?: boolean; auto?: string } = {}) => (
    <label key={key} htmlFor={`${uid}-${key}`} className={options.wide ? "col-span-2 min-w-0" : "min-w-0"}>
      <span className="block text-xs text-fg-muted">{label}</span>
      <input
        id={`${uid}-${key}`}
        type={options.type ?? "text"}
        autoComplete={options.auto ?? "off"}
        value={contact[key]}
        onChange={(e) => edit(key, e.target.value)}
        className="mt-1 block min-h-11 w-full max-w-full min-w-0 rounded-xl border border-border bg-bg px-3 py-2 text-base"
      />
    </label>
  );

  return (
    <section aria-label={writing ? "CV en cours d'écriture" : "CV"} aria-busy={writing} className="not-prose my-3 overflow-hidden rounded-2xl border border-border bg-bg text-sm">
      <div className="flex items-center gap-2 border-b border-border px-4 py-3">
        <FileText size={16} aria-hidden="true" className={`shrink-0 text-accent ${writing ? "animate-pulse" : ""}`} />
        <p className="min-w-0 flex-1 truncate font-semibold">{writing ? "Tamilya écrit ton CV…" : cv.title ? `CV : ${cv.title}` : "Ton CV"}</p>
      </div>
      <div className="bg-bg-subtle p-3 sm:p-4">
        <CvPaper cv={cv} contact={contact} writing={writing} />
      </div>
      {/* Coordonnées et PDF : une fois le CV entièrement écrit. */}
      <div className={writing ? "hidden" : "space-y-3 p-4"}>
        <fieldset className="grid grid-cols-2 gap-2">
          <legend className="mb-1 text-xs font-medium">Tes coordonnées (elles restent sur ton appareil)</legend>
          {input("firstName", "Prénom", { auto: "given-name" })}
          {input("lastName", "Nom", { auto: "family-name" })}
          {input("phone", "Téléphone", { type: "tel", auto: "tel" })}
          {input("city", "Ville", { auto: "address-level2" })}
          {input("email", "Mail", { type: "email", wide: true, auto: "email" })}
        </fieldset>
        {problem ? (
          <p role="alert" className="text-center text-xs text-danger">
            {problem}
          </p>
        ) : null}
        {!file ? (
          <button type="button" disabled={building} onClick={() => void build()} className={primary} style={{ background: PERSONA }}>
            {building ? "Création…" : "Créer le PDF"}
          </button>
        ) : saveInApp ? (
          <button
            type="button"
            onClick={() => void file.blob.arrayBuffer().then((buffer) => window.TamilyaFiles?.savePdf?.(file.name, pdfBase64(new Uint8Array(buffer))))}
            className={primary}
            style={{ background: PERSONA }}
          >
            Enregistrer le PDF
          </button>
        ) : oldApp ? (
          <p role="alert" className="text-center text-xs text-danger">
            Mets à jour l&apos;application Tamilya pour enregistrer ce document, ou ouvre tamilya.yt dans ton navigateur.
          </p>
        ) : (
          <a href={file.url} download={file.name} className={primary} style={{ background: PERSONA }}>
            Télécharger le PDF
          </a>
        )}
        {banked === "sending" ? <p className="text-center text-xs text-fg-muted">Rangement dans Mes documents…</p> : null}
        {banked === "done" ? <p className="text-center text-xs text-fg-muted">Rangé dans Mes documents (dossier Travail)</p> : null}
        {banked && banked !== "sending" && banked !== "done" ? (
          <p role="alert" className="text-center text-xs text-danger">
            {banked}
          </p>
        ) : null}
        <p className="text-center text-[11px] text-fg-muted">Relis tout avant d&apos;envoyer. Pour changer une ligne, dis-le à Tamilya.</p>
      </div>
    </section>
  );
}
