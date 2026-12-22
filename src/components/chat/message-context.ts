"use client";

import { createContext, use } from "react";

/**
 * Ce qu'une carte de la conversation a besoin de savoir sur la réponse qui la contient :
 * fresh, reçue à l'instant (pas une ancienne conversation rouverte) ; done, le serveur a fini
 * d'envoyer ; content, la réponse complète (le texte affiché, lui, s'écrit encore lettre à lettre).
 */
export type MessageInfo = { id: string; fresh: boolean; done: boolean; content: string };

export const MessageContext = createContext<MessageInfo | null>(null);

export const useMessageInfo = () => use(MessageContext);

/** Une carte demande quelque chose à Tamilya à la place de la personne (detail : le texte du message). */
export const ASK_TAMILYA_EVENT = "tamilya:ask";

/**
 * Réponse attendue par une carte (phrase à trous de la révision) : ce qu'on tape dans la barre
 * du bas va à la carte au lieu de partir à Tamilya. Une seule à la fois, la dernière gagne.
 */
type AnswerCapture = { placeholder: string; take: (text: string) => void };
let capture: AnswerCapture | null = null;
const captureListeners = new Set<() => void>();

export function captureAnswer(next: AnswerCapture): () => void {
  capture = next;
  captureListeners.forEach((listener) => listener());
  return () => {
    if (capture !== next) return;
    capture = null;
    captureListeners.forEach((listener) => listener());
  };
}

export const currentAnswerCapture = () => capture;

export function subscribeAnswerCapture(listener: () => void): () => void {
  captureListeners.add(listener);
  return () => captureListeners.delete(listener);
}

/** Demande à la barre du bas de prendre la main (pour taper la réponse tout de suite). */
export const FOCUS_COMPOSER_EVENT = "tamilya:focus-composer";
