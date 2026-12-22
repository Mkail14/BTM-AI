"use client";

import { useState, type ReactNode } from "react";
import { AlignCenter, AlignLeft, AlignRight, Bold, Eraser, Italic, Minus, Plus, RotateCcw, Trash2, Underline, Undo2, X } from "lucide-react";
import { COLORS, FONTS, LAYOUTS, type CvDesign, type CvFont, type CvLayout } from "@/lib/cv/designs";
import { SIZE_STEPS, TEXT_FONTS, type CvStyle, type TextFont } from "@/lib/cv/edits";
import { INK, SOFT } from "@/lib/cv/theme";

/**
 * Barre de mise en forme du CV, compacte, sur une ligne : elle n'apparaît qu'au double-clic sur
 * un texte de la feuille (demande de l'utilisateur, 2026-12-16 : « gros pour rien »).
 * Tout le CV (modèle, police, couleur) puis le texte choisi (police, taille, gras, italique,
 * souligné, couleur, alignement, supprimer). Les boutons ne prennent pas la main : le texte en
 * cours de frappe reste sélectionné.
 */

const LAYOUT_LABEL: Record<CvLayout, string> = {
  classique: "Classique",
  centre: "Centré",
  bandeau: "Bandeau",
  colonne: "Colonne gauche",
  volet: "Colonne droite",
  sombre: "Colonne foncée",
  chrono: "Chronologique",
};
const DESIGN_FONT_LABEL: Record<CvFont, string> = { sans: "Moderne", mixte: "Mixte", serif: "Élégante" };
const TEXT_FONT_LABEL: Record<TextFont, string> = { sans: "Moderne", serif: "Élégante", mono: "Machine" };
const RAINBOW = "conic-gradient(red, yellow, lime, cyan, blue, magenta, red)";

/** Nom du morceau choisi, d'après sa clé (edits.ts). */
export function pieceLabel(key: string): string {
  if (key === "name") return "Nom";
  if (key === "title") return "Titre";
  if (key === "contact") return "Coordonnées";
  if (key === "summary") return "Accroche";
  if (/^s\d+$/.test(key)) return "Rubrique";
  if (/d\d+$/.test(key)) return "Mission";
  if (/e\d+p$/.test(key)) return "Lieu";
  if (/e\d+t$/.test(key)) return "Dates";
  return "Ligne";
}

/** Ce que le texte choisi montre vraiment (gras d'origine compris), lu sur la feuille. */
export type ShownLook = { bold: boolean; italic: boolean; underline: boolean; color: string };

const keep = (e: { preventDefault: () => void }) => e.preventDefault();

function Tool({ label, pressed, onClick, children, disabled }: { label: string; pressed?: boolean; onClick: () => void; children: ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onMouseDown={keep}
      onClick={onClick}
      className={`grid size-8 shrink-0 place-items-center rounded-md transition disabled:opacity-30 ${pressed ? "bg-accent/20 text-fg" : "text-fg-muted hover:bg-bg-subtle hover:text-fg"}`}
    >
      {children}
    </button>
  );
}

/** Pastille de couleur qui ouvre ses choix en dessous. */
function ColorPick({ label, value, colors, onPick, open, setOpen, children }: { label: string; value: string; colors: [string, string][]; onPick: (hex: string) => void; open: boolean; setOpen: (open: boolean) => void; children: ReactNode }) {
  return (
    <div className="relative">
      <button type="button" title={label} aria-label={label} aria-expanded={open} onMouseDown={keep} onClick={() => setOpen(!open)} className="grid size-8 place-items-center rounded-md hover:bg-bg-subtle">
        {children}
      </button>
      {open ? (
        <div role="group" aria-label={label} className="absolute top-9 left-1/2 z-10 flex w-max -translate-x-1/2 items-center gap-1.5 rounded-lg border border-border bg-bg p-2 shadow-lg">
          {colors.map(([hex, name]) => (
            <button
              key={hex + name}
              type="button"
              title={name}
              aria-label={name}
              aria-pressed={value.toLowerCase() === hex.toLowerCase()}
              onMouseDown={keep}
              onClick={() => {
                onPick(hex);
                setOpen(false);
              }}
              className={`size-5 rounded-full transition hover:scale-110 ${value.toLowerCase() === hex.toLowerCase() ? "ring-2 ring-fg ring-offset-1 ring-offset-bg" : ""}`}
              style={{ background: hex, boxShadow: "inset 0 0 0 1px rgba(0,0,0,0.15)" }}
            />
          ))}
          <label title="Autre couleur" className="relative size-5 cursor-pointer overflow-hidden rounded-full" style={{ background: RAINBOW }}>
            <span className="sr-only">Autre couleur</span>
            <input type="color" className="absolute inset-0 cursor-pointer opacity-0" value={value} onChange={(e) => onPick(e.target.value)} />
          </label>
        </div>
      ) : null}
    </div>
  );
}

const select = "h-8 max-w-[8.5rem] rounded-md border-0 bg-transparent px-1.5 text-xs hover:bg-bg-subtle";
const divider = <span aria-hidden="true" className="mx-0.5 h-5 w-px shrink-0 bg-border" />;

export function CvToolbar({
  design,
  setDesign,
  selected,
  style,
  shown,
  setStyle,
  remove,
  canUndo,
  undo,
  canReset,
  reset,
  close,
}: {
  design: CvDesign;
  setDesign: (d: CvDesign) => void;
  selected: string;
  style: CvStyle;
  shown: ShownLook | null;
  setStyle: (change: CvStyle | null) => void;
  remove: () => void;
  canUndo: boolean;
  undo: () => void;
  canReset: boolean;
  reset: () => void;
  close: () => void;
}) {
  const [open, setOpen] = useState<"cv" | "text" | null>(null);
  const size = style.size ?? 1;
  const sizes = (next: number) => setStyle({ ...style, size: Math.round(Math.min(SIZE_STEPS.max, Math.max(SIZE_STEPS.min, next)) * 10) / 10 });
  const align = style.align ?? "left";
  const nextAlign = ({ left: "center", center: "right", right: "left" } as const)[align];
  const AlignIcon = { left: AlignLeft, center: AlignCenter, right: AlignRight }[align];
  const textColor = shown?.color ?? INK;

  return (
    <div role="toolbar" aria-label={`Mise en forme : ${pieceLabel(selected)}`} className="flex flex-wrap items-center gap-0.5 text-sm">
      {/* Tout le CV */}
      <select aria-label="Modèle du CV" className={select} value={design.layout} onChange={(e) => setDesign({ ...design, layout: e.target.value as CvLayout })}>
        {LAYOUTS.map((l) => (
          <option key={l} value={l}>
            {LAYOUT_LABEL[l]}
          </option>
        ))}
      </select>
      <select aria-label="Police du CV" className={select} value={design.font} onChange={(e) => setDesign({ ...design, font: e.target.value as CvFont })}>
        {FONTS.map((f) => (
          <option key={f} value={f}>
            {DESIGN_FONT_LABEL[f]}
          </option>
        ))}
      </select>
      <ColorPick
        label="Couleur du CV"
        value={design.color}
        colors={Object.entries(COLORS).map(([name, hex]) => [hex, name])}
        onPick={(color) => setDesign({ ...design, color })}
        open={open === "cv"}
        setOpen={(o) => setOpen(o ? "cv" : null)}
      >
        <span className="size-4 rounded-full" style={{ background: design.color, boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.3)" }} />
      </ColorPick>
      {divider}

      {/* Le texte choisi */}
      <select aria-label="Police du texte" className={select} value={style.font ?? ""} onChange={(e) => setStyle({ ...style, font: (e.target.value || undefined) as TextFont | undefined })}>
        <option value="">Police</option>
        {TEXT_FONTS.map((f) => (
          <option key={f} value={f}>
            {TEXT_FONT_LABEL[f]}
          </option>
        ))}
      </select>
      <Tool label="Plus petit" disabled={size <= SIZE_STEPS.min} onClick={() => sizes(size - SIZE_STEPS.step)}>
        <Minus size={14} />
      </Tool>
      <span className="w-9 text-center text-xs tabular-nums" aria-label="Taille">
        {Math.round(size * 100)}%
      </span>
      <Tool label="Plus grand" disabled={size >= SIZE_STEPS.max} onClick={() => sizes(size + SIZE_STEPS.step)}>
        <Plus size={14} />
      </Tool>
      <Tool label="Gras (Ctrl+B)" pressed={shown?.bold} onClick={() => setStyle({ ...style, bold: !shown?.bold })}>
        <Bold size={15} />
      </Tool>
      <Tool label="Italique (Ctrl+I)" pressed={shown?.italic} onClick={() => setStyle({ ...style, italic: !shown?.italic })}>
        <Italic size={15} />
      </Tool>
      <Tool label="Souligné (Ctrl+U)" pressed={shown?.underline} onClick={() => setStyle({ ...style, underline: !shown?.underline })}>
        <Underline size={15} />
      </Tool>
      <ColorPick
        label="Couleur du texte"
        value={textColor}
        colors={[
          [INK, "Noir"],
          [SOFT, "Gris"],
          [design.color, "Couleur du CV"],
          ["#ffffff", "Blanc"],
          ["#b42318", "Rouge"],
          ["#1d6fd8", "Bleu"],
        ]}
        onPick={(color) => setStyle({ ...style, color })}
        open={open === "text"}
        setOpen={(o) => setOpen(o ? "text" : null)}
      >
        <span className="flex flex-col items-center leading-none">
          <span className="text-[13px] font-semibold">A</span>
          <span className="mt-px h-1 w-4 rounded-full" style={{ background: textColor, boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.3)" }} />
        </span>
      </ColorPick>
      <Tool label="Alignement" onClick={() => setStyle({ ...style, align: nextAlign })}>
        <AlignIcon size={15} />
      </Tool>
      <Tool label="Enlever la mise en forme" onClick={() => setStyle(null)}>
        <Eraser size={15} />
      </Tool>
      {selected !== "name" && selected !== "contact" ? (
        <Tool label="Supprimer ce texte" onClick={remove}>
          <Trash2 size={15} />
        </Tool>
      ) : null}
      {divider}
      <Tool label="Annuler" disabled={!canUndo} onClick={undo}>
        <Undo2 size={15} />
      </Tool>
      <Tool label="Revenir au CV de Tamilya" disabled={!canReset} onClick={reset}>
        <RotateCcw size={15} />
      </Tool>
      <Tool label="Fermer" onClick={close}>
        <X size={15} />
      </Tool>
    </div>
  );
}
