"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * Rythme de l'écriture du CV sur la feuille, à part de celui du chat. Le chat rattrape son
 * retard en 0,6 s au plus (useTypewriter) : Gemini envoie le CV par gros morceaux, la feuille se
 * remplissait d'un coup et on ne voyait rien se construire (essai du 2026-12-15). Ici, le CV
 * s'écrit en 6 secondes environ, jamais plus vite que 140 caractères par seconde.
 *
 * Renvoie le nombre de caractères à montrer. animate faux (ancienne conversation, mouvements
 * réduits) : tout, tout de suite.
 */

const MIN_CHARS_PER_SECOND = 140;
const TARGET_SECONDS = 6;

export function useCvReveal(length: number, closed: boolean, animate: boolean): number {
  const [shown, setShown] = useState(animate ? 0 : length);
  const shownRef = useRef(animate ? 0 : length);
  const target = useRef({ length, closed });
  // Mouvements réduits demandés par l'appareil : pas d'animation.
  const [reduced] = useState(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const still = !animate || reduced;

  useLayoutEffect(() => {
    target.current = { length, closed };
  }, [length, closed]);

  useEffect(() => {
    if (still) return;
    let frame = 0;
    let last = performance.now();
    let carry = 0;
    const step = (now: number) => {
      const elapsed = Math.min(now - last, 100);
      last = now;
      const { length: available, closed: done } = target.current;
      // Vitesse réglée sur ce qui est déjà arrivé : un long CV va un peu plus vite, la durée reste proche.
      const speed = Math.max(MIN_CHARS_PER_SECOND, available / TARGET_SECONDS);
      carry += (speed * elapsed) / 1000;
      const add = Math.floor(carry);
      if (add > 0 && shownRef.current < available) {
        carry -= add;
        shownRef.current = Math.min(available, shownRef.current + add);
        setShown(shownRef.current);
      }
      // Tout écrit et plus rien à recevoir : l'animation s'arrête.
      if (done && shownRef.current >= available) return;
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
    // length et closed sont lus dans target : la boucle ne redémarre pas à chaque morceau reçu.
  }, [still]);

  return still ? length : shown;
}
