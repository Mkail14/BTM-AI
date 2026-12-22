"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FileText, ImagePlus, Printer, RotateCcw, X } from "lucide-react";
import { BASE_CSS, blockIn, CV_HTML_BLOCK, cvShell, fillFields, fitScale, PAGE_HEIGHT, PAGE_WIDTH, parseCvHtml, unfillFields } from "@/lib/cv/html";
import { cvFileName, EMPTY_CONTACT, type CvContact } from "@/lib/cv/model";
import { pdfBase64 } from "@/lib/attestation/pdf-base64";
import { DRIVE_UPLOAD_MESSAGES, uploadToDrive } from "@/lib/drive/upload";
import { APP_USER_AGENT } from "@/components/ui/ThemeScript";
import { useMessageInfo } from "./message-context";
import { useCvReveal } from "./useCvReveal";

/**
 * CV copié d'un modèle (bloc ```cv-html```) : une page HTML dessinée par Tamilya, sans limite de
 * mise en page (colonnes, formes, icônes, jauges, photo). Elle s'affiche dans un cadre sans
 * scripts, se dessine pendant que Tamilya écrit, puis se corrige directement sur la feuille
 * (clic dans un texte). Le PDF A4 est fait sur l'appareil, tel qu'on le voit.
 *
 * Nom, coordonnées et photo restent sur l'appareil : Tamilya n'écrit que {{prenom}}, {{photo}}…
 */

const PERSONA = "var(--persona,var(--accent))";
const STORE = "tamilya:cv-coordonnees";
const PHOTO_STORE = "tamilya:cv-photo";
const EDITS_STORE = "tamilya:cv-html-retouches:";
/** Netteté du PDF : 2,5 points d'image par point de la page (environ 240 points par pouce). */
const PDF_SCALE = 2.5;

function readJson<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") as T | null;
  } catch {
    return null;
  }
}

function store(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Stockage plein ou interdit : vaut pour cette visite.
  }
}

/** Photo d'identité réduite (600 px au plus, JPEG) : légère à garder sur l'appareil. */
async function photoOf(file: File): Promise<string | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas.toDataURL("image/jpeg", 0.88);
  } catch {
    return null;
  }
}

/** Pose le style et la page dans le cadre (html null : la page ne change pas), corrigeable ou non. */
function paint(doc: Document, css: string, html: string | null, editable: boolean) {
  const style = doc.getElementById("cv-css");
  if (style && style.textContent !== css) style.textContent = css;
  if (html !== null) doc.body.innerHTML = `<div class="cv-fit">${html}</div>`;
  doc.body.contentEditable = editable ? "true" : "false";
  // Pas d'outils d'écriture du navigateur sur la feuille (« Aide à la rédaction », « Réécrire »,
  // correcteurs) : ils proposaient de réécrire le CV à chaque sélection (essai du 2026-12-23).
  doc.body.spellcheck = false;
  for (const [name, value] of [["writingsuggestions", "false"], ["autocorrect", "off"], ["autocapitalize", "off"], ["data-gramm", "false"], ["data-gramm_editor", "false"], ["data-enable-grammarly", "false"]]) {
    doc.body.setAttribute(name, value);
  }
}

/** Mise en forme du texte choisi sur la feuille (comme dans Word) ; l'événement input enregistre. */
function format(doc: Document, command: "bold" | "italic" | "underline" | "delete") {
  doc.execCommand(command);
}

/** Barre de mise en forme : place du texte choisi, en points de la feuille (réduite à l'affichage). */
type Bar = { top: number; left: number };
function barFor(doc: Document): Bar | null {
  const selection = doc.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount || !doc.body.contains(selection.anchorNode)) return null;
  const rect = selection.getRangeAt(0).getBoundingClientRect();
  if (!rect.width && !rect.height) return null;
  return { top: rect.top, left: rect.left + rect.width / 2 };
}

/** La page écrite par Tamilya (dans .cv-fit), sans l'enveloppe d'ajustement. */
const pageOf = (doc: Document) => doc.querySelector<HTMLElement>(".cv-fit");
const pageHtml = (doc: Document) => pageOf(doc)?.innerHTML ?? doc.body.innerHTML;

/**
 * Remplit juste la feuille A4 : la page est agrandie si elle laisse du blanc en bas (jusqu'à
 * 145 %), réduite si elle déborde (jusqu'à 80 %), en gardant toute la largeur. Demande de
 * l'utilisateur (2026-12-23) : « à la moitié du CV y a du vide ». Pendant la mesure, les hauteurs
 * minimales du modèle (min-height: 1123px) sont ignorées ; ensuite, le cadre de la page reprend
 * la hauteur de la feuille, pour que ses colonnes de couleur descendent jusqu'en bas.
 */
function fitSheet(doc: Document) {
  const page = pageOf(doc);
  const rules = doc.getElementById("cv-fit-css");
  if (!page || !rules) return;
  // La page prend la largeur de .cv-fit, même si son style la fixe à 794 px (sinon elle déborderait à droite).
  const width = ".cv-fit > * { width: auto !important; max-width: none !important; margin-left: 0 !important; margin-right: 0 !important }";
  rules.textContent = `.cv-fit, .cv-fit * { min-height: 0 !important } ${width}`;
  page.style.transform = "";
  const heightAt = (z: number) => {
    page.style.width = `${PAGE_WIDTH / z}px`;
    return page.scrollHeight * z;
  };
  const z = fitScale(heightAt);
  const tall = Math.ceil(Math.max(PAGE_HEIGHT, heightAt(z)) / z);
  page.style.width = `${PAGE_WIDTH / z}px`;
  page.style.transform = z === 1 ? "" : `scale(${z})`;
  rules.textContent = `${width} .cv-fit { min-height: ${tall}px } .cv-fit > :only-child { min-height: ${tall}px; box-sizing: border-box }`;
}

/** Impression du navigateur, la feuille figée le temps de l'impression (le titre nomme le PDF). */
function printSheet(doc: Document, view: Window, title: string) {
  doc.title = title;
  doc.body.contentEditable = "false";
  try {
    view.print();
  } finally {
    doc.body.contentEditable = "true";
  }
}

/** Hauteur réelle de la feuille dessinée (une page au moins). */
const sheetHeight = (doc: Document) => Math.max(PAGE_HEIGHT, doc.body.scrollHeight, doc.documentElement.scrollHeight);

/**
 * La feuille en PDF : dessinée en image par le navigateur (SVG foreignObject → canvas), une image
 * par page A4. Les cases vides (« Téléphone » en pâle) n'y sont pas.
 */
async function sheetToPdf(doc: Document, title: string): Promise<Uint8Array> {
  const height = sheetHeight(doc);
  const pages = Math.max(1, Math.ceil((height - 8) / PAGE_HEIGHT));
  const body = doc.createElement("div");
  body.className = "cv-body";
  body.innerHTML = doc.body.innerHTML;
  body.querySelectorAll(".cv-empty").forEach((el) => el.remove());
  body.querySelectorAll("[contenteditable]").forEach((el) => el.removeAttribute("contenteditable"));
  const root = doc.createElement("div");
  root.className = "cv-root";
  const style = doc.createElement("style");
  style.textContent = `${BASE_CSS}\n${doc.getElementById("cv-css")?.textContent ?? ""}\n${doc.getElementById("cv-fit-css")?.textContent ?? ""}`;
  root.append(style, body);
  const xhtml = new XMLSerializer().serializeToString(root);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${PAGE_WIDTH}" height="${pages * PAGE_HEIGHT}"><foreignObject x="0" y="0" width="100%" height="100%">${xhtml}</foreignObject></svg>`;
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();

  const { PDFDocument } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  pdf.setTitle(title || "CV");
  pdf.setCreator("Tamilya");
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(PAGE_WIDTH * PDF_SCALE);
  canvas.height = Math.round(PAGE_HEIGHT * PDF_SCALE);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas");
  for (let index = 0; index < pages; index += 1) {
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, -index * canvas.height, canvas.width, pages * canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.95));
    if (!blob) throw new Error("image");
    const embedded = await pdf.embedJpg(new Uint8Array(await blob.arrayBuffer()));
    const page = pdf.addPage([595.28, 841.89]);
    page.drawImage(embedded, { x: 0, y: 0, width: 595.28, height: 841.89 });
  }
  return pdf.save();
}

export function CvHtmlCard({ spec }: { spec: string }) {
  const message = useMessageInfo();
  const typed = spec.replace(/\r/g, "");
  const block = (message?.content ? blockIn(message.content, CV_HTML_BLOCK) : null) ?? { text: typed, closed: true };
  const source = block.text.replace(/\r/g, "");
  const shownCount = useCvReveal(source, block.closed, Boolean(message?.fresh));
  const writing = !block.closed || shownCount < source.trimEnd().length;
  const cv = parseCvHtml(writing ? source.slice(0, shownCount) : source, { partial: writing });
  const progress = source.length ? Math.min(1, shownCount / source.length) : 0;

  const [contact, setContact] = useState<CvContact>(() => ({
    ...EMPTY_CONTACT,
    ...(typeof window === "undefined" ? {} : Object.fromEntries(Object.entries(readJson<Partial<CvContact>>(STORE) ?? {}).filter(([, v]) => typeof v === "string" && v))),
  }));
  const [photo, setPhoto] = useState<string | null>(() => (typeof window === "undefined" ? null : (localStorage.getItem(PHOTO_STORE) ?? null)));
  const editsKey = message?.id ? EDITS_STORE + message.id : null;
  // Retouches faites sur la feuille (le HTML, cases remises en {{…}}), gardées sur l'appareil.
  const [savedEdits] = useState(() => (typeof window === "undefined" || !editsKey ? null : localStorage.getItem(editsKey)));
  const edited = useRef<string | null>(savedEdits);
  const [hasEdits, setHasEdits] = useState(savedEdits !== null);
  const [resets, setResets] = useState(0);

  const frame = useRef<HTMLIFrameElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const shown = useRef<string | null>(null);
  const [ready, setReady] = useState(false);
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(PAGE_HEIGHT);
  const [bar, setBar] = useState<Bar | null>(null);

  const [file, setFile] = useState<{ url: string; name: string; blob: Blob } | null>(null);
  const fileUrl = useRef<string | null>(null);
  const [building, setBuilding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [banked, setBanked] = useState<"sending" | "done" | string | null>(null);
  const shell = useMemo(() => cvShell(), []);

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

  // La feuille n'existe qu'une fois le titre ou la page arrivés (avant : « Tamilya prend une feuille… »).
  const hasSheet = cv !== null;
  // La page vide du cadre peut être prête avant que React n'écoute son chargement.
  useEffect(() => {
    if (frame.current?.contentDocument?.body?.classList.contains("cv-body")) setReady(true);
  }, [hasSheet]);

  // Largeur de la carte : la feuille (794 px) est réduite pour y tenir.
  useLayoutEffect(() => {
    const el = holder.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    setWidth(el.clientWidth);
    return () => observer.disconnect();
    // Mesurée dès que la feuille apparaît : un CV reçu en direct commence sans feuille.
  }, [hasSheet]);

  const css = cv?.css ?? "";
  const body = cv?.body ?? "";
  // La feuille : style et page posés dans le cadre. Les retouches en cours ne sont jamais écrasées :
  // la page n'est réécrite que si Tamilya écrit, ou si les coordonnées, la photo ou « Revenir » changent.
  useEffect(() => {
    const doc = frame.current?.contentDocument;
    if (!ready || !doc?.body) return;
    const html = fillFields(!writing && edited.current !== null ? edited.current : body, contact, photo);
    paint(doc, css, shown.current !== html ? html : null, !writing);
    shown.current = html;
    fitSheet(doc);
    setHeight(sheetHeight(doc));
  }, [ready, css, body, contact, photo, writing, resets]);

  // Corrections tapées sur la feuille : gardées sur l'appareil, et le PDF est à refaire.
  useEffect(() => {
    const doc = frame.current?.contentDocument;
    if (!ready || !doc || writing) return;
    let timer = 0;
    const onInput = () => {
      setFile(null);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        edited.current = unfillFields(pageHtml(doc));
        shown.current = pageHtml(doc);
        fitSheet(doc);
        setHasEdits(true);
        if (editsKey) store(editsKey, edited.current);
        setHeight(sheetHeight(doc));
      }, 300);
    };
    // Texte choisi sur la feuille : la petite barre de mise en forme apparaît au-dessus.
    const onSelection = () => setBar(barFor(doc));
    doc.addEventListener("input", onInput);
    doc.addEventListener("selectionchange", onSelection);
    return () => {
      window.clearTimeout(timer);
      doc.removeEventListener("input", onInput);
      doc.removeEventListener("selectionchange", onSelection);
    };
  }, [ready, writing, editsKey]);

  if (!cv) {
    return writing ? (
      <div className="not-prose my-3 flex items-center gap-2 rounded-2xl border border-border bg-bg px-4 py-3 text-sm text-fg-muted">
        <FileText size={16} aria-hidden="true" className="shrink-0 animate-pulse text-accent" />
        Tamilya prend une feuille…
      </div>
    ) : null;
  }

  const saveContact = (next: CvContact) => {
    setContact(next);
    setFile(null);
    store(STORE, JSON.stringify(next));
  };

  const savePhoto = (next: string | null) => {
    setPhoto(next);
    setFile(null);
    store(PHOTO_STORE, next);
  };

  const reset = () => {
    edited.current = null;
    if (editsKey) store(editsKey, null);
    setHasEdits(false);
    setFile(null);
    shown.current = null;
    setResets((n) => n + 1);
  };

  const named = Boolean(contact.firstName.trim() && contact.lastName.trim());
  const pages = Math.max(1, Math.ceil((height - 8) / PAGE_HEIGHT));
  const scale = width ? Math.min(1, width / PAGE_WIDTH) : 0;

  // Application Android : elle ne peut pas ouvrir un lien blob:, elle enregistre le PDF elle-même.
  const saveInApp = typeof window !== "undefined" && Boolean(window.TamilyaFiles?.savePdf);
  const inApp = typeof navigator !== "undefined" && navigator.userAgent.includes(APP_USER_AGENT);
  const oldApp = !saveInApp && inApp;
  const canPrint = !inApp && !saveInApp;
  const wantsPhoto = /\{\{\s*photo\s*\}\}/i.test(body);

  const build = async () => {
    const doc = frame.current?.contentDocument;
    if (!doc) return;
    if (!named) {
      setProblem("Écris ton prénom et ton nom sous le CV.");
      return;
    }
    setBuilding(true);
    setProblem(null);
    try {
      const bytes = await sheetToPdf(doc, cv.title ? `CV ${cv.title}` : "CV");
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
      setProblem(canPrint ? "Le PDF n'a pas pu être créé ici. Utilise « Imprimer », puis « Enregistrer en PDF »." : "Le PDF n'a pas pu être créé. Réessaie.");
    } finally {
      setBuilding(false);
    }
  };

  // Impression du navigateur : PDF avec du vrai texte (lu par les logiciels de recrutement).
  const print = () => {
    const doc = frame.current?.contentDocument;
    const view = frame.current?.contentWindow;
    if (!doc || !view) return;
    printSheet(doc, view, cvFileName(contact).replace(/\.pdf$/, ""));
  };

  const primary =
    "flex w-full items-center justify-center rounded-full px-4 py-3 font-medium text-white transition hover:brightness-110 active:scale-[0.99] disabled:opacity-45";
  const field = "w-full min-w-0 rounded-lg border border-border bg-bg px-3 py-2 text-sm outline-none focus:border-[var(--persona,var(--accent))]";

  return (
    <section aria-label={writing ? "CV en cours d'écriture" : "CV"} aria-busy={writing} className="not-prose my-3 overflow-clip rounded-2xl border border-border bg-bg text-sm">
      <div className="flex items-center gap-2 border-b border-border px-4 py-3">
        <FileText size={16} aria-hidden="true" className={`shrink-0 text-accent ${writing ? "animate-pulse" : ""}`} />
        <p className="min-w-0 flex-1 truncate font-semibold">{writing ? "Tamilya dessine ton CV" : cv.title ? `CV : ${cv.title}` : "Ton CV"}</p>
        {!writing && hasEdits ? (
          <button type="button" onClick={reset} className="flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-xs text-fg-muted hover:bg-bg-muted" title="Revenir au CV écrit par Tamilya">
            <RotateCcw size={13} aria-hidden="true" />
            Revenir
          </button>
        ) : null}
      </div>
      <div aria-hidden="true" className="h-0.5 bg-border/40 transition-opacity duration-500" style={{ opacity: writing ? 1 : 0 }}>
        <div className="h-full transition-[width] duration-200 ease-linear" style={{ width: `${Math.round(progress * 100)}%`, background: PERSONA }} />
      </div>
      <div className="bg-bg-subtle p-3 sm:p-4">
        <div ref={holder} className="mx-auto w-full" style={{ maxWidth: PAGE_WIDTH }}>
          <div className="relative overflow-hidden bg-white shadow-[0_2px_12px_-4px_rgb(0_0_0/0.25)]" style={{ height: scale ? height * scale : undefined, aspectRatio: scale ? undefined : `${PAGE_WIDTH} / ${PAGE_HEIGHT}` }}>
            <iframe
              ref={frame}
              title="CV"
              srcDoc={shell}
              // Sans « allow-scripts » : rien ne s'exécute dans la page écrite par Tamilya.
              sandbox="allow-same-origin allow-modals"
              onLoad={() => setReady(true)}
              className="absolute top-0 left-0 origin-top-left border-0"
              style={{ width: PAGE_WIDTH, height, transform: `scale(${scale})`, visibility: scale ? "visible" : "hidden" }}
            />
            {bar && !writing ? (
              <div
                role="toolbar"
                aria-label="Mise en forme du texte choisi"
                className="absolute z-10 flex -translate-x-1/2 items-center gap-0.5 rounded-xl border border-border bg-bg/95 p-1 text-fg shadow-lg backdrop-blur"
                style={{ top: Math.max(0, bar.top * scale - 44), left: bar.left * scale }}
                // Garder le texte choisi : le clic sur un bouton ne doit pas le désélectionner.
                onMouseDown={(e) => e.preventDefault()}
              >
                {(
                  [
                    ["bold", "Gras", <span key="b" className="font-bold">G</span>],
                    ["italic", "Italique", <span key="i" className="italic">I</span>],
                    ["underline", "Souligné", <span key="u" className="underline">S</span>],
                    ["delete", "Effacer le texte choisi", <span key="d" className="text-xs">Effacer</span>],
                  ] as const
                ).map(([command, label, icon]) => (
                  <button
                    key={command}
                    type="button"
                    title={label}
                    aria-label={label}
                    onClick={() => {
                      const doc = frame.current?.contentDocument;
                      if (doc) format(doc, command);
                    }}
                    className="grid h-8 min-w-8 place-items-center rounded-lg px-2 text-sm hover:bg-bg-muted"
                  >
                    {icon}
                  </button>
                ))}
              </div>
            ) : null}
            {/* Fin de chaque page A4, en pointillés : ce qui dépasse part sur la page suivante. */}
            {!writing && pages > 1
              ? Array.from({ length: pages - 1 }, (_, i) => (
                  <div key={i} aria-hidden="true" className="pointer-events-none absolute inset-x-0 border-t border-dashed border-danger/60" style={{ top: (i + 1) * PAGE_HEIGHT * scale }} />
                ))
              : null}
          </div>
        </div>
      </div>
      <div className={writing ? "hidden" : "space-y-3 p-4"}>
        {pages > 1 ? (
          <p className="text-center text-xs text-danger">Le CV fait {pages} pages. Pour qu&apos;il tienne sur une, demande à Tamilya de le raccourcir.</p>
        ) : null}
        {/* Coordonnées et photo : restent sur l'appareil, jamais envoyées à l'IA. */}
        <div className="grid grid-cols-2 gap-2">
          <input aria-label="Prénom" placeholder="Prénom" autoComplete="given-name" value={contact.firstName} onChange={(e) => saveContact({ ...contact, firstName: e.target.value })} className={field} />
          <input aria-label="Nom" placeholder="Nom" autoComplete="family-name" value={contact.lastName} onChange={(e) => saveContact({ ...contact, lastName: e.target.value })} className={field} />
          <input aria-label="Téléphone" placeholder="Téléphone" type="tel" autoComplete="tel" value={contact.phone} onChange={(e) => saveContact({ ...contact, phone: e.target.value })} className={field} />
          <input aria-label="Ville" placeholder="Ville" autoComplete="address-level2" value={contact.city} onChange={(e) => saveContact({ ...contact, city: e.target.value })} className={field} />
          <input aria-label="E-mail" placeholder="E-mail" type="email" autoComplete="email" value={contact.email} onChange={(e) => saveContact({ ...contact, email: e.target.value })} className={`${field} col-span-2`} />
        </div>
        {wantsPhoto ? (
          <div className="flex items-center gap-2">
            <label className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-full border border-border px-4 py-2 text-sm font-medium hover:bg-bg-muted">
              <ImagePlus size={16} aria-hidden="true" />
              {photo ? "Changer la photo" : "Ajouter ma photo"}
              <input
                type="file"
                accept="image/*"
                hidden
                onChange={async (e) => {
                  const picked = e.target.files?.[0];
                  e.target.value = "";
                  if (!picked) return;
                  const data = await photoOf(picked);
                  if (data) savePhoto(data);
                  else setProblem("Cette image ne s'ouvre pas. Essaie une photo en JPEG ou PNG.");
                }}
              />
            </label>
            {photo ? (
              <button type="button" onClick={() => savePhoto(null)} className="flex items-center gap-1 rounded-full px-3 py-2 text-xs text-fg-muted hover:bg-bg-muted">
                <X size={14} aria-hidden="true" />
                Retirer
              </button>
            ) : null}
          </div>
        ) : null}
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
        {canPrint ? (
          <button type="button" onClick={print} className="mx-auto flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs text-fg-muted hover:bg-bg-muted">
            <Printer size={14} aria-hidden="true" />
            Imprimer (ou « Enregistrer en PDF » avec du texte sélectionnable)
          </button>
        ) : null}
        {banked === "sending" ? <p className="text-center text-xs text-fg-muted">Rangement dans Mes documents…</p> : null}
        {banked === "done" ? <p className="text-center text-xs text-fg-muted">Rangé dans Mes documents (dossier Travail)</p> : null}
        {banked && banked !== "sending" && banked !== "done" ? (
          <p role="alert" className="text-center text-xs text-danger">
            {banked}
          </p>
        ) : null}
        <p className="text-center text-[11px] text-fg-muted">Clique dans un texte du CV pour le corriger. Relis tout avant d&apos;envoyer.</p>
      </div>
    </section>
  );
}
