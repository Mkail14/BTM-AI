import { FileText, Image as ImageIcon } from "lucide-react";
import type { ChatAttachment } from "@/lib/chat/types";

/**
 * Fichiers joints à un message, au-dessus de sa bulle (comme Claude ou ChatGPT) : une vignette
 * pour une image envoyée à l'instant, une carte (pastille du type, nom) pour un PDF, ou pour une
 * image d'une ancienne conversation (son contenu n'est pas gardé, seulement son nom).
 */

const KIND_COLORS: Record<string, string> = { PDF: "#e5484d", PNG: "#3e8ed0", JPG: "#3e8ed0", JPEG: "#3e8ed0", WEBP: "#3e8ed0", HEIC: "#3e8ed0" };

export function MessageFiles({ names, files = [] }: { names: string[]; files?: ChatAttachment[] }) {
  return (
    <div className="mb-1 flex max-w-[88%] flex-wrap justify-end gap-1.5 sm:max-w-[75%]">
      {names.map((name, index) => {
        const file = files.find((one) => one.name === name);
        const image = file?.mimeType.startsWith("image/") ? `data:${file.mimeType};base64,${file.data}` : null;
        if (image) {
          return (
            // eslint-disable-next-line @next/next/no-img-element -- aperçu local (data:), pas d'optimisation possible
            <img key={`${index}-${name}`} src={image} alt={name} title={name} className="h-16 max-w-32 rounded-xl border border-border object-cover opacity-90" />
          );
        }
        const kind = name.match(/\.([a-z0-9]+)$/i)?.[1]?.toUpperCase() ?? "Fichier";
        const isImage = /^(PNG|JPE?G|WEBP|GIF|HEIC)$/.test(kind);
        const color = KIND_COLORS[kind] ?? "var(--persona,var(--accent))";
        return (
          <div key={`${index}-${name}`} title={name} className="flex h-8 max-w-56 items-center gap-1.5 rounded-lg border border-border/70 px-2 text-xs text-fg-muted">
            {isImage ? <ImageIcon size={14} aria-hidden="true" className="shrink-0" style={{ color }} /> : <FileText size={14} aria-hidden="true" className="shrink-0" style={{ color }} />}
            <span className="min-w-0 truncate">{name}</span>
          </div>
        );
      })}
    </div>
  );
}
