"use client";

import { useEffect, useRef, type RefObject } from "react";

/**
 * L'équipe qui construit le CV sous les yeux : jusqu'à 5 curseurs sur la feuille, comme dans un
 * éditeur partagé. « Tamilya » tient la plume, au bout du texte ; les autres arrivent un à un
 * au fil de l'écriture, se posent sur ce qui vient d'être écrit et tracent un trait dessous.
 *
 * Tout se passe hors de React (positions lues à chaque image) : aucun rendu en plus pendant
 * l'écriture. Rien si l'appareil demande moins d'animations.
 */

const CREW: { label: string; color?: string }[] = [
  { label: "Tamilya" },
  { label: "Mise en page", color: "#e4572e" },
  { label: "Couleurs", color: "#2e86de" },
  { label: "Typo", color: "#16a085" },
  { label: "Relecture", color: "#8e44ad" },
];

/** Un aide de plus tous les 3 morceaux écrits, 5 curseurs au plus. */
const PIECES_PER_HELPER = 3;

export function CvCursors({ page, accent }: { page: RefObject<HTMLDivElement | null>; accent: string }) {
  const layer = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = page.current;
    const box = layer.current;
    if (!root || !box || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const cursors = Array.from(box.querySelectorAll<HTMLElement>("[data-cursor]"));
    const shown = cursors.map(() => false);
    const nextMove = cursors.map(() => 0);
    const timers = new Set<number>();
    let frame = 0;

    const place = (el: HTMLElement, x: number, y: number) => {
      el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    };

    // Le trait qu'un aide trace sous ce qu'il vient de regarder.
    const draw = (x: number, y: number, width: number, color: string) => {
      const line = document.createElement("div");
      line.className = "cv-stroke";
      Object.assign(line.style, { left: `${x}px`, top: `${y}px`, width: `${width}px`, background: color });
      line.addEventListener("animationend", () => line.remove());
      box.appendChild(line);
    };

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const base = root.getBoundingClientRect();
      const written = Array.from(root.querySelectorAll<HTMLElement>(".cv-in"));
      const crew = Math.min(cursors.length, 1 + Math.floor(written.length / PIECES_PER_HELPER));

      // Tamilya : au bout du texte, là où le curseur clignote.
      const caret = root.querySelector(".cv-caret")?.getBoundingClientRect();
      if (caret) {
        place(cursors[0], caret.right - base.left + 1, caret.top - base.top + caret.height * 0.55);
        if (!shown[0]) {
          shown[0] = true;
          cursors[0].style.opacity = "1";
        }
      }

      const recent = written.slice(-14);
      for (let i = 1; i < cursors.length; i++) {
        const el = cursors[i];
        if (i >= crew) continue;
        if (!shown[i]) {
          // Arrive par le bord droit de la feuille.
          el.style.transition = "none";
          place(el, base.width + 30, base.height * (0.2 + Math.random() * 0.6));
          void el.offsetWidth;
          el.style.transition = "";
          el.style.opacity = "1";
          shown[i] = true;
          nextMove[i] = now + 60;
        }
        if (now < nextMove[i] || !recent.length) continue;
        const target = recent[Math.floor(Math.random() * recent.length)].getBoundingClientRect();
        if (target.width < 4) continue;
        const left = target.left - base.left;
        const top = target.top - base.top;
        const width = Math.min(target.width, base.width - left - 8);
        const x = left + width * (0.15 + Math.random() * 0.7);
        place(el, x, top + target.height * 0.6);
        nextMove[i] = now + 1100 + Math.random() * 900;
        const color = CREW[i].color ?? accent;
        const timer = window.setTimeout(() => {
          timers.delete(timer);
          draw(left, top + target.height + 1, Math.max(12, width * (0.35 + Math.random() * 0.55)), color);
        }, 700);
        timers.add(timer);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      timers.forEach((t) => clearTimeout(t));
    };
  }, [page, accent]);

  return (
    <div ref={layer} aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      {CREW.map((member, i) => {
        const color = member.color ?? accent;
        return (
          <div key={member.label} data-cursor="" className={i ? "cv-cursor cv-cursor-helper" : "cv-cursor"}>
            <svg width="15" height="18" viewBox="0 0 15 18" style={{ display: "block", filter: "drop-shadow(0 1px 1.5px rgba(0,0,0,0.3))" }}>
              <path d="M1 1 L1 15 L4.8 11.6 L7.6 17 L10 15.8 L7.3 10.6 L12.6 10.6 Z" fill={color} stroke="#fff" strokeWidth="1.3" strokeLinejoin="round" />
            </svg>
            <span className="cv-cursor-label" style={{ background: color }}>
              {member.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}
