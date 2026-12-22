"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { beat } from "@/lib/cv/rhythm";

/**
 * Rythme de l'écriture du CV sur la feuille, à part de celui du chat. Le chat rattrape son
 * retard en 0,6 s au plus (useTypewriter) : Gemini envoie le CV par gros morceaux, la feuille se
 * remplissait d'un coup et on ne voyait rien se construire (essai du 2026-12-15).
 *
 * Depuis le 2026-12-23, l'allure n'est plus constante : elle suit le CV lui-même (src/lib/cv/rhythm.ts).
 * Petits mots d'un trait, longs mots plus lents, souffle après la ponctuation, et des pauses de
 * réflexion (nouvelle rubrique, date, long mot) placées d'après le texte : chaque CV s'écrit à sa façon.
 * Environ 6 s d'écriture, plus 3 s de réflexion au plus.
 *
 * Renvoie le nombre de caractères à montrer. animate faux (ancienne conversation, mouvements
 * réduits) : tout, tout de suite.
 */

const MIN_CHARS_PER_SECOND = 140;
const TARGET_SECONDS = 5.5;
/** Réflexion totale au plus, pour qu'un CV plein de dates ne traîne pas. */
const MAX_THINKING_MS = 3000;

export function useCvReveal(text: string, closed: boolean, animate: boolean): number {
  const length = text.length;
  const [shown, setShown] = useState(animate ? 0 : length);
  const shownRef = useRef(animate ? 0 : length);
  const target = useRef({ text, closed });
  // Mouvements réduits demandés par l'appareil : pas d'animation.
  const [reduced] = useState(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const still = !animate || reduced;

  useLayoutEffect(() => {
    target.current = { text, closed };
  }, [text, closed]);

  useEffect(() => {
    if (still) return;
    let frame = 0;
    let last = performance.now();
    // Temps disponible pour écrire, en ms : chaque caractère en dépense selon son poids (et sa pause).
    let budget = 0;
    let thinking = 0;
    const step = (now: number) => {
      const elapsed = Math.min(now - last, 100);
      last = now;
      const { text: source, closed: done } = target.current;
      const available = source.length;
      // Durée d'une lettre ordinaire, réglée sur ce qui est déjà arrivé : un long CV va un peu plus vite.
      const unit = Math.min(1000 / MIN_CHARS_PER_SECOND, (TARGET_SECONDS * 1000) / Math.max(available, 1));
      budget += elapsed;
      let count = shownRef.current;
      while (count < available) {
        const { weight, pause } = beat(source, count);
        const think = thinking + pause <= MAX_THINKING_MS ? pause : 0;
        const cost = think + weight * unit;
        if (budget < cost) break;
        budget -= cost;
        thinking += think;
        count++;
      }
      // En attente de la suite du texte : pas de réserve, sinon tout sortirait d'un coup à son arrivée.
      if (count >= available) budget = Math.min(budget, 60);
      if (count !== shownRef.current) {
        shownRef.current = count;
        setShown(count);
      }
      // Tout écrit et plus rien à recevoir : l'animation s'arrête.
      if (done && count >= available) return;
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
    // text et closed sont lus dans target : la boucle ne redémarre pas à chaque morceau reçu.
  }, [still]);

  return still ? length : shown;
}
