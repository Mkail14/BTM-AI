"use client";

import { useEffect, useRef, type RefObject } from "react";

/**
 * L'équipe qui construit le CV sous les yeux : jusqu'à 5 curseurs sur la feuille, comme dans un
 * éditeur partagé. « Tamilya » tient la plume, au bout du texte ; les autres arrivent un à un
 * au fil de l'écriture et vont sur des mots précis, chacun selon son rôle.
 *
 * Demande du 2026-12-23 : plus rien de prévisible. Ce que font les curseurs dépend du CV :
 * - Tamilya s'arrête quand l'écriture marque une pause (useCvReveal, rhythm.ts) : « Tamilya
 *   réfléchit… », le curseur hésite et revient sur les derniers mots ;
 * - Mise en page va aux titres des rubriques, Couleurs au texte en couleur, Typo aux mots les
 *   plus longs, Relecture aux dates et aux derniers mots écrits ;
 * - parfois un aide reste coincé sur un mot (« Typo hésite… »), fait des petits allers-retours,
 *   puis le souligne ou l'entoure. Combien de temps il regarde dépend du mot.
 *
 * Tout se passe hors de React (positions lues à chaque image) : aucun rendu en plus pendant
 * l'écriture. Rien si l'appareil demande moins d'animations.
 */

type Role = "plume" | "page" | "couleurs" | "typo" | "relecture";

const CREW: { label: string; role: Role; color?: string }[] = [
  { label: "Tamilya", role: "plume" },
  { label: "Mise en page", role: "page", color: "#e4572e" },
  { label: "Couleurs", role: "couleurs", color: "#2e86de" },
  { label: "Typo", role: "typo", color: "#16a085" },
  { label: "Relecture", role: "relecture", color: "#8e44ad" },
];

/** Un aide de plus tous les 3 morceaux écrits, 5 curseurs au plus. */
const PIECES_PER_HELPER = 3;
/** Au bout du texte sans bouger depuis ce temps : Tamilya réfléchit. */
const THINKING_AFTER_MS = 260;

type Word = { text: string; rect: DOMRect; el: HTMLElement };

/** Les mots d'un morceau de la feuille, avec leur place à l'écran. */
function wordsOf(el: HTMLElement): Word[] {
  const found: Word[] = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node && found.length < 60; node = walker.nextNode()) {
    const value = node.textContent ?? "";
    for (const match of value.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’-]{2,}/gu)) {
      range.setStart(node, match.index);
      range.setEnd(node, match.index + match[0].length);
      const rect = range.getBoundingClientRect();
      if (rect.width > 3) found.push({ text: match[0], rect, el });
    }
  }
  return found;
}

/** Petit nombre tiré d'un mot : le même mot donne toujours le même geste. */
function roll(text: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}

const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];

/** Le mot qu'un aide va regarder, selon son rôle ; null s'il n'y a rien pour lui. */
function choose(role: Role, words: Word[], inkColor: string): Word | null {
  if (!words.length) return null;
  const latest = words.slice(-12);
  switch (role) {
    case "page": {
      const titles = words.filter((w) => w.el.querySelector("h4") || w.el.closest("h4") || /^[\p{Lu}\d\s'’-]+$/u.test(w.text));
      return titles.length && Math.random() < 0.75 ? pick(titles.slice(-6)) : pick(words);
    }
    case "couleurs": {
      const colored = words.filter((w) => {
        const node = w.el.querySelector("h4") ?? w.el;
        return getComputedStyle(node).color !== inkColor;
      });
      return colored.length && Math.random() < 0.7 ? pick(colored.slice(-8)) : pick(words);
    }
    case "typo": {
      const longest = [...words].sort((a, b) => b.text.length - a.text.length).slice(0, 5);
      return Math.random() < 0.7 ? pick(longest) : pick(latest);
    }
    case "relecture": {
      const dates = words.filter((w) => /\d/.test(w.text));
      return dates.length && Math.random() < 0.45 ? pick(dates.slice(-4)) : pick(latest);
    }
    default:
      return pick(words);
  }
}

export function CvCursors({ page, accent }: { page: RefObject<HTMLDivElement | null>; accent: string }) {
  const layer = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = page.current;
    const box = layer.current;
    if (!root || !box || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const cursors = Array.from(box.querySelectorAll<HTMLElement>("[data-cursor]"));
    const labels = cursors.map((el) => el.querySelector<HTMLElement>(".cv-cursor-label"));
    const shown = cursors.map(() => false);
    const nextMove = cursors.map(() => 0);
    /** Aide coincé sur un mot : le mot, jusqu'à quand, et où il en est de ses allers-retours. */
    const stuck: ({ word: Word; until: number; next: number; step: number } | null)[] = cursors.map(() => null);
    const timers = new Set<number>();
    const inkColor = getComputedStyle(root).color;
    let frame = 0;
    let lastCaret = "";
    let caretSince = performance.now();
    let thinking = false;

    const place = (el: HTMLElement, x: number, y: number) => {
      el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    };
    const say = (i: number, text: string | null) => {
      const label = labels[i];
      if (!label) return;
      const next = text ?? CREW[i].label;
      if (label.textContent !== next) label.textContent = next;
      cursors[i].toggleAttribute("data-thinking", text !== null);
    };

    // Le geste qu'un aide fait sur le mot regardé : un trait dessous, ou le mot entouré.
    // `word.rect` est déjà relatif à la feuille (relevé au moment du choix).
    const mark = (word: Word, color: string, circle: boolean) => {
      const r = word.rect;
      const line = document.createElement("div");
      line.className = circle ? "cv-stroke cv-stroke-circle" : "cv-stroke";
      const width = Math.min(r.width, root.clientWidth - r.left - 4);
      Object.assign(
        line.style,
        circle
          ? { left: `${r.left - 4}px`, top: `${r.top - 3}px`, width: `${width + 8}px`, height: `${r.height + 6}px`, borderColor: color }
          : { left: `${r.left}px`, top: `${r.bottom + 1}px`, width: `${Math.max(12, width)}px`, background: color },
      );
      line.addEventListener("animationend", () => line.remove());
      box.appendChild(line);
    };
    const later = (fn: () => void, ms: number) => {
      const timer = window.setTimeout(() => {
        timers.delete(timer);
        fn();
      }, ms);
      timers.add(timer);
    };

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const base = root.getBoundingClientRect();
      const written = Array.from(root.querySelectorAll<HTMLElement>(".cv-in"));
      const crew = Math.min(cursors.length, 1 + Math.floor(written.length / PIECES_PER_HELPER));

      // Tamilya : au bout du texte, là où le curseur clignote. Immobile un moment : elle réfléchit.
      const caretEl = root.querySelector<HTMLElement>(".cv-caret");
      const caret = caretEl?.getBoundingClientRect();
      if (caret) {
        const key = `${Math.round(caret.left)},${Math.round(caret.top)}`;
        if (key !== lastCaret) {
          lastCaret = key;
          caretSince = now;
        }
        const idle = now - caretSince > THINKING_AFTER_MS;
        if (idle !== thinking) {
          thinking = idle;
          say(0, idle ? "Tamilya réfléchit" : null);
        }
        const x = caret.right - base.left + 1;
        const y = caret.top - base.top + caret.height * 0.55;
        if (thinking) {
          // Elle revient sur ce qu'elle vient d'écrire, hésite, repart : un mouvement lent et irrégulier.
          const t = (now - caretSince) / 1000;
          const back = 18 + 14 * Math.sin(t * 2.1) + 6 * Math.sin(t * 5.3);
          place(cursors[0], x - Math.max(0, back), y + 2 * Math.sin(t * 3.7));
        } else {
          place(cursors[0], x, y);
        }
        if (!shown[0]) {
          shown[0] = true;
          cursors[0].style.opacity = "1";
        }
      }

      const recent = written.slice(-14);
      let words: Word[] | null = null;
      for (let i = 1; i < cursors.length; i++) {
        const el = cursors[i];
        if (i >= crew) continue;
        if (!shown[i]) {
          // Arrive par le bord droit de la feuille, à une hauteur différente à chaque fois.
          el.style.transition = "none";
          place(el, base.width + 30, base.height * (0.15 + Math.random() * 0.7));
          void el.offsetWidth;
          el.style.transition = "";
          el.style.opacity = "1";
          shown[i] = true;
          nextMove[i] = now + 60 + Math.random() * 500;
        }
        const color = CREW[i].color ?? accent;
        const hold = stuck[i];
        if (hold) {
          // Coincé : petits allers-retours le long du mot, puis il marque le mot et repart.
          if (now >= hold.until) {
            stuck[i] = null;
            say(i, null);
            mark(hold.word, color, roll(hold.word.text, i) < 0.5);
            nextMove[i] = now + 400 + Math.random() * 700;
          } else if (now >= hold.next) {
            const r = hold.word.rect;
            const along = [0.2, 0.85, 0.45, 0.7, 0.3][hold.step % 5];
            place(el, r.left + r.width * along, r.top + r.height * 0.6);
            hold.step += 1;
            hold.next = now + 380 + Math.random() * 420;
          }
          continue;
        }
        if (now < nextMove[i] || !recent.length) continue;
        words ??= recent.flatMap(wordsOf);
        const seen = choose(CREW[i].role, words, inkColor);
        if (!seen) continue;
        // Place du mot sur la feuille (et non plus à l'écran) : juste même si la page défile ensuite.
        const r = new DOMRect(seen.rect.left - base.left, seen.rect.top - base.top, seen.rect.width, seen.rect.height);
        const word = { ...seen, rect: r };
        place(el, r.left + r.width * (0.15 + Math.random() * 0.7), r.top + r.height * 0.6);
        // Certains mots l'arrêtent (tiré d'après le mot) : il hésite dessus avant de le marquer.
        if (roll(word.text, i * 7 + 3) < 0.28) {
          later(() => say(i, `${CREW[i].label} hésite`), 650);
          stuck[i] = { word, until: now + 1800 + word.text.length * 160 + Math.random() * 900, next: now + 900, step: 0 };
          continue;
        }
        // Le temps de regarder dépend du mot : un long mot retient plus longtemps.
        nextMove[i] = now + 700 + word.text.length * 70 + Math.random() * 1100;
        later(() => mark(word, color, CREW[i].role === "relecture" && /\d/.test(word.text)), 650 + Math.random() * 250);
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
