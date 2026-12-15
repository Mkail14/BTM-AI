"use client";

import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { COLORS, tint } from "@/lib/cv/designs";
import { contactLine, fullName, isSimpleSection, type CvContact, type CvData, type CvEntry, type CvSection } from "@/lib/cv/model";
import { BAND, DATE_COLUMN, INK, MARGIN, MIN_SCALE, PAGE, RULE, SCALE_STEP, SIDEBAR, SIZE, SOFT } from "@/lib/cv/theme";

/**
 * La feuille du CV dans la conversation, dans son design, aux proportions exactes d'une page A4
 * (mêmes mesures que le PDF, theme.ts). Pendant que Tamilya écrit, le texte apparaît sur la page
 * au fil de l'écriture, avec un curseur au bout ; la page rétrécit son texte comme le PDF pour
 * tenir sur une feuille.
 *
 * Unités : --k = un point PDF à la largeur de l'écran ; --s = échelle pour tenir sur une page.
 */

const SANS = "Helvetica, Arial, 'Liberation Sans', sans-serif";
const SERIF = "'Times New Roman', Times, 'Liberation Serif', serif";

/** Mesure fixe (marges, colonne) et mesure qui suit l'échelle du texte. */
const u = (n: number) => `calc(var(--k) * ${n})`;
const p = (n: number) => `calc(var(--k) * var(--s, 1) * ${n})`;
const hairline = (n: number) => `max(1px, ${u(n)})`;

const text = (size: number, lead: number, more: CSSProperties = {}): CSSProperties => ({ fontSize: p(size), lineHeight: lead, ...more });

export function CvPaper({ cv, contact, writing }: { cv: CvData; contact: CvContact; writing: boolean }) {
  const page = useRef<HTMLDivElement>(null);
  const d = cv.design;
  const accent = COLORS[d.color];
  const body = d.font === "serif" ? SERIF : SANS;
  const head = d.font === "sans" ? SANS : SERIF;
  const name = fullName(contact);
  const contacts = contactLine(contact, cv.extra);
  const column = d.layout === "colonne";
  const sideSections = column ? cv.sections.filter((s) => isSimpleSection(s) && s.entries.length) : [];

  // Comme le PDF : la plus grande échelle qui tient sur une page, sans descendre sous 80 %.
  // Mesuré avant l'affichage : aucun saut visible.
  useLayoutEffect(() => {
    const el = page.current;
    if (!el) return;
    const height = (el.clientWidth / PAGE.width) * PAGE.height;
    let scale = 1;
    el.style.setProperty("--s", "1");
    while (el.scrollHeight > height + 1 && scale > MIN_SCALE) {
      scale = Math.max(MIN_SCALE, Math.round((scale - SCALE_STEP) * 100) / 100);
      el.style.setProperty("--s", String(scale));
    }
    el.dataset.over = el.scrollHeight > height + 1 ? "1" : "0";
  });

  const caret = (key: string): ReactNode => (writing && cv.tail === key ? <span className="cv-caret" aria-hidden="true" /> : null);
  const nameStyle = { fontFamily: head, fontWeight: 700, color: name ? undefined : "#9ca3af" };
  const shownName = name || "Prénom NOM";

  // ——— En-tête ———
  let header: ReactNode = null;
  if (d.layout === "classique" || d.layout === "chrono" || d.layout === "centre") {
    const centre = d.layout === "centre";
    header = (
      <header style={{ textAlign: centre ? "center" : undefined }}>
        <p style={{ ...text(d.layout === "chrono" ? 26 : SIZE.name, 1.15), ...nameStyle }}>{shownName}</p>
        {cv.title ? (
          <p style={text(centre || d.layout === "chrono" ? 12.5 : SIZE.title, 1.3, { color: accent, marginTop: p(6) })}>
            {cv.title}
            {caret("title")}
          </p>
        ) : null}
        {contacts.length ? (
          <p style={text(centre ? 9.3 : SIZE.contact, 1.38, { color: SOFT, marginTop: p(3) })}>
            {contacts.join("  ·  ")}
            {caret("extra")}
          </p>
        ) : null}
        <div
          style={
            centre
              ? { width: p(60), height: hairline(1.5), background: accent, margin: `${p(10)} auto ${p(16)}` }
              : { height: hairline(d.layout === "chrono" ? 0.6 : 1.2), background: d.layout === "chrono" ? INK : accent, margin: `${p(8)} 0 ${p(14)}` }
          }
        />
      </header>
    );
  } else if (d.layout === "bandeau") {
    header = (
      <header style={{ background: accent, color: "#fff", margin: `0 ${u(-MARGIN.x)} ${p(BAND.after)}`, padding: `${p(BAND.top)} ${u(MARGIN.x)} ${p(BAND.bottom)}` }}>
        <p style={{ ...text(26, 1.15), ...nameStyle, color: name ? "#fff" : tint(accent, 0.5) }}>{shownName}</p>
        {cv.title ? (
          <p style={text(12.5, 1.3, { marginTop: p(6) })}>
            {cv.title}
            {caret("title")}
          </p>
        ) : null}
        {contacts.length ? (
          <p style={text(SIZE.contact, 1.4, { color: tint(accent, 0.72), marginTop: p(6) })}>
            {contacts.join("  ·  ")}
            {caret("extra")}
          </p>
        ) : null}
      </header>
    );
  }

  // ——— Rubriques ———
  const sectionTitle = (section: CvSection, i: number) => {
    const label = (
      <>
        {section.title}
        {caret(`s${i}`)}
      </>
    );
    if (d.layout === "bandeau") {
      return (
        <h4 style={text(12, 1.1, { fontFamily: head, fontWeight: 700, color: INK, margin: `${p(12)} 0 ${p(8)}`, display: "flex", alignItems: "center", gap: p(7) })}>
          <span aria-hidden="true" style={{ width: p(3.2), height: p(12), background: accent, flexShrink: 0 }} />
          <span>{label}</span>
        </h4>
      );
    }
    if (d.layout === "centre") {
      return (
        <h4 style={text(SIZE.section, 1.1, { fontFamily: head, fontWeight: 700, color: accent, textTransform: "uppercase", margin: `${p(12)} 0 ${p(9)}`, display: "flex", alignItems: "center", gap: p(10) })}>
          <span aria-hidden="true" style={{ flex: 1, height: hairline(0.6), background: RULE }} />
          <span>{label}</span>
          <span aria-hidden="true" style={{ flex: 1, height: hairline(0.6), background: RULE }} />
        </h4>
      );
    }
    const line =
      d.layout === "colonne"
        ? { width: p(28), height: hairline(1.5), background: accent }
        : { height: hairline(d.layout === "chrono" ? 0.9 : 0.6), background: d.layout === "chrono" ? accent : RULE };
    return (
      <div style={{ margin: `${p(10)} 0 ${p(9)}` }}>
        <h4 style={text(SIZE.section, 1.1, { fontFamily: head, fontWeight: 700, color: d.layout === "chrono" ? INK : accent, textTransform: "uppercase", marginBottom: p(4) })}>{label}</h4>
        <div aria-hidden="true" style={line} />
      </div>
    );
  };

  const bullet = (square: boolean): CSSProperties => ({
    position: "absolute",
    left: p(square ? 2.2 : 2.1),
    top: `calc(${p(SIZE.detail)} * 0.7 - ${p(square ? 1.3 : 1.3)})`,
    width: p(2.6),
    height: p(2.6),
    borderRadius: square ? 0 : "9999px",
    background: square ? accent : SOFT,
  });

  const details = (entry: CvEntry, key: string, indent: number, square = false) =>
    entry.details.length ? (
      <ul style={{ marginTop: p(2), paddingLeft: p(indent) }}>
        {entry.details.map((detail, k) => (
          <li key={k} className="cv-in" style={text(SIZE.detail, 1.4, { position: "relative", paddingLeft: p(11) })}>
            <span aria-hidden="true" style={bullet(square)} />
            {detail}
            {caret(`${key}d${k}`)}
          </li>
        ))}
      </ul>
    ) : null;

  const entry = (item: CvEntry, key: string, index: number) => {
    const spacing = { marginTop: index ? p(7) : 0 };
    const headText = (
      <>
        {item.head}
        {caret(key)}
      </>
    );
    if (d.layout === "chrono") {
      return (
        <div key={key} className="cv-in" style={{ ...spacing, display: "flex" }}>
          <p style={text(9.3, 1.35, { color: SOFT, width: p(DATE_COLUMN), flexShrink: 0, paddingRight: p(10), paddingTop: p(1) })}>{item.dates}</p>
          <div style={{ minWidth: 0, flex: 1 }}>
            <p style={text(SIZE.head, 1.3, { fontWeight: 700 })}>{headText}</p>
            {item.place ? <p style={text(SIZE.place, 1.35, { color: SOFT, fontStyle: "italic" })}>{item.place}</p> : null}
            {details(item, key, 0)}
          </div>
        </div>
      );
    }
    if (d.layout === "bandeau") {
      const meta = [item.place, item.dates].filter(Boolean).join("  ·  ");
      return (
        <div key={key} className="cv-in" style={spacing}>
          <p style={text(SIZE.head, 1.3, { fontWeight: 700 })}>{headText}</p>
          {meta ? <p style={text(SIZE.dates, 1.4, { color: accent })}>{meta}</p> : null}
          {details(item, key, 0, true)}
        </div>
      );
    }
    return (
      <div key={key} className="cv-in" style={spacing}>
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: p(12) }}>
          <p style={text(SIZE.head, 1.3, { fontWeight: 700, minWidth: 0 })}>{headText}</p>
          {item.dates ? <p style={text(SIZE.dates, 1.3, { color: SOFT, flexShrink: 0, whiteSpace: "nowrap" })}>{item.dates}</p> : null}
        </div>
        {item.place ? <p style={text(SIZE.place, 1.35, { color: SOFT, fontStyle: "italic" })}>{item.place}</p> : null}
        {details(item, key, 0)}
      </div>
    );
  };

  const simpleList = (section: CvSection, i: number) => {
    const items = section.entries.map((e, j) => (
      <span key={j} className="cv-in">
        {e.head}
        {caret(`s${i}e${j}`)}
      </span>
    ));
    if (d.layout === "centre" || d.layout === "chrono") {
      return (
        <p style={text(SIZE.simple, 1.5, { textAlign: d.layout === "centre" ? "center" : undefined, paddingLeft: d.layout === "chrono" ? p(DATE_COLUMN) : undefined })}>
          {items.map((item, j) => (
            <span key={j}>
              {j ? "  ·  " : ""}
              {item}
            </span>
          ))}
        </p>
      );
    }
    if (d.layout === "bandeau") {
      return (
        <div style={{ display: "flex", flexWrap: "wrap", gap: p(5) }}>
          {items.map((item, j) => (
            <span key={j} style={text(SIZE.simple, 1, { background: tint(accent, 0.88), padding: `${p(3.5)} ${p(6)}` })}>
              {item}
            </span>
          ))}
        </div>
      );
    }
    const twoColumns = section.entries.length >= 3 && section.entries.every((e) => e.head.length <= 38);
    return (
      <ul style={{ display: "grid", gridTemplateColumns: twoColumns ? "1fr 1fr" : "1fr", columnGap: p(16) }}>
        {items.map((item, j) => (
          <li key={j} style={text(SIZE.simple, 1.5, { position: "relative", paddingLeft: p(10) })}>
            <span aria-hidden="true" style={{ position: "absolute", left: p(1), top: `calc(${p(SIZE.simple)} * 0.75 - ${p(1.4)})`, width: p(2.8), height: p(2.8), borderRadius: "9999px", background: accent }} />
            {item}
          </li>
        ))}
      </ul>
    );
  };

  const summary = cv.summary ? (
    <p className="cv-in" style={text(d.layout === "centre" ? 10 : SIZE.summary, 1.45, { marginBottom: p(6), fontStyle: d.layout === "centre" ? "italic" : undefined, textAlign: d.layout === "centre" ? "center" : undefined })}>
      {cv.summary}
      {caret("summary")}
    </p>
  ) : null;

  const sections = cv.sections.map((section, i) =>
    column && isSimpleSection(section) && section.entries.length ? null : (
      <section key={i} className="cv-in">
        {sectionTitle(section, i)}
        {isSimpleSection(section) ? simpleList(section, i) : section.entries.map((e, j) => entry(e, `s${i}e${j}`, j))}
      </section>
    ),
  );

  // ——— Colonne de couleur ———
  const sidebar = column ? (
    <aside style={{ width: u(SIDEBAR.width), flexShrink: 0, background: tint(accent, 0.9), padding: `${u(MARGIN.top)} ${u(SIDEBAR.padX)} ${u(MARGIN.bottom)}` }}>
      <p style={{ ...text(19, 1.15), ...nameStyle, color: name ? accent : "#9ca3af", overflowWrap: "anywhere" }}>{shownName}</p>
      {cv.title ? (
        <p style={text(10.5, 1.3, { marginTop: p(6) })}>
          {cv.title}
          {caret("title")}
        </p>
      ) : null}
      {[
        ...(contacts.length ? [{ title: "Contact", items: contacts.map((c, j) => <span key={j}>{c}</span>), key: "contact" }] : []),
        ...sideSections.map((s) => {
          const i = cv.sections.indexOf(s);
          return {
            title: s.title,
            key: `s${i}`,
            items: s.entries.map((e, j) => (
              <span key={j} className="cv-in">
                {e.head}
                {caret(`s${i}e${j}`)}
              </span>
            )),
          };
        }),
      ].map((group) => (
        <div key={group.key} className="cv-in">
          <p style={text(9, 1.1, { fontFamily: head, fontWeight: 700, color: accent, textTransform: "uppercase", marginTop: p(14), paddingBottom: p(4), borderBottom: `${hairline(0.6)} solid ${tint(accent, 0.6)}`, marginBottom: p(8) })}>
            {group.title}
            {group.key === "contact" ? null : caret(group.key)}
          </p>
          {group.items.map((item, j) => (
            <p key={j} style={text(group.key === "contact" ? 8.8 : 9, 1.42, { overflowWrap: "anywhere", marginBottom: group.key === "contact" ? 0 : p(2) })}>
              {item}
            </p>
          ))}
        </div>
      ))}
    </aside>
  ) : null;

  return (
    <div style={{ containerType: "inline-size" }} className="w-full">
      <div
        ref={page}
        aria-label="Aperçu du CV"
        className="group relative overflow-hidden rounded-sm bg-white shadow-[0_1px_3px_rgba(0,0,0,0.12),0_8px_24px_rgba(0,0,0,0.08)]"
        style={
          {
            "--k": "calc(100cqw / 595.28)",
            minHeight: u(PAGE.height),
            color: INK,
            fontFamily: body,
            display: column ? "flex" : "block",
            padding: column ? 0 : `${d.layout === "bandeau" ? 0 : u(MARGIN.top)} ${u(MARGIN.x)} ${u(MARGIN.bottom)}`,
          } as CSSProperties
        }
      >
        {column ? (
          <>
            {sidebar}
            <div style={{ flex: 1, minWidth: 0, padding: `${u(MARGIN.top)} ${u(MARGIN.x)} ${u(MARGIN.bottom)} ${u(SIDEBAR.gap)}` }}>
              {summary}
              {sections}
            </div>
          </>
        ) : (
          <>
            {header}
            {summary}
            {sections}
          </>
        )}
        {/* Au-delà d'une page même à 80 % : on montre où la feuille se coupe. */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 hidden border-t border-dashed border-neutral-300 group-data-[over=1]:block" style={{ top: u(PAGE.height) }} />
      </div>
    </div>
  );
}
