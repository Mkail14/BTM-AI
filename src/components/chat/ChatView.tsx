"use client";

import { Pictogram } from "@/components/ui/Pictogram";
import { Flower2 } from "lucide-react";
import { NotificationBell } from "./NotificationBell";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { useChatShell } from "@/components/layout/ChatShell";
import { IconArrowDown, IconOffline } from "@/components/ui/icons";
import {
  clearAnonymousDraft,
  loadAnonymousDraft,
  saveAnonymousDraft,
} from "@/lib/chat/anonymous-draft";
import { SIGNATURE_HELP, SIGNATURE_HELP_EVENT, signaturesBlock } from "@/lib/attestation/intent";
import { buildModelHistory } from "@/lib/chat/history";
import { CHAT_LIMITS } from "@/lib/chat/limits";
import { createStreamEventParser } from "@/lib/chat/stream-protocol";
import type { ChatAttachment, ChatStreamEvent, ChatTurn } from "@/lib/chat/types";
import { useOnlineStatus } from "@/lib/hooks/useOnlineStatus";
import { TamilyaBlob } from "./TamilyaBlob";
import { fadeOutHome, noteGlobeOrigin, takeGlobeOrigin } from "./globe-origin";
import { PlusMenu, readFilesForChat } from "./PlusMenu";
import { SentFileChip } from "./SentFileChip";
import { ASK_TAMILYA_EVENT, currentAnswerCapture, FOCUS_COMPOSER_EVENT, subscribeAnswerCapture } from "./message-context";
import { CARRY_MESSAGES, carriedFiles, earlierThatFit, filesOf, type SentFile, withAttachmentLabel, withSentFile } from "@/lib/chat/attachment";
import { CHAT_DISCLAIMER, CHAT_PLACEHOLDER, ChatFootnote, ChatHeader, ComposerDock, ComposerRow, MessageThread, MicButton } from "./ChatChrome";
import { Composer, type ComposerHandle } from "./Composer";
import { MessageItem, type UiMessage } from "./MessageItem";
import { wantsSpokenReply } from "@/lib/voice-live/spoken-request";
import { readingMode } from "@/lib/lecture/intent";
import { useLiveVoiceConversation } from "./useLiveVoiceConversation";
import { useVoiceConversation } from "./useVoiceConversation";
import { VoiceOverlay } from "./VoiceOverlay";
import { SuggestionCarousel } from "./SuggestionCarousel";
import { TeachWordContext } from "./UnknownWord";
import { correctInContextAction, teachUnknownWordAction } from "@/app/(chat)/actions";
import { lostOk } from "@/lib/safe-action";
import { CorrectContext, type Correction } from "./Correctable";
import { replacePassage } from "@/lib/language/replace-passage";
import { fillKnownWords, translationTable } from "@/lib/language/unknown-words";
import { markVoice, markVoiceServer } from "@/lib/chat/voice-metrics";

/** Message de l'utilisateur auquel répond la réponse de Tamilya n° `index` (aide à comprendre ce qu'elle voulait dire). */
function questionBefore(messages: readonly UiMessage[], index: number): string | undefined {
  for (let i = index - 1; i >= 0; i--) {
    if (messages[i].role === "user") return messages[i].content;
  }
  return undefined;
}

type ChatViewProps = {
  conversationId: string | null;
  initialMessages: UiMessage[];
  /** Ouverture de la fenêtre de connexion demandée par une page privée. */
  authPrompt?: { next: string } | null;
  /** Message tapé sur la page d'accueil des visiteurs : envoyé dès qu'il arrive. */
  startWith?: string | null;
};

/** Messages d'essai déjà envoyés sans compte sur cet appareil (le serveur compte aussi, voir GUEST_TRIAL). */
const GUEST_SENT_KEY = "btm-guest-sent";
const readGuestSent = () => Number(localStorage.getItem(GUEST_SENT_KEY)) || 0;

/** Idées de questions sur l'écran d'accueil : un clic les envoie à Tamilya. */
/** Cartes de l'accueil : titre, précision, et le message envoyé au clic. */
const SUGGESTIONS = [
  { emoji: "🚗", title: "Passer le code", hint: "Le bureau le plus proche et ses créneaux", text: "Où passer le code près de chez moi ?" },
  { emoji: "🗣️", title: "Parler shimaoré", hint: "Bonjour, merci, compter…", text: "Apprends-moi à dire bonjour en shimaoré" },
  { emoji: "💼", title: "Trouver un emploi", hint: "Les offres du moment à Mayotte", text: "Quelles offres d'emploi à Mayotte ?" },
  { emoji: "📰", title: "L'actu de Mayotte", hint: "Ce qui se passe aujourd'hui", text: "Quoi de neuf à Mayotte aujourd'hui ?" },
];
/** Commande de repas : proposée aux comptes qui y ont accès (démonstration). */
const FOOD_SUGGESTION = { emoji: "🌮", title: "Commander à manger", hint: "Tacos, pizza, plats mahorais…", text: "Je veux un tacos près de chez moi" };

/** Exemples qui défilent dans le champ de message vide. */
const EXAMPLES = [
  "Comment dit-on « merci » en shimaoré ?",
  "Où passer le code de la route à Mamoudzou ?",
  "Aide-moi à écrire mon CV",
  "Quelles offres d'emploi en ce moment ?",
];
const FOOD_EXAMPLE = "Commande-moi un tacos";

/** « Bonjour » ou « Bonsoir », à l'heure de Mayotte. */
function greeting() {
  const hour = Number(new Intl.DateTimeFormat("fr-FR", { hour: "numeric", hour12: false, timeZone: "Indian/Mayotte" }).format(new Date()));
  return hour >= 18 || hour < 4 ? "Bonsoir" : "Bonjour";
}

/** Temps laissé à l'explication pour s'écrire avant que le bloc des photos revienne. */
const SIGNATURES_BLOCK_DELAY_MS = 2_500;

function newId() {
  return crypto.randomUUID();
}

/** Échanges réussis, au format attendu par l'API. */
function settledTurns(messages: UiMessage[]): ChatTurn[] {
  return messages
    .filter((m) => (m.status === "complete" || m.status === "interrupted") && m.content.trim())
    .map((m) => ({ role: m.role, content: m.content }));
}

function turnsToUi(turns: ChatTurn[]): UiMessage[] {
  return turns.map((t) => ({ id: newId(), role: t.role, content: t.content, status: "complete" }));
}

async function readErrorMessage(res: Response): Promise<{ code: string; message: string }> {
  try {
    const data = (await res.json()) as { error?: string | { code?: string; message?: string } };
    // Texte seul : réponse du proxy (site passé en maintenance pendant la conversation).
    if (typeof data.error === "string" && data.error) return { code: "service_unavailable", message: data.error };
    if (typeof data.error === "object" && data.error?.message) return { code: data.error.code ?? "internal", message: data.error.message };
  } catch {
    // Corps non JSON.
  }
  return { code: "internal", message: "Le service ne répond pas correctement. Réessaie." };
}

/**
 * Fichiers déjà envoyés, par conversation ("" : pas encore enregistrée) : ils repartent avec les
 * messages suivants (CARRY_MESSAGES), pour que Tamilya puisse encore faire ou modifier le CV tiré
 * d'un modèle sans qu'on le rejoigne. Hors du composant : la page est recréée quand l'adresse passe
 * de « / » à « /c/… » après le premier message (fichiers perdus à l'essai du 2026-12-23).
 */
const carriedStore = new Map<string, { files: ChatAttachment[]; left: number }>();

export function ChatView({ conversationId: initialConversationId, initialMessages, authPrompt, startWith = null }: ChatViewProps) {
  const router = useRouter();
  const { user, openAuthDialog } = useAuth();
  const { refreshConversations, newChatSignal, openSidebar, goToLanding } = useChatShell();
  const online = useOnlineStatus();

  const [messages, setMessages] = useState<UiMessage[]>(initialMessages);
  const [conversationId, setConversationId] = useState(initialConversationId);
  const [isStreaming, setIsStreaming] = useState(false);
  const [limitReached, setLimitReached] = useState(false);
  // Visiteur sans compte : messages d'essai déjà utilisés (toutes conversations confondues).
  const [guestSent, setGuestSent] = useState(0);
  const [trialOver, setTrialOver] = useState(false);
  // Conversation de visiteur en cours d'enregistrement dans le compte (juste après la connexion).
  const [importing, setImporting] = useState(false);
  const [liveStatus, setLiveStatus] = useState("");

  const abortRef = useRef<AbortController | null>(null);
  // Augmente à chaque « Nouvelle conversation » : une réponse lancée avant ne touche plus ni l'adresse ni la conversation en cours.
  const chatGeneration = useRef(0);
  const composerRef = useRef<ComposerHandle>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  // Bouton « revenir en bas » quand on a remonté la conversation.
  const [showJump, setShowJump] = useState(false);
  const isHome = initialConversationId === null;
  const userId = user?.id ?? null;

  // Mode vocal du maître de Tamilya (administrateur) : il lui parle, elle répond à voix haute.
  const sendRef = useRef<(text: string, spoken?: boolean) => void>(() => {});
  // Photos ou documents joints par le « + » : vignettes dans la barre, partent avec la prochaine question.
  const [sentFiles, setSentFiles] = useState<SentFile[]>([]);
  // PDF ou image glissé à la souris sur la page : joint comme avec le « + » (demande de l'utilisateur, 2026-12-23).
  const [dragging, setDragging] = useState(false);
  const canDrop = Boolean(user?.features?.includes("documents"));
  useEffect(() => {
    if (!canDrop) return;
    let depth = 0;
    const holdsFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes("Files");
    const enter = (event: DragEvent) => {
      if (!holdsFiles(event)) return;
      depth += 1;
      setDragging(true);
    };
    const leave = (event: DragEvent) => {
      if (!holdsFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setDragging(false);
    };
    // Sans ceci, le navigateur ouvrirait le PDF à la place du site.
    const over = (event: DragEvent) => {
      if (!holdsFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    };
    const drop = (event: DragEvent) => {
      if (!holdsFiles(event)) return;
      event.preventDefault();
      depth = 0;
      setDragging(false);
      const files = Array.from(event.dataTransfer?.files ?? []);
      if (!files.length) return;
      void readFilesForChat(files).then((read) => {
        setSentFiles((current) => read.reduce(withSentFile, current));
        composerRef.current?.focus();
      });
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [canDrop]);
  // Message dicté : le serveur le sait, Tamilya répond court, pour être écoutée.
  const legacyVoice = useVoiceConversation((text) => sendRef.current(text, true));
  // Vocal en direct (Gemini Live, comme ChatGPT Voice) : chaque échange s'ajoute à la conversation.
  const liveTurnRef = useRef<(user: string, tamilya: string) => void>(() => {});
  // Même conversation qu'à l'écrit : à l'ouverture du vocal, Tamilya reçoit ce qui a été dit avant.
  const liveVoice = useLiveVoiceConversation(
    (userText, tamilya) => liveTurnRef.current(userText, tamilya),
    conversationId,
  );
  const voice = liveVoice.supported ? liveVoice : legacyVoice;
  // Éteint dans /admin/fonctionnalites : seulement pour les administrateurs.
  const voiceEnabled = Boolean(user?.features?.includes("vocal")) && voice.supported;
  // Ancien mode (dictée + réponse écrite lue) : appelé depuis l'envoi d'un message dicté.
  const { replied: voiceReplied, say: voiceSay, stop: stopVoice } = legacyVoice;

  // Clic du maître sur un [[mot]] orange : la traduction est retenue pour
  // toujours, et le mot est remplacé partout dans la conversation affichée.
  const teachWord = useCallback(async (french: string, shimaore: string) => {
    const result = await teachUnknownWordAction({ french, shimaore }).catch(lostOk);
    if (result.ok) {
      const table = translationTable([{ french, shimaore }]);
      setMessages((current) =>
        current.map((m) => (m.role === "assistant" ? { ...m, content: fillKnownWords(m.content, table) } : m)),
      );
    }
    return result;
  }, []);

  // Sélection corrigée par le maître : retenue (avec son contexte éventuel) et
  // remplacée tout de suite dans la réponse affichée.
  const correctPassage = useCallback(async (messageId: string, correction: Correction) => {
    const { shimaore, french, context, wrote } = correction;
    const result = await correctInContextAction({ shimaore, french, context }).catch(lostOk);
    if (result.ok && wrote && wrote !== shimaore) {
      setMessages((current) =>
        current.map((m) => (m.id === messageId ? { ...m, content: replacePassage(m.content, wrote, shimaore) } : m)),
      );
    }
    return result;
  }, []);

  // Accueil : reprise de la conversation anonyme conservée dans le navigateur,
  // ou, après connexion, enregistrement direct dans le compte (sans rien demander).
  const importStarted = useRef(false);
  useEffect(() => {
    if (!isHome) return;
    const draft = loadAnonymousDraft();
    if (!draft || draft.length === 0) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lecture de localStorage, indisponible au rendu serveur
    setMessages(turnsToUi(draft));
    // Une seule fois : en développement, React relance les effets.
    if (!userId || importStarted.current) return;
    importStarted.current = true;
    setImporting(true);
    void (async () => {
      try {
        const res = await fetch("/api/conversations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messages: draft.slice(-CHAT_LIMITS.anonymousMaxMessages) }),
        });
        if (!res.ok) throw new Error("import");
        const data = (await res.json()) as { conversation: { id: string } };
        clearAnonymousDraft();
        refreshConversations();
        router.push(`/c/${data.conversation.id}`);
      } catch {
        // Échec (réseau…) : la conversation reste sur l'appareil, nouvel essai à la prochaine visite.
        importStarted.current = false;
      } finally {
        setImporting(false);
      }
    })();
  }, [isHome, userId, refreshConversations, router]);

  // Déconnexion : la conversation du compte (commandes, livraisons…) disparaît de l'écran,
  // et n'est jamais gardée comme conversation de visiteur sur l'appareil.
  const wasSignedIn = useRef(false);
  useEffect(() => {
    if (userId) {
      wasSignedIn.current = true;
      return;
    }
    if (!wasSignedIn.current) return;
    chatGeneration.current += 1;
    abortRef.current?.abort();
    clearAnonymousDraft();
    setMessages([]);
    setConversationId(null);
  }, [userId]);

  // Visiteur : sauvegarde locale de l'échange.
  useEffect(() => {
    if (userId || wasSignedIn.current || !isHome || isStreaming) return;
    saveAnonymousDraft(settledTurns(messages));
  }, [messages, userId, isHome, isStreaming]);

  // Page privée demandée sans session : on propose la connexion sur place.
  useEffect(() => {
    if (!authPrompt) return;
    window.history.replaceState(null, "", "/");
    openAuthDialog({ reason: "Connecte-toi pour accéder à cette page.", next: authPrompt.next });
  }, [authPrompt, openAuthDialog]);

  // « Nouvelle conversation » depuis la barre latérale ou le raccourci clavier.
  const lastSignal = useRef(newChatSignal);
  useEffect(() => {
    if (lastSignal.current === newChatSignal) return;
    lastSignal.current = newChatSignal;
    chatGeneration.current += 1;
    carriedStore.delete("");
    abortRef.current?.abort();
    setMessages([]);
    setConversationId(initialConversationId);
    setLimitReached(false);
    composerRef.current?.focus();
  }, [newChatSignal, initialConversationId]);

  // Défilement automatique tant que l'utilisateur est en bas de la conversation.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  // La réponse s'écrit lettre à lettre (useTypewriter) sans changer `messages` :
  // le contenu qui grandit fait lui aussi descendre la conversation.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const observer = new MutationObserver(() => {
      if (stickToBottom.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, []);

  // Remonter doit marcher même quand la page change à chaque image (CV qui s'écrit) :
  // le défilement doux ne bouge d'abord que de quelques pixels, encore « en bas », et la
  // conversation se recollait aussitôt. On lâche le bas dès le geste de remonter.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let touchY = 0;
    const release = () => {
      if (el.scrollHeight > el.clientHeight) stickToBottom.current = false;
    };
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY < 0) release();
    };
    const onTouchStart = (e: TouchEvent) => {
      touchY = e.touches[0]?.clientY ?? 0;
    };
    const onTouchMove = (e: TouchEvent) => {
      if ((e.touches[0]?.clientY ?? 0) > touchY + 4) release();
    };
    const onKey = (e: KeyboardEvent) => {
      if (["ArrowUp", "PageUp", "Home"].includes(e.key) && !(e.target instanceof HTMLElement && e.target.closest("input, textarea, [contenteditable='true']"))) release();
    };
    // Barre de défilement saisie à la souris : clic à droite du contenu.
    const onPointerDown = (e: PointerEvent) => {
      if (e.target === el && e.offsetX > el.clientWidth) release();
    };
    el.addEventListener("wheel", onWheel, { passive: true });
    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: true });
    el.addEventListener("keydown", onKey);
    el.addEventListener("pointerdown", onPointerDown);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("keydown", onKey);
      el.removeEventListener("pointerdown", onPointerDown);
    };
  }, []);

  // Un bloc qui grandit après coup (horaires chargés, carte ouverte, animation) ne
  // change pas forcément le DOM : on suit aussi la hauteur du contenu.
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scrollRef.current;
    const content = contentRef.current;
    if (!el || !content) return;
    const observer = new ResizeObserver(() => {
      if (stickToBottom.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  // Clavier du téléphone ouvert ou fermé (la zone visible change de hauteur) :
  // le bas de la conversation reste collé à la zone de saisie, comme dans une app.
  const distanceFromBottom = useRef(0);
  const lastScrollTop = useRef(0);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let height = el.clientHeight;
    const observer = new ResizeObserver(() => {
      if (el.clientHeight === height) return;
      height = el.clientHeight;
      el.scrollTop = stickToBottom.current
        ? el.scrollHeight
        : el.scrollHeight - el.clientHeight - distanceFromBottom.current;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Échap : arrêter la génération.
  useEffect(() => {
    if (!isStreaming) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !document.querySelector("dialog[open]")) abortRef.current?.abort();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isStreaming]);

  const updateMessage = useCallback((id: string, update: (m: UiMessage) => UiMessage) => {
    setMessages((current) => current.map((m) => (m.id === id ? update(m) : m)));
  }, []);

  const send = useCallback(
    async (text: string, base: UiMessage[] = messages, spoken = false, files: SentFile[] = []) => {
      if (isStreaming) return;
      const generation = chatGeneration.current;
      const attachments = files.flatMap(filesOf);
      // Seuls les fichiers eux-mêmes portent une étiquette « 📎 nom », pas l'image de la première page d'un PDF.
      const attachmentNames = files.flatMap((file) => (file.attachment ? [file.attachment.name] : []));
      const carryKey = conversationId ?? "";
      const kept = carriedStore.get(carryKey);
      const before = kept && kept.left > 0 ? kept.files : [];
      const earlierAttachments = userId && !spoken ? earlierThatFit(before, attachments) : [];
      if (attachments.length) carriedStore.set(carryKey, { files: carriedFiles(before, attachments), left: CARRY_MESSAGES });
      else if (kept) carriedStore.set(carryKey, { files: before, left: kept.left - 1 });
      const stale = () => chatGeneration.current !== generation;
      // Essai sans compte : le message ne compte qu'une fois la réponse vraiment commencée (pas sur une erreur 503).
      let counted = Boolean(userId);
      const countGuestMessage = () => {
        if (counted) return;
        counted = true;
        const sent = readGuestSent() + 1;
        try {
          localStorage.setItem(GUEST_SENT_KEY, String(sent));
        } catch {}
        setGuestSent(sent);
      };
      // Même étiquette « 📎 nom » que celle enregistrée par le serveur.
      const userMessage: UiMessage = { id: newId(), role: "user", content: withAttachmentLabel(text, attachmentNames), status: "complete", files: attachments };
      const assistantId = newId();
      // Début de conversation : le grand globe de l'accueil glisse jusqu'à la première réponse (MessageItem).
      if (base.length === 0 && !spoken) {
        noteGlobeOrigin(takeGlobeOrigin() ?? scrollRef.current?.querySelector(".tamilya-blob-home")?.getBoundingClientRect() ?? null);
        // Le bonjour et les idées s'effacent en douceur pendant que le globe vole.
        fadeOutHome(contentRef.current?.firstElementChild);
      }
      setMessages([...base, userMessage, { id: assistantId, role: "assistant", content: "", status: "streaming" }]);
      setIsStreaming(true);
      setLiveStatus("Tamilya rédige une réponse.");
      stickToBottom.current = true;

      const controller = new AbortController();
      abortRef.current = controller;
      let createdConversationId: string | null = null;
      let settled = false;
      // Ce que Tamilya lira à voix haute en mode vocal : sa réponse, ou le message d'erreur.
      let reply = "";

      const handleEvent = (event: ChatStreamEvent) => {
        switch (event.type) {
          case "meta":
            countGuestMessage();
            if (stale()) break;
            if (!conversationId) {
              createdConversationId = event.conversationId;
              // Conversation tout juste enregistrée : ses fichiers à renvoyer la suivent sous son adresse.
              const fresh = carriedStore.get("");
              carriedStore.delete("");
              if (fresh) carriedStore.set(event.conversationId, fresh);
            }
            setConversationId(event.conversationId);
            break;
          case "delta":
            countGuestMessage();
            reply += event.text;
            if (spoken) markVoice("firstToken");
            updateMessage(assistantId, (m) => ({ ...m, content: m.content + event.text }));
            break;
          case "speech":
            // Mode vocal : phrase terminée, lue tout de suite pendant que la suite s'écrit.
            if (spoken) markVoice("firstSentence");
            if (spoken && !stale()) voiceSay(event.text);
            break;
          case "timing":
            if (spoken) markVoiceServer({ firstTokenMs: event.firstTokenMs });
            break;
          case "team":
            // Question difficile : Tamilya consulte son équipe, affiché sous les trois points d'attente.
            if (!stale()) {
              updateMessage(assistantId, (m) => ({ ...m, team: event.agents }));
              setLiveStatus(`Tamilya consulte : ${event.agents.join(", ")}.`);
            }
            break;
          case "thinking":
            // Tamilya réfléchit : « Je réfléchis… » sous les trois points pendant l'attente.
            if (!stale()) {
              updateMessage(assistantId, (m) => ({ ...m, thinking: true }));
              setLiveStatus("Tamilya réfléchit.");
            }
            break;
          case "searching":
            // Tamilya cherche sur internet : « Je cherche sur internet… » sous les trois points.
            if (!stale()) {
              updateMessage(assistantId, (m) => ({ ...m, searching: true }));
              setLiveStatus("Tamilya cherche sur internet.");
            }
            break;
          case "replace":
            // Mode maître : version corrigée de la réponse, à la place du texte reçu en direct.
            reply = event.text;
            updateMessage(assistantId, (m) => ({ ...m, content: event.text }));
            break;
          case "learned": {
            // Mode maître : mots retenus, affichés sous la réponse ; les [[mots]] qu'ils traduisent
            // sont remplacés dans toute la conversation (comme un clic sur le mot orange).
            const table = translationTable(event.words);
            setMessages((current) =>
              current.map((m) =>
                m.id === assistantId
                  ? { ...m, learned: event.words }
                  : m.role === "assistant"
                    ? { ...m, content: fillKnownWords(m.content, table) }
                    : m,
              ),
            );
            break;
          }
          case "remembered":
            updateMessage(assistantId, (m) => ({ ...m, remembered: event.items }));
            break;
          case "done":
            settled = true;
            updateMessage(assistantId, (m) =>
              event.finishReason === "length"
                ? { ...m, status: "interrupted", notice: "Réponse tronquée : longueur maximale atteinte." }
                : { ...m, status: "complete" },
            );
            break;
          case "error":
            settled = true;
            if (!reply) reply = event.message;
            updateMessage(assistantId, (m) => ({
              ...m,
              status: m.content ? "interrupted" : "error",
              notice: event.message,
            }));
            break;
        }
      };

      try {
        const body = {
          ...(userId
            ? { message: text, ...(conversationId ? { conversationId } : {}) }
            : { message: text, history: buildModelHistory(settledTurns(base), CHAT_LIMITS.anonymousMaxHistoryChars) }),
          ...(spoken ? { voice: true } : {}),
          ...(attachments.length ? { attachments } : {}),
          ...(earlierAttachments.length ? { earlierAttachments } : {}),
        };

        if (spoken) markVoice("sent");
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          const error = await readErrorMessage(res);
          settled = true;
          reply = error.message;
          if (error.code === "conversation_too_long") setLimitReached(true);
          if (error.code === "signup_required") {
            setTrialOver(true);
            openAuthDialog({ mode: "signup", reason: `Tes ${CHAT_LIMITS.guestTrialMessages} messages d'essai sont utilisés : crée ton compte gratuit pour continuer avec Tamilya.` });
          }
          updateMessage(assistantId, (m) => ({ ...m, status: "error", notice: error.message }));
          return;
        }

        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        const parser = createStreamEventParser();
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          parser.push(value).forEach(handleEvent);
        }
        parser.flush().forEach(handleEvent);
      } catch {
        if (!controller.signal.aborted) {
          settled = true;
          updateMessage(assistantId, (m) => ({
            ...m,
            status: m.content ? "interrupted" : "error",
            notice: navigator.onLine
              ? "La connexion avec le serveur a été interrompue."
              : "Tu es hors ligne. Vérifie ta connexion internet.",
          }));
        }
      } finally {
        if (!settled) {
          // Arrêt demandé par l'utilisateur ou flux coupé sans fin explicite.
          updateMessage(assistantId, (m) => ({
            ...m,
            status: "interrupted",
            notice: controller.signal.aborted ? "Génération arrêtée." : "Réponse interrompue.",
          }));
        }
        setIsStreaming(false);
        setLiveStatus("Réponse de Tamilya terminée.");
        abortRef.current = null;
        if (controller.signal.aborted) stopVoice();
        else voiceReplied(reply);

        if (userId) refreshConversations();
        // Nouvelle conversation : l'IA lui donne un titre juste après la réponse ; on relit la liste un peu plus tard.
        if (userId && createdConversationId) setTimeout(refreshConversations, 5000);
        // Nouvelle conversation : l'adresse devient /c/<id> sans changer de page (pas de router.replace, qui
        // rechargeait l'écran, faisait clignoter le chargement et remettait à zéro la commande ou le tableau ouverts).
        // Sauf si l'on est passé entre-temps à une nouvelle conversation : l'adresse reste alors celle de la nouvelle.
        if (createdConversationId && !stale()) window.history.replaceState(null, "", `/c/${createdConversationId}`);
      }
    },
    [conversationId, isStreaming, messages, refreshConversations, updateMessage, userId, voiceReplied, voiceSay, stopVoice, openAuthDialog],
  );

  useEffect(() => {
    sendRef.current = (text, spoken) => void send(text, undefined, spoken);
  }, [send]);

  // Échange du vocal en direct : affiché tout de suite, puis enregistré (conversation créée au premier échange).
  const conversationIdRef = useRef(conversationId);
  useEffect(() => {
    conversationIdRef.current = conversationId;
  }, [conversationId]);
  // Une carte (fin d'une série de révision…) envoie un message à la place de la personne.
  useEffect(() => {
    const ask = (event: Event) => {
      const text = (event as CustomEvent<string>).detail;
      if (typeof text === "string" && text.trim()) sendRef.current(text.trim());
    };
    const focus = () => composerRef.current?.focus();
    window.addEventListener(ASK_TAMILYA_EVENT, ask);
    window.addEventListener(FOCUS_COMPOSER_EVENT, focus);
    return () => {
      window.removeEventListener(ASK_TAMILYA_EVENT, ask);
      window.removeEventListener(FOCUS_COMPOSER_EVENT, focus);
    };
  }, []);
  // Phrase à trous en cours : la barre du bas sert à répondre à la carte (pas de deuxième champ).
  const answerCapture = useSyncExternalStore(subscribeAnswerCapture, currentAnswerCapture, () => null);
  // Attestation : formulaire rempli, Tamilya écrit d'elle-même comment faire les signatures.
  // Non enregistré : ce texte est le même pour tous et ne dit rien de la personne.
  useEffect(() => {
    const explain = (event: Event) => {
      // Le bloc de départ sait que la suite est ici et se replie.
      event.preventDefault();
      const id = newId();
      setMessages((previous) => [...previous, { id, role: "assistant", content: SIGNATURE_HELP, status: "streaming" }]);
      // Le message s'écrit lettre à lettre à son arrivée (MessageItem), puis le bloc revient dessous.
      window.setTimeout(() => setMessages((previous) => previous.map((m) => (m.id === id ? { ...m, status: "complete" } : m))), 100);
      window.setTimeout(() => setMessages((previous) => [...previous, { id: newId(), role: "assistant", content: signaturesBlock, status: "complete" }]), SIGNATURES_BLOCK_DELAY_MS);
    };
    window.addEventListener(SIGNATURE_HELP_EVENT, explain);
    return () => window.removeEventListener(SIGNATURE_HELP_EVENT, explain);
  }, []);
  useEffect(() => {
    liveTurnRef.current = (userText, tamilya) => {
      setMessages((previous) => [
        ...previous,
        ...(userText ? [{ id: newId(), role: "user" as const, content: userText, status: "complete" as const }] : []),
        ...(tamilya ? [{ id: newId(), role: "assistant" as const, content: tamilya, status: "complete" as const }] : []),
      ]);
      if (!userId) return;
      const known = conversationIdRef.current;
      void fetch("/api/voice/live/turn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user: userText, tamilya, ...(known ? { conversationId: known } : {}) }),
      })
        .then((r) => (r.ok ? (r.json() as Promise<{ conversationId?: string }>) : null))
        .then((saved) => {
          if (!saved?.conversationId || saved.conversationId === conversationIdRef.current) return;
          conversationIdRef.current = saved.conversationId;
          setConversationId(saved.conversationId);
          window.history.replaceState(null, "", `/c/${saved.conversationId}`);
          refreshConversations();
        })
        .catch(() => {});
    };
  }, [userId, refreshConversations]);

  // Compteur d'essai relu sur l'appareil (localStorage, indisponible au rendu serveur).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!userId) setGuestSent(readGuestSent());
  }, [userId]);

  // Message tapé sur la page d'accueil des visiteurs : envoyé une seule fois, à son arrivée.
  const startedWith = useRef<string | null>(null);
  useEffect(() => {
    // Retour à l'accueil : le même texte pourra être renvoyé.
    if (!startWith) {
      startedWith.current = null;
      return;
    }
    if (startedWith.current === startWith) return;
    startedWith.current = startWith;
    sendRef.current(startWith);
  }, [startWith]);

  const retryLast = useCallback(() => {
    const lastUserIndex = messages.findLastIndex((m) => m.role === "user");
    if (lastUserIndex < 0) return;
    void send(messages[lastUserIndex].content, messages.slice(0, lastUserIndex));
  }, [messages, send]);

  // Sans compte : 5 messages d'essai en tout, puis compte obligatoire (le serveur le vérifie aussi).
  const guestLeft = Math.max(0, CHAT_LIMITS.guestTrialMessages - guestSent);
  const anonymousLimitReached = !userId && !isStreaming && (trialOver || guestLeft === 0);
  const blocked = limitReached || anonymousLimitReached || importing;
  const suggestions = user?.isAdmin ? [FOOD_SUGGESTION, ...SUGGESTIONS.slice(0, 3)] : SUGGESTIONS;
  const lastMessage = messages.at(-1);
  // Réponse interrompue ou en erreur : le bouton de relance s'affiche à côté
  // de la question de l'utilisateur qui la précède.
  const retryTargetId =
    lastMessage?.role === "assistant" &&
    (lastMessage.status === "error" || lastMessage.status === "interrupted") &&
    !blocked &&
    online
      ? messages.findLast((m) => m.role === "user")?.id
      : undefined;

  return (
    // Toute la colonne défile : la barre de défilement couvre la hauteur complète
    // de l'écran ; l'en-tête et la zone de saisie restent collés (sticky).
    // relative : sans ancêtre positionné, les titres sr-only (position absolute)
    // des messages débordent du document et font défiler toute la page.
    <div
      ref={scrollRef}
      data-chat-scroll
      // Repère pour cacher le rond d'aide pendant la conversation (voir globals.css).
      data-chat-view=""
      onScroll={(e) => {
        const el = e.currentTarget;
        distanceFromBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight;
        // Remonter, même d'un pixel, lâche le bas (sinon, pendant un CV qui s'écrit, le premier
        // pas du défilement doux, encore « près du bas », recollait aussitôt la conversation).
        // Un contenu qui rétrécit fait aussi baisser scrollTop, mais on reste alors tout en bas.
        const movedUp = el.scrollTop < lastScrollTop.current - 1 && distanceFromBottom.current > 2;
        lastScrollTop.current = el.scrollTop;
        if (movedUp) stickToBottom.current = false;
        else if (distanceFromBottom.current < 80) stickToBottom.current = true;
        const far = distanceFromBottom.current > 400;
        if (far !== showJump) setShowJump(far);
      }}
      // overscroll-contain : l'effet élastique en bout de liste ne fait pas bouger toute la page.
      className={`relative flex h-full min-h-0 flex-col overscroll-contain ${messages.length === 0 ? "overflow-hidden" : "overflow-y-auto"}`}
    >
      <ChatHeader onBack={goToLanding} onMenu={openSidebar}>
        {/* Notifications : livraisons, paiements, réservations (compte connecté). */}
        {userId ? <NotificationBell /> : null}
      </ChatHeader>

      <div ref={contentRef} className={`flex flex-1 flex-col ${messages.length === 0 ? "min-h-0" : "shrink-0"}`}>
        {messages.length === 0 ? (
          // Accueil : Tamilya (globe animé) au centre, suggestions juste au-dessus de la zone de saisie, collée en bas.
          <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col px-4 sm:px-6">
            {/* Le haut se resserre sur les petits écrans (le globe disparaît s'il manque de hauteur) au lieu de déborder. */}
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden py-3 text-center sm:py-8">
              {/* Tamilya vivante : un clic l'anime puis ouvre la voix (admin) ou la zone de saisie. */}
              <TamilyaBlob
                label={voiceEnabled ? "Parler à Tamilya" : "Écrire à Tamilya"}
                onActivate={voiceEnabled && !blocked && online ? voice.start : () => composerRef.current?.focus()}
                // Pendant le mode vocal, ce même globe est au centre de l'écran (morphose) : ici, il s'efface.
                className={`tamilya-blob-home shrink-0 [@media(max-height:560px)]:hidden ${voice.state !== "off" || voice.choosing ? "is-away" : ""}`}
              />
              <h1 suppressHydrationWarning className="tamilya-hello-rise mt-5 text-2xl font-semibold tracking-tight sm:mt-8 sm:text-4xl [@media(max-height:560px)]:mt-0">
                {greeting()}
                {user?.displayName ? `, ${user.displayName}` : ""}
              </h1>
            </div>

            {/* Téléphone : une idée à la fois, en carrousel. */}
            <div className="shrink-0 sm:hidden">
              <SuggestionCarousel items={suggestions} disabled={blocked || !online} onPick={(text) => void send(text)} />
            </div>
            <ul className="hidden shrink-0 grid-cols-2 gap-3 pb-3 sm:grid" aria-label="Idées pour commencer">
              {suggestions.map((s, i) => (
                <li key={s.title} className="tamilya-hello-rise" style={{ animationDelay: `${200 + i * 70}ms` }}>
                  <button
                    type="button"
                    disabled={blocked || !online}
                    onClick={() => void send(s.text)}
                    className="group flex h-full w-full items-center gap-2.5 rounded-2xl border border-border bg-bg p-2.5 text-left transition-colors sm:gap-3 hover:border-fg-muted/40 hover:bg-bg-subtle disabled:opacity-50 sm:p-4"
                  >
                    <span
                      aria-hidden="true"
                      className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--persona-soft,var(--bg-muted))] text-lg transition group-hover:scale-110 sm:size-10 sm:text-xl"
                    >
                      <Pictogram of={s.emoji} />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">{s.title}</span>
                      <span className="block truncate text-xs text-fg-muted">{s.hint}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <MessageThread>
            <TeachWordContext value={user?.isAdmin ? teachWord : null}>
              <CorrectContext value={user?.isAdmin ? correctPassage : null}>
                {messages.map((message, index) => (
                  <MessageItem
                    key={message.id}
                    message={message}
                    question={message.role === "assistant" ? questionBefore(messages, index) : undefined}
                    onRetry={message.id === retryTargetId ? retryLast : undefined}
                  />
                ))}
              </CorrectContext>
            </TeachWordContext>
          </MessageThread>
        )}
      </div>

      <ComposerDock
        empty={messages.length === 0}
        before={
          // Revenir en bas après avoir remonté la conversation.
          showJump && messages.length > 0 ? (
            <button
              type="button"
              onClick={() => scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" })}
              aria-label="Revenir en bas de la conversation"
              className="absolute -top-10 left-1/2 grid size-9 -translate-x-1/2 place-items-center rounded-full border border-border bg-bg text-fg-muted shadow-lg transition hover:text-fg"
            >
              <IconArrowDown width={18} height={18} />
            </button>
          ) : null
        }
      >
          {!online ? (
            <p role="status" className="flex items-center gap-2 rounded-lg bg-warning-soft px-3 py-2 text-sm">
              <IconOffline width={16} height={16} />
              Tu es hors ligne. Tes messages pourront être envoyés au retour de la connexion.
            </p>
          ) : null}

          {anonymousLimitReached ? (
            // Fin de l'essai : seul un compte permet de continuer (une nouvelle conversation ne remet pas le compteur à zéro).
            <div role="status" className="trial-over flex flex-col items-center gap-3 rounded-2xl border border-[var(--persona-border,var(--border))] bg-[var(--persona-surface,var(--bg-subtle))] p-5 text-center sm:flex-row sm:text-left">
              <span aria-hidden="true" className="text-3xl">
                <Flower2 size="1em" strokeWidth={1.8} aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">Tu as utilisé tes {CHAT_LIMITS.guestTrialMessages} messages d&apos;essai</p>
                <p className="mt-0.5 text-sm text-fg-muted">Crée ton compte gratuit pour continuer avec Tamilya et retrouver tes conversations.</p>
              </div>
              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  onClick={() => openAuthDialog({ mode: "signin" })}
                  className="rounded-full border border-border bg-bg px-4 py-2 text-sm font-medium hover:bg-bg-muted"
                >
                  Se connecter
                </button>
                <button
                  type="button"
                  onClick={() => openAuthDialog({ mode: "signup", reason: "Crée ton compte gratuit pour continuer avec Tamilya." })}
                  className="rounded-full bg-[var(--persona,var(--accent))] px-4 py-2 text-sm font-semibold text-white hover:brightness-110"
                >
                  Créer mon compte
                </button>
              </div>
            </div>
          ) : limitReached ? (
            <div role="status" className="rounded-xl border border-border bg-bg-subtle p-4 text-sm">
              <p className="font-medium">Cette conversation a atteint sa longueur maximale.</p>
              <p className="mt-1 text-fg-muted">Démarre une nouvelle conversation pour continuer.</p>
            </div>
          ) : null}

          {voiceEnabled && voice.error ? (
            <p role="alert" className="mb-2 text-center text-sm text-danger">
              {voice.error}
            </p>
          ) : null}
          {/* La petite ligne d'avertissement passe au-dessus de la barre (demande du 2026-11-26). */}
          {!userId && !anonymousLimitReached && guestSent > 0 ? (
            <ChatFootnote>
              Encore {guestLeft} message{guestLeft > 1 ? "s" : ""} sans compte ·{" "}
              <button
                type="button"
                onClick={() => openAuthDialog({ mode: "signup", reason: "Crée ton compte gratuit pour continuer à parler avec Tamilya." })}
                className="font-semibold text-[var(--persona,var(--accent))] hover:underline"
              >
                Créer mon compte gratuit
              </button>
            </ChatFootnote>
          ) : (
            <ChatFootnote>{CHAT_DISCLAIMER}</ChatFootnote>
          )}
          {/* Le + (photo ou document, si « documents » est allumé : /admin/fonctionnalites) flotte à gauche de la barre, dans sa propre bulle. */}
          {/* Au repos, la ligne s'aligne sur les cartes et les messages ; dès qu'on écrit, elle s'étire en douceur sur toute la largeur. */}
          <ComposerRow>
            {user?.features?.includes("documents") ? (
              <PlusMenu
                disabled={blocked || !online || isStreaming}
                onFile={(file) => {
                  // Plusieurs fichiers possibles (un CV et le modèle à copier), dans les limites d'une question.
                  setSentFiles((current) => withSentFile(current, file));
                  // Le fichier est là : on peut taper la question tout de suite.
                  composerRef.current?.focus();
                }}
              />
            ) : null}
            <div className="relative min-w-0 flex-1">
              {dragging ? (
                // Fichier tenu à la souris au-dessus de la page : la barre s'entoure de sa couleur, sans rien cacher.
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 rounded-[1.6rem] ring-2 ring-[var(--persona,var(--accent))] ring-offset-2 ring-offset-[var(--bg)]">
                  <span className="absolute -top-7 left-1/2 -translate-x-1/2 rounded-full bg-[var(--persona,var(--accent))] px-2.5 py-0.5 text-xs font-medium whitespace-nowrap text-white shadow-sm">
                    Lâche pour joindre
                  </span>
                </div>
              ) : null}
              <Composer
                ref={composerRef}
                attachments={
                  sentFiles.length
                    ? sentFiles.map((file, index) => (
                        <SentFileChip key={`${index}-${file.name}`} file={file} onRemove={() => setSentFiles((current) => current.filter((other) => other !== file))} />
                      ))
                    : null
                }
                isStreaming={isStreaming}
                disabled={blocked || !online}
                disabledReason={!online ? "Hors ligne" : importing ? "Enregistrement…" : "Conversation terminée"}
                onSend={(text) => {
                  if (answerCapture) {
                    answerCapture.take(text);
                    return;
                  }
                  // « Chante », « dis-le à voix haute » : le vocal s'ouvre tout seul et elle répond à voix haute.
                  // Sauf juste après une histoire collée : « dis-le à voix haute » lance la lecture en 3D (voix et bruits).
                  const asked = messages.filter((m) => m.role === "user").map((m) => m.content).reverse();
                  // « Lis-moi une histoire » aussi : Tamilya l'invente et la joue en 3D, plutôt que de la dire en vocal simple.
                  const reading = Boolean(user?.isAdmin) && readingMode(text, asked) !== null;
                  if (!reading && voiceEnabled && online && voice.startWith && wantsSpokenReply(text)) voice.startWith(text, () => sendRef.current(text));
                  else {
                    // Les fichiers lisibles partent avec cette question, puis leurs vignettes disparaissent.
                    void send(text, undefined, false, sentFiles);
                    setSentFiles((current) => current.filter((file) => !file.attachment));
                  }
                }}
                onStop={() => abortRef.current?.abort()}
                placeholder={answerCapture?.placeholder ?? CHAT_PLACEHOLDER}
                // Conversation vide : des exemples défilent pour montrer ce que Tamilya sait faire ; ensuite, le texte reste fixe.
                examples={messages.length === 0 ? [...(user?.isAdmin ? [FOOD_EXAMPLE] : []), ...EXAMPLES] : undefined}
                trailing={
                  voiceEnabled ? (
                    <MicButton onClick={voice.start} disabled={blocked || !online || isStreaming} />
                  ) : null
                }
              />
            </div>
          </ComposerRow>
      </ComposerDock>

      <p className="sr-only" role="status" aria-live="polite">
        {liveStatus}
      </p>
      {voiceEnabled ? <VoiceOverlay voice={voice} /> : null}
    </div>
  );
}
