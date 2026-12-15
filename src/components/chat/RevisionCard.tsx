"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { REVISION_BLOCK, REVISION_RESULT } from "@/lib/revision/intent";
import { isRightAnswer, parseRevision, stableShuffle, stepLabel, type Revision, type RevisionStep } from "@/lib/revision/model";
import { ASK_TAMILYA_EVENT, captureAnswer, FOCUS_COMPOSER_EVENT, useMessageInfo } from "./message-context";

/**
 * Série de révision écrite par Tamilya (bloc ```revision```) : une question à la fois, comme un
 * petit jeu. Réponse vue tout de suite, série de bonnes réponses, score à la fin, puis on revoit
 * ses erreurs ou on demande une autre série à Tamilya. Tout se joue sur l'appareil.
 *
 * Les emojis sont voulus ici (2026-12-15) : la révision doit donner envie, pas faire « pro ».
 */

const PERSONA = "var(--persona,var(--accent))";
const FENCE = "```";

const BRAVO = ["Bravo ! 🎉", "Yes ! 💪", "Parfait ✨", "Trop fort 🔥", "Exactement ! 🎯", "Bien joué 👏"];
const OUPS = ["Presque ! 🤏", "Pas tout à fait 😅", "Raté, mais tu vas l'avoir 💪", "Oups ! 🙈", "Pas cette fois 😬"];

/** Le bloc complet dans la réponse entière : la série ne commence qu'une fois écrite en entier. */
function fullBlock(content: string | undefined, typed: string): { text: string; closed: boolean } {
  if (!content) return { text: typed, closed: true };
  const start = content.indexOf(FENCE + REVISION_BLOCK + "\n");
  if (start < 0) return { text: typed, closed: true };
  const from = start + FENCE.length + REVISION_BLOCK.length + 1;
  const end = content.indexOf(FENCE, from);
  return end < 0 ? { text: content.slice(from), closed: false } : { text: content.slice(from, end), closed: true };
}

function ask(text: string) {
  window.dispatchEvent(new CustomEvent<string>(ASK_TAMILYA_EVENT, { detail: text }));
}

export function RevisionCard({ spec }: { spec: string }) {
  const info = useMessageInfo();
  const block = fullBlock(info?.content, spec);
  const revision = useMemo(() => parseRevision(block.text), [block.text]);

  if (!block.closed) {
    return (
      <Frame title="Révision">
        <p className="py-6 text-center text-fg-muted">Je te prépare ta série… ✏️</p>
      </Frame>
    );
  }
  if (!revision.steps.length) return null;
  return <Game key={block.text} revision={revision} />;
}

function Frame({ title, right, children, progress }: { title: string; right?: ReactNode; children: ReactNode; progress?: number }) {
  return (
    <section aria-label={`Révision : ${title}`} className="not-prose my-3 overflow-hidden rounded-2xl border border-border bg-bg text-sm">
      <div className="flex items-center gap-2 px-4 pt-3 pb-2">
        <span aria-hidden="true">🧠</span>
        <p className="min-w-0 flex-1 truncate font-semibold">{title}</p>
        {right}
      </div>
      <div className="mx-4 h-1.5 overflow-hidden rounded-full bg-bg-muted" aria-hidden="true">
        <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.round((progress ?? 0) * 100)}%`, background: PERSONA }} />
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

type Verdict = { right: boolean; reveal?: string; why?: string };

function Game({ revision }: { revision: Revision }) {
  const all = useMemo(() => revision.steps.map((_, i) => i), [revision]);
  const [order, setOrder] = useState(all);
  const [at, setAt] = useState(0);
  const [results, setResults] = useState<Record<number, boolean>>({});
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [streak, setStreak] = useState(0);
  const [best, setBest] = useState(0);
  const [round, setRound] = useState(0);
  const [memoryTries, setMemoryTries] = useState<number | null>(null);
  const [asked, setAsked] = useState(false);

  const done = at >= order.length;
  const index = order[at];
  const step = revision.steps[index];
  const title = revision.title || "Révision";

  const answer = (right: boolean, extra: Omit<Verdict, "right"> = {}) => {
    setResults((r) => ({ ...r, [index]: right }));
    const next = right ? streak + 1 : 0;
    setStreak(next);
    setBest((b) => Math.max(b, next));
    setVerdict({ right, ...extra });
  };
  const next = () => {
    setVerdict(null);
    setAt((a) => a + 1);
  };
  const restart = (indexes: number[]) => {
    setOrder(indexes);
    setAt(0);
    setResults({});
    setVerdict(null);
    setStreak(0);
    setRound((r) => r + 1);
    setAsked(false);
  };

  const scored = order.filter((i) => revision.steps[i].kind !== "memory");
  const good = scored.filter((i) => results[i]).length;
  const missed = scored.filter((i) => results[i] === false);

  const right = done ? (
    <span className="shrink-0 text-xs text-fg-muted tabular-nums">{scored.length ? `${good}/${scored.length}` : ""}</span>
  ) : (
    <span className="flex shrink-0 items-center gap-2 text-xs text-fg-muted tabular-nums">
      {streak >= 2 ? <span className="revision-pop font-semibold text-fg">🔥 {streak}</span> : null}
      {at + 1}/{order.length}
    </span>
  );

  if (done) {
    const ratio = scored.length ? good / scored.length : 1;
    const [emoji, line] =
      ratio === 1 ? ["🏆", "Sans faute ! Tu maîtrises."] : ratio >= 0.7 ? ["🎉", "Très bien ! Encore un petit effort."] : ratio >= 0.4 ? ["💪", "Pas mal ! On revoit ce qui coince ?"] : ["📚", "C'est en se trompant qu'on retient. On recommence ?"];
    const send = (text: string) => {
      setAsked(true);
      ask(text);
    };
    const resultText = () => {
      const lines = [`${REVISION_RESULT} « ${title} » : ${good}/${scored.length}.`];
      if (missed.length) lines.push(`J'ai raté : ${missed.map((i) => stepLabel(revision.steps[i])).join(" ; ")}.`);
      return lines.join(" ");
    };
    return (
      <Frame title={title} right={right} progress={1}>
        <div className="space-y-4 text-center">
          <div>
            <p className="revision-pop text-5xl" aria-hidden="true">
              {emoji}
            </p>
            {scored.length ? <p className="mt-2 text-2xl font-bold tabular-nums">{good} / {scored.length}</p> : null}
            <p className="mt-1 text-fg-muted">{line}</p>
            {best >= 3 ? <p className="mt-1 text-xs text-fg-muted">Meilleure série : 🔥 {best} d&apos;affilée</p> : null}
            {memoryTries !== null ? <p className="mt-1 text-xs text-fg-muted">Memory fini en {memoryTries} coups 🧩</p> : null}
          </div>
          {missed.length ? (
            <ul className="space-y-1 rounded-xl bg-bg-muted p-3 text-left text-xs">
              <li className="font-medium">À revoir :</li>
              {missed.map((i) => (
                <li key={i}>❌ {stepLabel(revision.steps[i])}</li>
              ))}
            </ul>
          ) : null}
          <div className="grid gap-2">
            {missed.length ? <Primary onClick={() => restart(missed)}>Revoir mes erreurs 🔁</Primary> : null}
            <Primary disabled={asked} onClick={() => send(`${resultText()} Fais-moi une nouvelle série${missed.length ? ", surtout sur ce que j'ai raté" : ", un peu plus difficile"}.`)}>
              {asked ? "C'est demandé à Tamilya ✅" : "Une autre série ✨"}
            </Primary>
            <button type="button" onClick={() => restart(all)} className="rounded-full px-4 py-2.5 text-fg-muted hover:bg-bg-muted">
              Recommencer depuis le début
            </button>
          </div>
          <div className="flex flex-wrap justify-center gap-1.5">
            {[
              ["🃏 Cartes", "en cartes à retourner"],
              ["🧩 Memory", "en memory"],
              ["✅ QCM", "en QCM"],
              ["✍️ À trous", "en phrases à trous"],
            ].map(([label, how]) => (
              <button
                key={label}
                type="button"
                disabled={asked}
                onClick={() => send(`${resultText()} Refais-moi ça ${how} sur « ${title} ».`)}
                className="rounded-full border border-border px-3 py-1.5 text-xs hover:bg-bg-muted disabled:opacity-45"
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </Frame>
    );
  }

  return (
    <Frame title={title} right={right} progress={at / order.length}>
      <div key={`${round}-${at}`} className="revision-in space-y-3">
        <Step step={step} seed={`${round}-${index}`} first={at === 0} locked={verdict !== null} onAnswer={answer} onMemoryDone={setMemoryTries} onSkip={next} />
        {verdict ? (
          <div className={`revision-in rounded-xl p-3 ${verdict.right ? "bg-success-soft" : "bg-danger-soft"}`} role="status">
            <p className={`font-semibold ${verdict.right ? "text-success" : "text-danger"}`}>{verdict.right ? BRAVO[(at + round) % BRAVO.length] : OUPS[(at + round) % OUPS.length]}</p>
            {verdict.reveal ? <p className="mt-1">Réponse : <strong>{verdict.reveal}</strong></p> : null}
            {verdict.why ? <p className="mt-1 text-fg-muted">💡 {verdict.why}</p> : null}
          </div>
        ) : null}
        {verdict ? (
          <Primary autoFocus onClick={next}>
            {at + 1 < order.length ? "Suivant ➜" : "Voir mon score 🏁"}
          </Primary>
        ) : null}
      </div>
    </Frame>
  );
}

function Primary({ children, onClick, disabled, autoFocus }: { children: ReactNode; onClick: () => void; disabled?: boolean; autoFocus?: boolean }) {
  return (
    <button
      type="button"
      autoFocus={autoFocus}
      disabled={disabled}
      onClick={onClick}
      className="w-full rounded-full px-4 py-3 font-medium text-white transition hover:brightness-110 active:scale-[0.99] disabled:opacity-45"
      style={{ background: PERSONA }}
    >
      {children}
    </button>
  );
}

type StepProps = {
  step: RevisionStep;
  seed: string;
  locked: boolean;
  /** Première question de la série : rien ne prend la main tout seul. */
  first: boolean;
  onAnswer: (right: boolean, extra?: Omit<Verdict, "right">) => void;
  onMemoryDone: (tries: number) => void;
  onSkip: () => void;
};

function Step(props: StepProps) {
  const { step } = props;
  if (step.kind === "qcm") return <Choices {...props} prompt={step.question} options={step.options} answer={step.answer} why={step.why} shuffle />;
  if (step.kind === "vf") return <Choices {...props} prompt={step.statement} label="Vrai ou faux ?" options={["Vrai 👍", "Faux 👎"]} answer={step.answer ? 0 : 1} why={step.why} />;
  if (step.kind === "trou") return <Blank {...props} sentence={step.sentence} answers={step.answers} why={step.why} />;
  if (step.kind === "carte") return <FlashCard {...props} front={step.front} back={step.back} why={step.why} />;
  return <Memory {...props} pairs={step.pairs} />;
}

function Choices({
  prompt,
  label,
  options,
  answer,
  why,
  shuffle,
  seed,
  locked,
  onAnswer,
}: StepProps & { prompt: string; label?: string; options: string[]; answer: number; why?: string; shuffle?: boolean }) {
  const shown = useMemo(() => {
    const list = options.map((text, i) => ({ text, i }));
    return shuffle ? stableShuffle(list, seed + prompt) : list;
  }, [options, shuffle, seed, prompt]);
  const [picked, setPicked] = useState<number | null>(null);
  return (
    <div className="space-y-3">
      {label ? <p className="text-xs font-medium text-fg-muted">{label}</p> : null}
      <p className="text-base font-medium">{prompt}</p>
      <div className="grid gap-2">
        {shown.map(({ text, i }, n) => {
          const isAnswer = i === answer;
          const state = !locked ? "" : isAnswer ? "border-success bg-success-soft" : picked === i ? "revision-shake border-danger bg-danger-soft" : "opacity-50";
          return (
            <button
              key={i}
              type="button"
              disabled={locked}
              onClick={() => {
                setPicked(i);
                onAnswer(isAnswer, { why });
              }}
              className={`flex min-h-12 w-full items-center gap-3 rounded-xl border border-border px-3 py-2.5 text-left transition hover:bg-bg-muted active:scale-[0.99] ${state}`}
            >
              {label ? null : (
                <span className="grid size-6 shrink-0 place-items-center rounded-md border border-border text-xs text-fg-muted" aria-hidden="true">
                  {String.fromCharCode(65 + n)}
                </span>
              )}
              <span className="min-w-0 flex-1">{text}</span>
              {locked && isAnswer ? <span aria-hidden="true">✅</span> : locked && picked === i ? <span aria-hidden="true">❌</span> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Phrase à trous : pas de deuxième champ dans la carte, la réponse se tape dans la barre du bas
 * (demandé le 2026-12-15). La barre n'écoute la carte que lorsqu'elle est à l'écran : en remontant
 * dans la conversation, on écrit de nouveau à Tamilya.
 */
function Blank({ sentence, answers, why, locked, first, onAnswer }: StepProps & { sentence: string; answers: string[]; why?: string }) {
  const [given, setGiven] = useState<string | null>(null);
  const [onScreen, setOnScreen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const parts = sentence.split(/_{2,}|…{1,}|\.{3,}/);
  const check = (typed: string | null) => {
    const right = typed !== null && isRightAnswer(typed, answers);
    setGiven(typed);
    onAnswer(right, { reveal: right && typed?.trim().toLowerCase() === answers[0].toLowerCase() ? undefined : answers[0], why });
  };
  const latest = useRef(check);
  useEffect(() => {
    latest.current = check;
  });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const watch = new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting), { threshold: 0.4 });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (locked || !onScreen) return;
    return captureAnswer({ placeholder: "Ta réponse… ✍️", take: (text) => latest.current(text.trim()) });
  }, [locked, onScreen]);
  // Arrivé là en touchant « Suivant » : la barre du bas prend la main pour taper tout de suite.
  useEffect(() => {
    if (!first) window.dispatchEvent(new Event(FOCUS_COMPOSER_EVENT));
  }, [first]);

  const blank = (
    <span className="mx-1 inline-block min-w-16 border-b-2 px-1 align-baseline" style={{ borderColor: PERSONA }}>
      {given ?? "\u00a0"}
    </span>
  );
  return (
    <div ref={box} className="space-y-3">
      <p className="text-xs font-medium text-fg-muted">Complète la phrase ✍️</p>
      <p className="text-base font-medium">
        {parts.length > 1
          ? parts.map((part, i) => (
              <span key={i}>
                {part}
                {i < parts.length - 1 ? blank : null}
              </span>
            ))
          : (
              <>
                {sentence} {blank}
              </>
            )}
      </p>
      {!locked ? (
        <div className="flex items-center justify-between gap-2 text-xs text-fg-muted">
          <span>Écris ta réponse en bas ⬇️</span>
          <button type="button" onClick={() => check(null)} className="underline-offset-2 hover:underline">
            Je ne sais pas 🤷
          </button>
        </div>
      ) : null}
    </div>
  );
}

function FlashCard({ front, back, why, onAnswer, onSkip }: StepProps & { front: string; back: string; why?: string }) {
  const [flipped, setFlipped] = useState(false);
  const judge = (right: boolean) => {
    // Carte : on se note soi-même, puis on passe tout de suite à la suivante.
    onAnswer(right);
    onSkip();
  };
  return (
    <div className="space-y-3">
      <p className="text-xs font-medium text-fg-muted">{flipped ? "Tu le savais ?" : "Réfléchis, puis retourne la carte 🃏"}</p>
      <button type="button" onClick={() => setFlipped((f) => !f)} className="revision-flip block w-full" aria-label={flipped ? "Retourner la carte (recto)" : "Retourner la carte (verso)"}>
        <span className={`revision-flip-inner block min-h-36 ${flipped ? "is-flipped" : ""}`}>
          <span className="revision-face grid min-h-36 place-items-center rounded-2xl border-2 p-4 text-lg font-semibold" style={{ borderColor: PERSONA }}>
            {front}
          </span>
          <span className="revision-face revision-back grid min-h-36 place-items-center rounded-2xl p-4 text-base text-white" style={{ background: PERSONA }}>
            <span>
              {back}
              {why ? <span className="mt-2 block text-xs opacity-85">💡 {why}</span> : null}
            </span>
          </span>
        </span>
      </button>
      {flipped ? (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => judge(false)} className="rounded-full border border-border px-3 py-3 font-medium hover:bg-bg-muted">
            Pas encore 🤔
          </button>
          <button type="button" onClick={() => judge(true)} className="rounded-full px-3 py-3 font-medium text-white" style={{ background: PERSONA }}>
            Je savais 😎
          </button>
        </div>
      ) : (
        <Primary onClick={() => setFlipped(true)}>Retourner 🔄</Primary>
      )}
    </div>
  );
}

function Memory({ pairs, seed, onAnswer, onMemoryDone, onSkip }: StepProps & { pairs: [string, string][] }) {
  const tiles = useMemo(() => stableShuffle(pairs.flatMap(([a, b], pair) => [{ text: a, pair, id: pair * 2 }, { text: b, pair, id: pair * 2 + 1 }]), seed + pairs.length), [pairs, seed]);
  const [open, setOpen] = useState<number[]>([]);
  const [found, setFound] = useState<Set<number>>(new Set());
  const [tries, setTries] = useState(0);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const finished = found.size === pairs.length;

  const tap = (id: number) => {
    if (open.length >= 2 || open.includes(id) || finished) return;
    const tile = tiles.find((t) => t.id === id)!;
    if (found.has(tile.pair)) return;
    const now = [...open, id];
    setOpen(now);
    if (now.length < 2) return;
    setTries((t) => t + 1);
    const first = tiles.find((t) => t.id === now[0])!;
    if (first.pair === tile.pair) {
      const nextFound = new Set(found).add(tile.pair);
      setFound(nextFound);
      setOpen([]);
      if (nextFound.size === pairs.length) {
        onMemoryDone(tries + 1);
        onAnswer(true);
      }
    } else {
      timer.current = window.setTimeout(() => setOpen([]), 900);
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-xs font-medium text-fg-muted">
        Memory 🧩 retrouve les paires · {found.size}/{pairs.length} · {tries} coup{tries > 1 ? "s" : ""}
      </p>
      <div className={`grid gap-2 ${tiles.length > 9 ? "grid-cols-4" : "grid-cols-3"}`}>
        {tiles.map((t) => {
          const shown = open.includes(t.id) || found.has(t.pair);
          const wrong = open.length === 2 && open.includes(t.id) && !found.has(t.pair);
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => tap(t.id)}
              aria-label={shown ? t.text : "Carte cachée"}
              className={`grid min-h-16 place-items-center rounded-xl border p-1.5 text-center text-xs leading-tight break-words transition ${
                found.has(t.pair) ? "border-success bg-success-soft" : wrong ? "revision-shake border-danger bg-danger-soft" : shown ? "border-border bg-bg" : "border-transparent text-white"
              }`}
              style={shown ? undefined : { background: PERSONA }}
            >
              {shown ? t.text : "?"}
            </button>
          );
        })}
      </div>
      {!finished ? (
        <button type="button" onClick={onSkip} className="text-xs text-fg-muted underline-offset-2 hover:underline">
          Passer le memory
        </button>
      ) : null}
    </div>
  );
}
