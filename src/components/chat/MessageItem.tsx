"use client";

import { splitAttachmentLabel } from "@/lib/chat/attachment";
import { MessageFiles } from "./MessageFiles";
import { Check } from "lucide-react";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { speak } from "@/lib/chat/voice";
import { IconCheck, IconCopy, IconRetry, IconSparkle, IconSpeaker, IconStop } from "@/components/ui/icons";
import type { ChatAttachment, ChatRole } from "@/lib/chat/types";
import { Correctable } from "./Correctable";
import { TamilyaBlob } from "./TamilyaBlob";
import { globeFlightFrames, takeGlobeOrigin } from "./globe-origin";
import { Markdown } from "./Markdown";
import { AttestationAsk } from "./attestation-ask";
import { useTypewriter } from "./useTypewriter";
import { MessageContext } from "./message-context";

export type UiMessageStatus = "complete" | "streaming" | "interrupted" | "error";

export type UiMessage = {
  id: string;
  role: ChatRole;
  content: string;
  status: UiMessageStatus;
  /** Information complémentaire (erreur, réponse tronquée…). */
  notice?: string;
  /** Mode maître : shimaoré retenu du message auquel cette réponse répond. */
  learned?: { french: string; shimaore: string }[];
  /** Ce que Tamilya vient de retenir sur la personne : « Mémoire mise à jour », discret, à ouvrir. */
  remembered?: string[];
  /** Question difficile : spécialistes consultés avant la réponse (montrés pendant l'attente). */
  team?: string[];
  /** Tamilya réfléchit (signalé en direct) : « Je réfléchis… » tant que la réponse n'a pas commencé. */
  thinking?: boolean;
  /** Tamilya cherche sur internet : « Je cherche sur internet… » à la place de « Je réfléchis… ». */
  searching?: boolean;
  /** Fichiers envoyés à l'instant avec ce message : les images s'y montrent en vignette (pas gardées ensuite). */
  files?: ChatAttachment[];
};

/** Texte lisible d'une réponse : sans blocs spéciaux (commande, créneaux), sans Markdown. */
function plainText(markdown: string) {
  return markdown
    .replace(/```[\s\S]*?```/g, "")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/[*_#>`]/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .trim();
}

/** Petit bouton d'action sous un message (copier, écouter…), avec infobulle. */
function Action({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="grid size-8 place-items-center rounded-lg text-fg-muted transition pointer-coarse:size-10 hover:bg-bg-muted hover:text-fg"
    >
      {children}
    </button>
  );
}

function CopyAction({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <Action
      label={copied ? "Copié" : "Copier"}
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => setCopied(true));
      }}
    >
      {copied ? <IconCheck width={16} height={16} className="text-success" /> : <IconCopy width={16} height={16} />}
    </Action>
  );
}

const noSubscribe = () => () => {};

/** Lecture à voix haute par le navigateur (shimaoré et français, voir speak) ; le globe de Tamilya suit la voix. */
function SpeakAction({ text }: { text: string }) {
  const [speaking, setSpeaking] = useState(false);
  const stopRef = useRef<(() => void) | null>(null);
  useEffect(() => () => stopRef.current?.(), []);
  // Lu après l'hydratation : le serveur ne sait pas si le navigateur peut lire à voix haute.
  const supported = useSyncExternalStore(noSubscribe, () => "speechSynthesis" in window, () => false);
  if (!supported) return null;
  return (
    <Action
      label={speaking ? "Arrêter la lecture" : "Écouter"}
      onClick={() => {
        stopRef.current?.();
        stopRef.current = null;
        if (speaking) return setSpeaking(false);
        setSpeaking(true);
        stopRef.current = speak(text, { onDone: () => setSpeaking(false) });
      }}
    >
      {speaking ? <IconStop width={14} height={14} /> : <IconSpeaker width={16} height={16} />}
    </Action>
  );
}

/** Durée du vol du grand globe de l'accueil jusqu'à la première réponse. */
const FLIGHT_MS = 900;
const noop = () => {};

/**
 * Avatar de Tamilya : son globe, à la couleur de sa personnalité. Il bouge
 * pendant qu'elle écrit, puis se fige. Au début d'une conversation, le grand
 * globe de l'accueil rétrécit et glisse jusqu'ici avant d'écrire.
 * Mémorisé : la réponse se redessine à chaque lettre, le globe (qui s’anime seul) non.
 */
const TamilyaAvatar = memo(function TamilyaAvatar({ writing }: { writing: boolean }) {
  const box = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!writing) return;
    const from = takeGlobeOrigin();
    const el = box.current;
    if (!el || !from || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const to = el.getBoundingClientRect();
    const flight = el.animate(globeFlightFrames(from, to), { duration: FLIGHT_MS });
    return () => flight.cancel();
    // Le vol ne se fait qu'à l'arrivée de la réponse.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    // inert : le globe se regarde, il ne prend ni le doigt ni le clavier.
    <span ref={box} aria-hidden="true" inert className="tamilya-avatar relative z-10 grid size-8 shrink-0 place-items-center">
      <TamilyaBlob label="Tamilya" onActivate={noop} size="2rem" goo={2} busy={writing} still={!writing} />
    </span>
  );
});

export const MessageItem = memo(function MessageItem({
  message,
  question,
  onRetry,
}: {
  message: UiMessage;
  /** Réponse de Tamilya : le message de l'utilisateur auquel elle répond. */
  question?: string;
  onRetry?: () => void;
}) {
  if (message.role === "user") {
    // Fichiers joints (« 📎 nom » en tête du message) : en cartes au-dessus de la bulle, pas en texte.
    const { names, text } = splitAttachmentLabel(message.content);
    return (
      <article className="group relative flex flex-col items-end">
        <h3 className="sr-only">Tu as écrit :</h3>
        {names.length ? <MessageFiles names={names} files={message.files} /> : null}
        {text ? (
          <div className="max-w-[88%] rounded-3xl rounded-br-lg bg-[var(--persona-soft,var(--bg-muted))] px-4 py-2.5 leading-relaxed whitespace-pre-wrap break-words sm:max-w-[75%]">
            {text}
          </div>
        ) : null}
        <div
          className={`absolute top-full right-0 z-10 items-center gap-0.5 pt-0.5 transition-opacity pointer-fine:flex pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:focus-within:opacity-100 ${
            onRetry ? "flex" : "hidden"
          }`}
        >
          {onRetry ? (
            <Action label="Relancer ce message" onClick={onRetry}>
              <IconRetry width={16} height={16} />
            </Action>
          ) : null}
          <CopyAction text={text} />
        </div>
      </article>
    );
  }

  return <AssistantMessage message={message} question={question} />;
});

function AssistantMessage({ message, question }: { message: UiMessage; question?: string }) {
  const streaming = message.status === "streaming";
  // Seule une réponse reçue en direct s'écrit lettre à lettre ; l'historique s'affiche d'un coup.
  const [animate] = useState(streaming);
  const { text, typing } = useTypewriter(message.content, { animate, finished: !streaming });
  const writing = streaming || typing;
  const waiting = writing && !text;
  const readable = writing ? "" : plainText(message.content);
  const info = useMemo(() => ({ id: message.id, fresh: animate, done: !streaming, content: message.content }), [message.id, animate, streaming, message.content]);

  return (
    <MessageContext value={info}>
    <AttestationAsk value={question ?? ""}>
    <article className="group flex min-w-0 gap-2.5 sm:gap-3" aria-busy={writing}>
      <h3 className="sr-only">Tamilya a répondu :</h3>
      <TamilyaAvatar writing={writing} />
      <div className="relative min-w-0 flex-1 pt-1">
        {waiting ? (
          <div>
            <p className="flex h-6 items-center gap-1 text-[var(--persona,var(--fg-muted))]" aria-label="Tamilya rédige une réponse">
              <span className="size-1.5 animate-bounce rounded-full bg-current" />
              <span className="size-1.5 animate-bounce rounded-full bg-current [animation-delay:120ms]" />
              <span className="size-1.5 animate-bounce rounded-full bg-current [animation-delay:240ms]" />
            </p>
            {message.team?.length ? <p className="mt-1 text-xs text-fg-muted">Je consulte : {message.team.join(", ")}…</p> : null}
            {message.searching ? (
              <p className="mt-1 text-xs text-fg-muted">Je cherche sur internet…</p>
            ) : message.thinking ? (
              <p className="mt-1 text-xs text-fg-muted">Je réfléchis…</p>
            ) : null}
          </div>
        ) : text ? (
          // Même arbre pendant et après l'écriture : sinon tout le message est redessiné à la fin
          // et les tableaux qu'il contient (cyclones, barge…) se rechargent une seconde fois.
          // Maître de Tamilya : sélection d'un passage pour le corriger, une fois la réponse finie.
          <Correctable messageId={message.id} reply={message.content} question={question} disabled={writing}>
            {/* Point qui clignote au bout du texte pendant que Tamilya écrit. */}
            <div className={writing ? "typing-cursor" : undefined}>
              <Markdown text={writing ? text : message.content} />
            </div>
          </Correctable>
        ) : null}

        {/* Mode maître : le shimaoré que Tamilya vient de retenir, pour voir qu'elle a bien appris. */}
        {message.learned?.length && !typing ? (
          <ul aria-label="Shimaoré retenu" className="learned-chips mt-2 flex flex-wrap gap-1.5">
            {message.learned.map((w) => (
              <li
                key={`${w.french}=${w.shimaore}`}
                className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success-soft px-2.5 py-1 text-xs"
              >
                <Check aria-hidden="true" className="size-3.5 text-success" strokeWidth={3} />
                <span className="text-fg-muted">Retenu :</span>
                <span className="font-medium">{w.french}</span>
                <span aria-hidden="true" className="text-fg-muted">
                  →
                </span>
                <span className="font-semibold text-success">{w.shimaore}</span>
              </li>
            ))}
          </ul>
        ) : null}

        {/* Comme ChatGPT : une petite mention, qu'on ouvre pour voir ce qui a été retenu. */}
        {message.remembered?.length && !typing ? (
          <details className="group mt-2 text-xs text-fg-muted">
            <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-full py-1 transition hover:text-fg [&::-webkit-details-marker]:hidden">
              <IconSparkle aria-hidden="true" width={14} height={14} />
              Mémoire mise à jour
            </summary>
            <div className="mt-1.5 rounded-xl border border-border bg-bg-subtle px-3 py-2.5">
              <ul className="space-y-1 text-fg">
                {message.remembered.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <a href="/parametres?rubrique=tamilya" className="mt-2 inline-block font-medium text-fg-muted underline-offset-2 hover:text-fg hover:underline">
                Gérer la mémoire
              </a>
            </div>
          </details>
        ) : null}

        {message.status === "interrupted" && !typing ? (
          <p className="mt-2 text-xs text-fg-muted">{message.notice ?? "Réponse interrompue."}</p>
        ) : null}

        {message.status === "error" && !typing ? (
          <p role="alert" className="mt-2 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
            {message.notice ?? "La réponse n'a pas pu être générée."}
          </p>
        ) : null}

        {/* Actions, une fois la réponse terminée : discrètes, visibles au survol sur ordinateur. */}
        {readable && message.status !== "error" ? (
          <div className="absolute top-full -left-1.5 z-10 flex items-center gap-0.5 pt-0.5 opacity-100 transition-opacity pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:focus-within:opacity-100">
            <CopyAction text={readable} />
            <SpeakAction text={readable} />
          </div>
        ) : null}
      </div>
    </article>
    </AttestationAsk>
    </MessageContext>
  );
}
