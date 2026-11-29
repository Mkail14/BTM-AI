import { Lock, MessageCircle, Send } from "lucide-react";

/**
 * Accueil de la page : un navigateur dessiné, un site d'exemple, et la bulle Tamilya
 * ouverte dans un coin, comme chez un vrai client. Les messages arrivent l'un après
 * l'autre (landing-rise) ; rien n'est chargé, tout est dessiné en CSS.
 * Les phrases sont celles du vrai widget (accueil) et de la documentation (Marahaba).
 */
export function HeroPreview() {
  return (
    <div aria-hidden="true" className="relative mx-auto w-full max-w-3xl select-none">
      {/* Halo rose sous la fenêtre. */}
      <div className="absolute inset-x-[10%] -bottom-6 h-24 rounded-full bg-[var(--persona,var(--accent))] opacity-25 blur-3xl" />

      <div className="relative overflow-hidden rounded-[1.25rem] border border-border bg-bg shadow-[0_40px_80px_-40px_rgb(0_0_0/0.45),0_0_0_1px_rgb(0_0_0/0.02)]">
        {/* Barre du navigateur. */}
        <div className="flex h-10 items-center gap-3 border-b border-border bg-fg/[0.03] px-4">
          <span className="flex gap-1.5">
            <span className="size-2.5 rounded-full bg-[#ff5f57]" />
            <span className="size-2.5 rounded-full bg-[#febc2e]" />
            <span className="size-2.5 rounded-full bg-[#28c840]" />
          </span>
          <span className="mx-auto flex h-6 w-full max-w-60 items-center justify-center gap-1.5 rounded-md bg-fg/[0.05] text-[11px] text-fg-muted">
            <Lock className="size-3" />
            lagon-voyages.yt
          </span>
          <span className="w-10" />
        </div>

        {/* Le site du client : de simples formes. */}
        <div className="relative h-[21.5rem] overflow-hidden sm:h-[22rem]">
          <div className="flex items-center justify-between px-5 pt-4 sm:px-7">
            <span className="h-3 w-24 rounded-full bg-fg/15" />
            <span className="hidden gap-3 sm:flex">
              <span className="h-2 w-10 rounded-full bg-fg/10" />
              <span className="h-2 w-10 rounded-full bg-fg/10" />
              <span className="h-2 w-10 rounded-full bg-fg/10" />
            </span>
          </div>
          <div className="mt-6 grid gap-4 px-5 sm:mt-8 sm:grid-cols-[1.1fr_1fr] sm:px-7">
            <div className="flex flex-col gap-2.5">
              <span className="h-5 w-[85%] rounded-lg bg-fg/[0.14]" />
              <span className="h-5 w-[60%] rounded-lg bg-fg/[0.14]" />
              <span className="mt-2 h-2.5 w-[90%] rounded-full bg-fg/[0.07]" />
              <span className="h-2.5 w-[75%] rounded-full bg-fg/[0.07]" />
              <span className="mt-3 h-8 w-28 rounded-full bg-fg/[0.12]" />
            </div>
            <div className="hidden h-40 rounded-2xl bg-[linear-gradient(135deg,#7dd3fc55,#0e749055)] sm:block" />
          </div>
          <div className="mt-6 grid grid-cols-3 gap-3 px-5 sm:px-7">
            <span className="h-16 rounded-xl bg-fg/[0.05]" />
            <span className="h-16 rounded-xl bg-fg/[0.05]" />
            <span className="h-16 rounded-xl bg-fg/[0.05]" />
          </div>

          {/* La fenêtre de Tamilya, ouverte au-dessus de sa bulle. */}
          <div className="landing-rise absolute right-3 bottom-16 w-[15.5rem] overflow-hidden rounded-2xl border border-border bg-bg shadow-[0_24px_48px_-20px_rgb(0_0_0/0.45)] [animation-delay:450ms] sm:right-5 sm:w-[17.5rem]">
            <div className="flex items-center gap-2.5 bg-[var(--persona,var(--accent))] px-3.5 py-2.5 text-white">
              <span className="grid size-7 place-items-center rounded-full bg-white/20 text-xs font-semibold">T</span>
              <span className="min-w-0">
                <span className="block text-[13px] leading-tight font-semibold">Tamilya</span>
                <span className="block text-[10px] leading-tight opacity-80">Parle shimaoré · GROUPE BTM</span>
              </span>
            </div>
            <div className="flex flex-col gap-2 px-3 py-3 text-[12px] leading-snug">
              <p className="landing-rise max-w-[88%] self-start rounded-2xl rounded-bl-md bg-fg/[0.06] px-3 py-2 [animation-delay:800ms]">
                Karibu ! Je suis Tamilya. Comment puis-je vous aider ?
              </p>
              <p className="landing-rise max-w-[88%] self-end rounded-2xl rounded-br-md bg-[var(--persona,var(--accent))] px-3 py-2 text-white [animation-delay:1500ms]">
                Comment on dit merci en shimaoré ?
              </p>
              <p className="landing-rise max-w-[88%] self-start rounded-2xl rounded-bl-md bg-fg/[0.06] px-3 py-2 [animation-delay:2300ms]">
                Merci se dit « Marahaba » !
              </p>
            </div>
            <div className="flex items-center gap-2 border-t border-border px-3 py-2">
              <span className="h-7 flex-1 rounded-full bg-fg/[0.05]" />
              <span className="grid size-7 place-items-center rounded-full bg-[var(--persona,var(--accent))] text-white">
                <Send className="size-3.5" />
              </span>
            </div>
          </div>

          {/* La bulle. */}
          <span className="landing-rise absolute right-3 bottom-3 grid size-11 place-items-center rounded-full bg-[var(--persona,var(--accent))] text-white shadow-[0_10px_24px_-8px_var(--persona,var(--accent))] [animation-delay:250ms] sm:right-5">
            <MessageCircle className="size-5" />
          </span>
        </div>
      </div>
    </div>
  );
}
