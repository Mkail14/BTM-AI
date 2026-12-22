"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { FileText } from "lucide-react";
import { CV_BLOCK } from "@/lib/cv/intent";
import {
  cvFileName,
  EMPTY_CONTACT,
  parseCv,
  type CvContact,
} from "@/lib/cv/model";
import {
  cleanEdits,
  NO_EDITS,
  splitName,
  type CvEdits,
  type CvStyle,
} from "@/lib/cv/edits";
import { pdfBase64 } from "@/lib/attestation/pdf-base64";
import { DRIVE_UPLOAD_MESSAGES, uploadToDrive } from "@/lib/drive/upload";
import { APP_USER_AGENT } from "@/components/ui/ThemeScript";
import { useMessageInfo } from "./message-context";
import { CvPaper, type CvEditor } from "./CvPaper";
import { CvToolbar, type ShownLook } from "./CvToolbar";
import { useCvReveal } from "./useCvReveal";

/**
 * CV écrit par Tamilya dans la conversation (bloc ```cv```) : la feuille se remplit en direct
 * pendant qu'elle écrit, dans son design ; puis elle se retouche sur place, comme dans un
 * traitement de texte (clic sur un texte, barre de mise en forme), et le PDF A4 est fait sur
 * l'appareil, tel qu'on le voit. Les retouches restent sur l'appareil (une par CV).
 *
 * Nom, téléphone, mail et ville ne sont jamais envoyés à Gemini : ils viennent du compte
 * (/api/cv/coordonnees) ou de ce qu'on a tapé la dernière fois (gardé sur l'appareil).
 */

const PERSONA = "var(--persona,var(--accent))";
const FENCE = "```";
const STORE = "tamilya:cv-coordonnees";
const EDITS_STORE = "tamilya:cv-retouches:";
const UNDO_LIMIT = 40;

/** « rgb(26, 69, 107) » lu sur la feuille, en « #1a456b ». */
function hexOf(css: string): string {
  const [r = 0, g = 0, b = 0] = (css.match(/\d+(\.\d+)?/g) ?? []).map(Number);
  return (
    "#" +
    [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")
  );
}

/** Le bloc complet dans la réponse entière (le texte affiché s'écrit encore lettre à lettre). */
function fullBlock(
  content: string | undefined,
  typed: string,
): { text: string; closed: boolean } {
  if (!content) return { text: typed, closed: true };
  const start = content.indexOf(FENCE + CV_BLOCK + "\n");
  if (start < 0) return { text: typed, closed: true };
  const from = start + FENCE.length + CV_BLOCK.length + 1;
  const end = content.indexOf(FENCE, from);
  return end < 0
    ? { text: content.slice(from), closed: false }
    : { text: content.slice(from, end), closed: true };
}

function readStored(): Partial<CvContact> {
  try {
    const value = JSON.parse(
      localStorage.getItem(STORE) ?? "null",
    ) as Partial<CvContact> | null;
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

export function CvCard({ spec }: { spec: string }) {
  const message = useMessageInfo();
  // Le bloc tel qu'il est arrivé ; la feuille l'écrit à son propre rythme (useCvReveal), à l'allure du CV (pauses de réflexion comprises),
  // seulement pour une réponse reçue à l'instant. Une ancienne conversation montre le CV fini.
  const typed = spec.replace(/\r/g, "");
  const block = fullBlock(message?.content, typed);
  const source = block.text.replace(/\r/g, "");
  const shownCount = useCvReveal(
    source,
    block.closed,
    Boolean(message?.fresh),
  );
  const writing = !block.closed || shownCount < source.trimEnd().length;
  const cv = parseCv(writing ? source.slice(0, shownCount) : source, {
    partial: writing,
  });
  const progress = source.length ? Math.min(1, shownCount / source.length) : 0;
  // Ce que Tamilya écrit en ce moment, dit dans l'en-tête de la carte.
  const step = !cv
    ? ""
    : cv.sections.length
      ? (cv.sections.at(-1)?.title ?? "")
      : cv.summary
        ? "Accroche"
        : "En-tête";
  // Coordonnées tapées la dernière fois (gardées sur l'appareil) ; celles du compte complètent plus bas.
  const [contact, setContact] = useState<CvContact>(() => ({
    ...EMPTY_CONTACT,
    ...(typeof window === "undefined"
      ? {}
      : Object.fromEntries(
          Object.entries(readStored()).filter(
            ([, v]) => typeof v === "string" && v,
          ),
        )),
  }));
  const [file, setFile] = useState<{
    url: string;
    name: string;
    blob: Blob;
  } | null>(null);
  const [building, setBuilding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [banked, setBanked] = useState<"sending" | "done" | string | null>(
    null,
  );
  const fileUrl = useRef<string | null>(null);
  const card = useRef<HTMLElement>(null);
  // Retouches faites à la main, l'historique pour « Annuler », et le texte choisi sur la feuille.
  const editsKey = message?.id ? EDITS_STORE + message.id : null;
  // Retouches d'une visite précédente, gardées sur l'appareil.
  const [edits, setEdits] = useState<CvEdits>(() => {
    if (!editsKey || typeof window === "undefined") return NO_EDITS;
    try {
      const raw = localStorage.getItem(editsKey);
      return raw ? cleanEdits(JSON.parse(raw)) : NO_EDITS;
    } catch {
      // Retouches illisibles : on repart du CV écrit par Tamilya.
      return NO_EDITS;
    }
  });
  const [past, setPast] = useState<CvEdits[]>([]);
  const [revisions, setRevisions] = useState<Record<string, number>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const close = () => {
    setSelected(null);
    setActive(null);
  };

  // Clic hors du CV : la barre de mise en forme se range.
  useEffect(() => {
    if (!selected) return;
    const away = (e: PointerEvent) => {
      if (!card.current?.contains(e.target as Node)) {
        setSelected(null);
        setActive(null);
      }
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [selected]);
  const [shown, setShown] = useState<ShownLook | null>(null);

  // Ce que le texte choisi montre vraiment (gras d'origine, couleur du design…), pour la barre :
  // lu sur la feuille une fois dessinée.
  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => {
      const el = selected
        ? card.current?.querySelector<HTMLElement>(".cv-edit[data-on]")
        : null;
      const next: ShownLook | null = el
        ? (() => {
            const css = getComputedStyle(el);
            const line = el.parentElement
              ? getComputedStyle(el.parentElement)
              : css;
            return {
              bold: Number(css.fontWeight) >= 600,
              italic: css.fontStyle === "italic",
              underline:
                css.textDecorationLine.includes("underline") ||
                line.textDecorationLine.includes("underline"),
              color: hexOf(css.color),
            };
          })()
        : null;
      setShown((now) =>
        JSON.stringify(now) === JSON.stringify(next) ? now : next,
      );
    });
    return () => cancelAnimationFrame(frame);
  }, [selected, edits]);

  // Coordonnées : celles tapées la dernière fois, sinon celles du compte. Rien n'écrase une case remplie.
  useEffect(() => {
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
        <FileText
          size={16}
          aria-hidden="true"
          className="shrink-0 animate-pulse text-accent"
        />
        Tamilya prend une feuille…
      </div>
    ) : null;
  }

  const saveContact = (next: CvContact) => {
    setContact(next);
    setFile(null);
    try {
      localStorage.setItem(STORE, JSON.stringify(next));
    } catch {
      // Stockage plein ou interdit : les coordonnées seront simplement à retaper.
    }
  };

  const change = (next: CvEdits) => {
    setPast((list) => [...list.slice(-(UNDO_LIMIT - 1)), edits]);
    setEdits(next);
    setFile(null);
    if (!editsKey) return;
    try {
      localStorage.setItem(editsKey, JSON.stringify(next));
    } catch {
      // Stockage plein : les retouches valent pour cette visite.
    }
  };
  const bump = (key: string) =>
    setRevisions((r) => ({ ...r, [key]: (r[key] ?? 0) + 1 }));

  const editor: CvEditor = {
    selected,
    active,
    revisions,
    select: (styleKey, key) => {
      setSelected(styleKey);
      setActive(key);
    },
    close,
    commit: (key, value) => {
      bump(key);
      // Le nom va avec les coordonnées : il sert aussi au nom du fichier, et aux prochains CV.
      if (key === "name") saveContact({ ...contact, ...splitName(value) });
      else change({ ...edits, text: { ...edits.text, [key]: value } });
    },
    shortcut: (key, what) => {
      const style = edits.style[key] ?? {};
      change({
        ...edits,
        style: { ...edits.style, [key]: { ...style, [what]: !shown?.[what] } },
      });
    },
  };

  const setStyle = (next: CvStyle | null) => {
    if (!selected) return;
    const style = { ...edits.style };
    if (next) style[selected] = next;
    else delete style[selected];
    change({ ...edits, style });
  };

  const undo = () => {
    const previous = past.at(-1);
    if (!previous) return;
    setPast((list) => list.slice(0, -1));
    setEdits(previous);
    setFile(null);
    setRevisions((r) =>
      Object.fromEntries(
        Object.entries({ ...r, ...previous.text, ...edits.text }).map(([k]) => [
          k,
          (r[k] ?? 0) + 1,
        ]),
      ),
    );
    if (editsKey) {
      try {
        localStorage.setItem(editsKey, JSON.stringify(previous));
      } catch {
        // Sans stockage, l'annulation vaut pour cette visite.
      }
    }
  };

  const named = Boolean(contact.firstName.trim() && contact.lastName.trim());

  const build = async () => {
    if (!named) {
      setProblem(
        "Double-clique sur « Prénom NOM » en haut du CV et écris ton prénom et ton nom.",
      );
      return;
    }
    setBuilding(true);
    setProblem(null);
    try {
      // Bibliothèque PDF chargée seulement ici : elle est lourde et sert rarement.
      const { buildCvPdf } = await import("@/lib/cv/pdf");
      const bytes = await buildCvPdf(cv, contact, edits);
      const blob = new Blob([new Uint8Array(bytes)], {
        type: "application/pdf",
      });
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
        const failed = await uploadToDrive(
          new File([blob], created.name, { type: "application/pdf" }),
          "travail",
        );
        setBanked(failed ? DRIVE_UPLOAD_MESSAGES[failed] : "done");
      }
    } catch {
      setProblem("Le PDF n'a pas pu être créé. Réessaie.");
    } finally {
      setBuilding(false);
    }
  };

  // Application Android : elle ne peut pas ouvrir un lien blob:, elle enregistre le PDF elle-même.
  const saveInApp =
    typeof window !== "undefined" && Boolean(window.TamilyaFiles?.savePdf);
  const oldApp =
    !saveInApp &&
    typeof navigator !== "undefined" &&
    navigator.userAgent.includes(APP_USER_AGENT);
  const primary =
    "flex w-full items-center justify-center rounded-full px-4 py-3 font-medium text-white transition hover:brightness-110 active:scale-[0.99] disabled:opacity-45";

  return (
    <section
      ref={card}
      aria-label={writing ? "CV en cours d'écriture" : "CV"}
      aria-busy={writing}
      className="not-prose my-3 overflow-clip rounded-2xl border border-border bg-bg text-sm"
    >
      <div className="flex items-center gap-2 border-b border-border px-4 py-3">
        <FileText
          size={16}
          aria-hidden="true"
          className={`shrink-0 text-accent ${writing ? "animate-pulse" : ""}`}
        />
        <p className="min-w-0 flex-1 truncate font-semibold">
          {writing ? (
            <>
              Tamilya écrit ton CV
              {step ? (
                <span className="font-normal text-fg-muted"> · {step}</span>
              ) : null}
            </>
          ) : cv.title ? (
            `CV : ${cv.title}`
          ) : (
            "Ton CV"
          )}
        </p>
      </div>
      {/* Avancement de l'écriture : un trait fin sous l'en-tête, qui disparaît une fois fini. */}
      <div
        aria-hidden="true"
        className="h-0.5 bg-border/40 transition-opacity duration-500"
        style={{ opacity: writing ? 1 : 0 }}
      >
        <div
          className="h-full transition-[width] duration-200 ease-linear"
          style={{
            width: `${Math.round(progress * 100)}%`,
            background: PERSONA,
          }}
        />
      </div>
      {/* Barre de mise en forme : au double-clic sur un texte, posée par-dessus le haut de la feuille
          (rien ne bouge), et collée sous l'en-tête de la conversation pendant qu'on fait défiler. */}
      {!writing && selected ? (
        <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-[15] h-0">
          <div className="absolute inset-x-2 top-2 rounded-xl border border-border bg-bg/95 px-1.5 py-1 shadow-lg backdrop-blur">
            <CvToolbar
              close={close}
              design={edits.design ?? cv.design}
              setDesign={(design) => change({ ...edits, design })}
              selected={selected}
              style={(selected && edits.style[selected]) || {}}
              shown={shown}
              setStyle={setStyle}
              remove={() => {
                if (!selected) return;
                editor.commit(selected, "");
                close();
              }}
              canUndo={past.length > 0}
              undo={undo}
              canReset={
                edits !== NO_EDITS &&
                (Object.keys(edits.text).length > 0 ||
                  Object.keys(edits.style).length > 0 ||
                  Boolean(edits.design))
              }
              reset={() => {
                setRevisions((r) =>
                  Object.fromEntries(
                    Object.keys(edits.text).map((k) => [k, (r[k] ?? 0) + 1]),
                  ),
                );
                change(NO_EDITS);
              }}
            />
          </div>
        </div>
      ) : null}
      <div
        className="bg-bg-subtle p-3 sm:p-4"
        onMouseDown={(e) => {
          // Clic à côté des textes : plus rien de choisi.
          if (!(e.target as HTMLElement).closest(".cv-edit")) close();
        }}
      >
        {/* Pendant l'écriture, la feuille entière tient à l'écran (on la voit se construire) ; puis elle s'agrandit. */}
        <div
          className="mx-auto transition-[max-width] duration-700 ease-out"
          style={{
            maxWidth: writing
              ? "min(100%, calc(62dvh * 595.28 / 841.89))"
              : "100%",
          }}
        >
          <CvPaper
            cv={cv}
            contact={contact}
            writing={writing}
            edits={writing ? NO_EDITS : edits}
            editor={writing ? undefined : editor}
          />
        </div>
      </div>
      {/* Coordonnées et PDF : une fois le CV entièrement écrit. */}
      <div className={writing ? "hidden" : "space-y-3 p-4"}>
        {problem ? (
          <p role="alert" className="text-center text-xs text-danger">
            {problem}
          </p>
        ) : null}
        {!file ? (
          <button
            type="button"
            disabled={building}
            onClick={() => void build()}
            className={primary}
            style={{ background: PERSONA }}
          >
            {building ? "Création…" : "Créer le PDF"}
          </button>
        ) : saveInApp ? (
          <button
            type="button"
            onClick={() =>
              void file.blob
                .arrayBuffer()
                .then((buffer) =>
                  window.TamilyaFiles?.savePdf?.(
                    file.name,
                    pdfBase64(new Uint8Array(buffer)),
                  ),
                )
            }
            className={primary}
            style={{ background: PERSONA }}
          >
            Enregistrer le PDF
          </button>
        ) : oldApp ? (
          <p role="alert" className="text-center text-xs text-danger">
            Mets à jour l&apos;application Tamilya pour enregistrer ce document,
            ou ouvre tamilya.yt dans ton navigateur.
          </p>
        ) : (
          <a
            href={file.url}
            download={file.name}
            className={primary}
            style={{ background: PERSONA }}
          >
            Télécharger le PDF
          </a>
        )}
        {banked === "sending" ? (
          <p className="text-center text-xs text-fg-muted">
            Rangement dans Mes documents…
          </p>
        ) : null}
        {banked === "done" ? (
          <p className="text-center text-xs text-fg-muted">
            Rangé dans Mes documents (dossier Travail)
          </p>
        ) : null}
        {banked && banked !== "sending" && banked !== "done" ? (
          <p role="alert" className="text-center text-xs text-danger">
            {banked}
          </p>
        ) : null}
        <p className="text-center text-[11px] text-fg-muted">
          Double-clique sur un texte du CV pour le modifier. Relis tout avant
          d&apos;envoyer.
        </p>
      </div>
    </section>
  );
}
