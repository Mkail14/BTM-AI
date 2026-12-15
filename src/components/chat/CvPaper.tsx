"use client";

import {
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { SIDE_LAYOUTS, tint } from "@/lib/cv/designs";
import {
  applyEdits,
  contactsOf,
  NO_EDITS,
  type CvEdits,
  type CvStyle,
  type TextFont,
} from "@/lib/cv/edits";
import {
  fullName,
  isSimpleSection,
  type CvContact,
  type CvData,
  type CvEntry,
  type CvSection,
} from "@/lib/cv/model";
import {
  BAND,
  DATE_COLUMN,
  INK,
  MARGIN,
  MAX_SCALE,
  MIN_SCALE,
  PAGE,
  RULE,
  SCALE_STEP,
  SIDEBAR,
  SIZE,
  SOFT,
} from "@/lib/cv/theme";
import { CvCursors } from "./CvCursors";

/**
 * La feuille du CV dans la conversation, dans son design, aux proportions exactes d'une page A4
 * (mêmes mesures que le PDF, theme.ts). Pendant que Tamilya écrit, le texte apparaît sur la page
 * au fil de l'écriture, avec un curseur au bout ; la page ajuste la taille du texte comme le PDF
 * pour remplir une feuille sans déborder.
 *
 * Une fois écrit, chaque morceau de texte se modifie au double-clic (editor) ; les retouches de style
 * (edits.ts) sont les mêmes que celles du PDF.
 *
 * Unités : --k = un point PDF à la largeur de l'écran ; --s = échelle pour tenir sur une page.
 */

const SANS = "Helvetica, Arial, 'Liberation Sans', sans-serif";
const SERIF = "'Times New Roman', Times, 'Liberation Serif', serif";
const MONO = "'Courier New', Courier, 'Liberation Mono', monospace";
export const FAMILY: Record<TextFont, string> = {
  sans: SANS,
  serif: SERIF,
  mono: MONO,
};

/** Mesure fixe (marges, colonne) et mesure qui suit l'échelle du texte. */
const u = (n: number) => `calc(var(--k) * ${n})`;
const p = (n: number) => `calc(var(--k) * var(--s, 1) * ${n})`;
const hairline = (n: number) => `max(1px, ${u(n)})`;

const text = (
  size: number,
  lead: number,
  more: CSSProperties = {},
): CSSProperties => ({ fontSize: p(size), lineHeight: lead, ...more });

/** Ce qu'il faut à la feuille pour se modifier au clic (CvCard). */
export type CvEditor = {
  selected: string | null;
  /** Le morceau ouvert au double-clic (sa clé à lui : une ligne des coordonnées de la colonne). */
  active: string | null;
  /** Augmente à chaque texte validé : le morceau est redessiné à neuf (le navigateur l'a changé). */
  revisions: Record<string, number>;
  select: (styleKey: string, key: string) => void;
  close: () => void;
  commit: (key: string, value: string) => void;
  shortcut: (key: string, what: "bold" | "italic" | "underline") => void;
};

/** Les retouches d'un morceau, en CSS. */
function styleOf(st: CvStyle | undefined): CSSProperties {
  if (!st) return {};
  return {
    ...(st.font ? { fontFamily: FAMILY[st.font] } : {}),
    ...(st.bold !== undefined ? { fontWeight: st.bold ? 700 : 400 } : {}),
    ...(st.italic !== undefined
      ? { fontStyle: st.italic ? "italic" : "normal" }
      : {}),
    ...(st.underline ? { textDecoration: "underline" } : {}),
    ...(st.color ? { color: st.color } : {}),
    ...(st.align ? { textAlign: st.align } : {}),
  };
}

export function CvPaper({
  cv: written,
  contact,
  writing,
  edits = NO_EDITS,
  editor,
}: {
  cv: CvData;
  contact: CvContact;
  writing: boolean;
  edits?: CvEdits;
  editor?: CvEditor;
}) {
  const page = useRef<HTMLDivElement>(null);
  const cv = applyEdits(written, edits);
  const editing = Boolean(editor) && !writing;
  const d = cv.design;
  const accent = d.color;
  const body = d.font === "serif" ? SERIF : SANS;
  const head = d.font === "sans" ? SANS : SERIF;
  const name = fullName(contact);
  const contacts = contactsOf(contact, cv, edits);
  // Colonne de côté : à gauche ou à droite, claire ou foncée (texte blanc).
  const aside = SIDE_LAYOUTS[d.layout];
  const column = Boolean(aside);
  const sideInk = aside?.dark ? "#fff" : INK;
  const sideAccent = aside?.dark ? "#fff" : accent;
  const filled = (s: CvSection) =>
    s.entries.some(
      (e) => e.head || e.place || e.dates || e.details.some(Boolean),
    );
  const sideSections = column
    ? cv.sections.filter(
        (s) => isSimpleSection(s) && s.entries.some((e) => e.head),
      )
    : [];

  // Comme le PDF : la plus grande échelle qui tient sur une page, de 112 % à 80 %.
  // Mesuré avant l'affichage : aucun saut visible.
  useLayoutEffect(() => {
    const el = page.current;
    if (!el) return;
    const height = (el.clientWidth / PAGE.width) * PAGE.height;
    let scale = MAX_SCALE;
    el.style.setProperty("--s", String(scale));
    while (el.scrollHeight > height + 1 && scale > MIN_SCALE) {
      scale = Math.max(MIN_SCALE, Math.round((scale - SCALE_STEP) * 100) / 100);
      el.style.setProperty("--s", String(scale));
    }
    el.dataset.over = el.scrollHeight > height + 1 ? "1" : "0";
  });

  // Double-clic : le morceau devient modifiable et prend la main, en gardant le mot sélectionné.
  const activeKey = editing ? (editor?.active ?? null) : null;
  useLayoutEffect(() => {
    if (!activeKey) return;
    const el = page.current?.querySelector<HTMLElement>(
      `[data-cv-key="${CSS.escape(activeKey)}"]`,
    );
    if (!el || el === document.activeElement) return;
    const selection = window.getSelection();
    const range =
      selection?.rangeCount &&
      el.contains(selection.getRangeAt(0).startContainer)
        ? selection.getRangeAt(0).cloneRange()
        : null;
    el.focus();
    if (selection && range) {
      selection.removeAllRanges();
      selection.addRange(range);
    }
  }, [activeKey]);

  const caret = (key: string): ReactNode =>
    writing && cv.tail === key ? (
      <span className="cv-caret" aria-hidden="true" />
    ) : null;

  /** Style d'un morceau : celui du design, puis ses retouches (taille comprise). */
  const tune = (
    key: string,
    size: number,
    lead: number,
    more: CSSProperties = {},
  ): CSSProperties => {
    const st = edits.style[key];
    return text(size * (st?.size ?? 1), lead, { ...more, ...styleOf(st) });
  };

  /**
   * Un morceau de texte : modifiable au clic une fois le CV écrit. styleKey : la clé dont il
   * prend le style (les coordonnées de la colonne, une par ligne, partagent celui de « contact »).
   */
  const piece = (
    key: string,
    value: string,
    o: {
      placeholder?: string;
      styleKey?: string;
      onText?: (v: string) => string;
    } = {},
  ): ReactNode => {
    if (!editing || !editor) return value;
    const styleKey = o.styleKey ?? key;
    const open = editor.active === key;
    const keyDown = (e: KeyboardEvent<HTMLSpanElement>) => {
      if (!open) {
        // Au clavier : Entrée ouvre le morceau, comme un double-clic.
        if (e.key === "Enter") {
          e.preventDefault();
          editor.select(styleKey, key);
        }
        return;
      }
      if (e.key === "Enter" || e.key === "Escape") {
        e.preventDefault();
        e.currentTarget.blur();
        if (e.key === "Escape") editor.close();
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      const what = mod
        ? ({ b: "bold", i: "italic", u: "underline" } as const)[
            e.key.toLowerCase() as "b" | "i" | "u"
          ]
        : undefined;
      if (what) {
        e.preventDefault();
        editor.shortcut(styleKey, what);
      }
    };
    return (
      <span
        key={`${key}:${editor.revisions[o.onText ? styleKey : key] ?? 0}`}
        className="cv-edit"
        data-on={editor.selected === styleKey ? "" : undefined}
        data-placeholder={o.placeholder}
        role="textbox"
        aria-label={o.placeholder ?? "Texte du CV"}
        data-cv-key={key}
        data-open={open ? "" : undefined}
        title={open ? undefined : "Double-clique pour modifier"}
        tabIndex={0}
        contentEditable={open ? "plaintext-only" : undefined}
        suppressContentEditableWarning
        spellCheck={open}
        onDoubleClick={() => {
          if (!open) editor.select(styleKey, key);
        }}
        onBlur={(e) => {
          if (!open) return;
          const typed = (e.currentTarget.textContent ?? "")
            .replace(/\s+/g, " ")
            .trim();
          if (typed !== value.replace(/\s+/g, " ").trim())
            editor.commit(
              o.onText ? styleKey : key,
              o.onText ? o.onText(typed) : typed,
            );
        }}
        onKeyDown={keyDown}
      >
        {value}
      </span>
    );
  };

  const nameStyle = {
    fontFamily: head,
    fontWeight: 700,
    color: name || editing ? undefined : "#9ca3af",
  };
  const shownName = editing ? name : name || "Prénom NOM";
  const contactText = contacts.join("  ·  ");
  const showContacts = contacts.length > 0 || editing;
  const contactPiece = piece("contact", contactText, {
    placeholder: "Ville · Téléphone · Mail",
  });

  // ——— En-tête ———
  let header: ReactNode = null;
  if (
    d.layout === "classique" ||
    d.layout === "chrono" ||
    d.layout === "centre"
  ) {
    const centre = d.layout === "centre";
    header = (
      <header style={{ textAlign: centre ? "center" : undefined }}>
        <p
          style={tune(
            "name",
            d.layout === "chrono" ? 26 : SIZE.name,
            1.15,
            nameStyle,
          )}
        >
          {piece("name", shownName, { placeholder: "Prénom NOM" })}
        </p>
        {cv.title ? (
          <p
            style={tune(
              "title",
              centre || d.layout === "chrono" ? 12.5 : SIZE.title,
              1.3,
              { color: accent, marginTop: p(6) },
            )}
          >
            {piece("title", cv.title)}
            {caret("title")}
          </p>
        ) : null}
        {showContacts ? (
          <p
            style={tune("contact", centre ? 9.3 : SIZE.contact, 1.38, {
              color: SOFT,
              marginTop: p(3),
            })}
          >
            {contactPiece}
            {caret("extra")}
          </p>
        ) : null}
        <div
          style={
            centre
              ? {
                  width: p(60),
                  height: hairline(1.5),
                  background: accent,
                  margin: `${p(10)} auto ${p(16)}`,
                }
              : {
                  height: hairline(d.layout === "chrono" ? 0.6 : 1.2),
                  background: d.layout === "chrono" ? INK : accent,
                  margin: `${p(8)} 0 ${p(14)}`,
                }
          }
        />
      </header>
    );
  } else if (d.layout === "bandeau") {
    header = (
      <header
        style={{
          background: accent,
          color: "#fff",
          margin: `0 ${u(-MARGIN.x)} ${p(BAND.after)}`,
          padding: `${p(BAND.top)} ${u(MARGIN.x)} ${p(BAND.bottom)}`,
        }}
      >
        <p
          style={tune("name", 26, 1.15, {
            ...nameStyle,
            color: name || editing ? "#fff" : tint(accent, 0.5),
          })}
        >
          {piece("name", shownName, { placeholder: "Prénom NOM" })}
        </p>
        {cv.title ? (
          <p style={tune("title", 12.5, 1.3, { marginTop: p(6) })}>
            {piece("title", cv.title)}
            {caret("title")}
          </p>
        ) : null}
        {showContacts ? (
          <p
            style={tune("contact", SIZE.contact, 1.4, {
              color: tint(accent, 0.72),
              marginTop: p(6),
            })}
          >
            {contactPiece}
            {caret("extra")}
          </p>
        ) : null}
      </header>
    );
  }

  // ——— Rubriques ———
  const sectionTitle = (section: CvSection, i: number) => {
    if (!section.title) return null;
    const key = `s${i}`;
    const label = (
      <>
        {piece(key, section.title)}
        {caret(key)}
      </>
    );
    if (d.layout === "bandeau") {
      return (
        <h4
          style={tune(key, 12, 1.1, {
            fontFamily: head,
            fontWeight: 700,
            color: INK,
            margin: `${p(12)} 0 ${p(8)}`,
            display: "flex",
            alignItems: "center",
            gap: p(7),
          })}
        >
          <span
            aria-hidden="true"
            style={{
              width: p(3.2),
              height: p(12),
              background: accent,
              flexShrink: 0,
            }}
          />
          <span>{label}</span>
        </h4>
      );
    }
    if (d.layout === "centre") {
      return (
        <h4
          style={tune(key, SIZE.section, 1.1, {
            fontFamily: head,
            fontWeight: 700,
            color: accent,
            textTransform: "uppercase",
            margin: `${p(12)} 0 ${p(9)}`,
            display: "flex",
            alignItems: "center",
            gap: p(10),
          })}
        >
          <span
            aria-hidden="true"
            style={{ flex: 1, height: hairline(0.6), background: RULE }}
          />
          <span>{label}</span>
          <span
            aria-hidden="true"
            style={{ flex: 1, height: hairline(0.6), background: RULE }}
          />
        </h4>
      );
    }
    const line = column
      ? { width: p(28), height: hairline(1.5), background: accent }
      : {
          height: hairline(d.layout === "chrono" ? 0.9 : 0.6),
          background: d.layout === "chrono" ? accent : RULE,
        };
    return (
      <div style={{ margin: `${p(10)} 0 ${p(9)}` }}>
        <h4
          style={tune(key, SIZE.section, 1.1, {
            fontFamily: head,
            fontWeight: 700,
            color: d.layout === "chrono" ? INK : accent,
            textTransform: "uppercase",
            marginBottom: p(4),
          })}
        >
          {label}
        </h4>
        <div aria-hidden="true" style={line} />
      </div>
    );
  };

  const bullet = (square: boolean): CSSProperties => ({
    position: "absolute",
    left: p(square ? 2.2 : 2.1),
    top: `calc(${p(SIZE.detail)} * 0.7 - ${p(1.3)})`,
    width: p(2.6),
    height: p(2.6),
    borderRadius: square ? 0 : "9999px",
    background: square ? accent : SOFT,
  });

  const details = (
    entry: CvEntry,
    key: string,
    indent: number,
    square = false,
  ) =>
    entry.details.some(Boolean) ? (
      <ul style={{ marginTop: p(2), paddingLeft: p(indent) }}>
        {entry.details.map((detail, k) =>
          detail ? (
            <li
              key={k}
              className="cv-in"
              style={tune(`${key}d${k}`, SIZE.detail, 1.4, {
                position: "relative",
                paddingLeft: p(11),
              })}
            >
              <span aria-hidden="true" style={bullet(square)} />
              {piece(`${key}d${k}`, detail)}
              {caret(`${key}d${k}`)}
            </li>
          ) : null,
        )}
      </ul>
    ) : null;

  const entry = (item: CvEntry, key: string, index: number) => {
    const spacing = { marginTop: index ? p(7) : 0 };
    const headText = item.head ? (
      <>
        {piece(key, item.head)}
        {caret(key)}
      </>
    ) : null;
    const place = item.place ? (
      <p
        style={tune(`${key}p`, SIZE.place, 1.35, {
          color: SOFT,
          fontStyle: "italic",
        })}
      >
        {piece(`${key}p`, item.place)}
      </p>
    ) : null;
    if (d.layout === "chrono") {
      return (
        <div
          key={key}
          className="cv-in"
          style={{ ...spacing, display: "flex" }}
        >
          <p
            style={tune(`${key}t`, 9.3, 1.35, {
              color: SOFT,
              width: p(DATE_COLUMN),
              flexShrink: 0,
              paddingRight: p(10),
              paddingTop: p(1),
            })}
          >
            {item.dates ? piece(`${key}t`, item.dates) : null}
          </p>
          <div style={{ minWidth: 0, flex: 1 }}>
            {headText ? (
              <p style={tune(key, SIZE.head, 1.3, { fontWeight: 700 })}>
                {headText}
              </p>
            ) : null}
            {place}
            {details(item, key, 0)}
          </div>
        </div>
      );
    }
    if (d.layout === "bandeau") {
      return (
        <div key={key} className="cv-in" style={spacing}>
          {headText ? (
            <p style={tune(key, SIZE.head, 1.3, { fontWeight: 700 })}>
              {headText}
            </p>
          ) : null}
          {item.place || item.dates ? (
            <p style={text(SIZE.dates, 1.4, { color: accent })}>
              {item.place ? (
                <span style={tune(`${key}p`, SIZE.dates, 1.4)}>
                  {piece(`${key}p`, item.place)}
                </span>
              ) : null}
              {item.place && item.dates ? "  ·  " : null}
              {item.dates ? (
                <span style={tune(`${key}t`, SIZE.dates, 1.4)}>
                  {piece(`${key}t`, item.dates)}
                </span>
              ) : null}
            </p>
          ) : null}
          {details(item, key, 0, true)}
        </div>
      );
    }
    return (
      <div key={key} className="cv-in" style={spacing}>
        <div
          style={{
            display: "flex",
            alignItems: "baseline",
            justifyContent: "space-between",
            gap: p(12),
          }}
        >
          <p
            style={tune(key, SIZE.head, 1.3, { fontWeight: 700, minWidth: 0 })}
          >
            {headText}
          </p>
          {item.dates ? (
            <p
              style={tune(`${key}t`, SIZE.dates, 1.3, {
                color: SOFT,
                flexShrink: 0,
                whiteSpace: "nowrap",
              })}
            >
              {piece(`${key}t`, item.dates)}
            </p>
          ) : null}
        </div>
        {place}
        {details(item, key, 0)}
      </div>
    );
  };

  const simpleList = (section: CvSection, i: number) => {
    const shown = section.entries
      .map((e, j) => ({ e, j }))
      .filter(({ e }) => e.head);
    const items = shown.map(({ e, j }) => (
      <span
        key={j}
        className="cv-in"
        style={tune(
          `s${i}e${j}`,
          SIZE.simple,
          d.layout === "bandeau" ? 1 : 1.5,
        )}
      >
        {piece(`s${i}e${j}`, e.head)}
        {caret(`s${i}e${j}`)}
      </span>
    ));
    if (d.layout === "centre" || d.layout === "chrono") {
      return (
        <p
          style={text(SIZE.simple, 1.5, {
            textAlign: d.layout === "centre" ? "center" : undefined,
            paddingLeft: d.layout === "chrono" ? p(DATE_COLUMN) : undefined,
          })}
        >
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
            <span
              key={j}
              style={text(SIZE.simple, 1, {
                background: tint(accent, 0.88),
                padding: `${p(3.5)} ${p(6)}`,
              })}
            >
              {item}
            </span>
          ))}
        </div>
      );
    }
    const twoColumns =
      shown.length >= 3 && shown.every(({ e }) => e.head.length <= 38);
    return (
      // Comme le PDF : la colonne de gauche se remplit d'abord.
      <ul
        style={{
          display: "grid",
          gridTemplateColumns: twoColumns ? "1fr 1fr" : "1fr",
          gridTemplateRows: twoColumns
            ? `repeat(${Math.ceil(items.length / 2)}, auto)`
            : undefined,
          gridAutoFlow: twoColumns ? "column" : undefined,
          columnGap: p(16),
        }}
      >
        {items.map((item, j) => (
          <li
            key={j}
            style={text(SIZE.simple, 1.5, {
              position: "relative",
              paddingLeft: p(10),
            })}
          >
            <span
              aria-hidden="true"
              style={{
                position: "absolute",
                left: p(1),
                top: `calc(${p(SIZE.simple)} * 0.75 - ${p(1.4)})`,
                width: p(2.8),
                height: p(2.8),
                borderRadius: "9999px",
                background: accent,
              }}
            />
            {item}
          </li>
        ))}
      </ul>
    );
  };

  const summary = cv.summary ? (
    <p
      className="cv-in"
      style={tune("summary", d.layout === "centre" ? 10 : SIZE.summary, 1.45, {
        marginBottom: p(6),
        fontStyle: d.layout === "centre" ? "italic" : undefined,
        textAlign: d.layout === "centre" ? "center" : undefined,
      })}
    >
      {piece("summary", cv.summary)}
      {caret("summary")}
    </p>
  ) : null;

  const sections = cv.sections.map((section, i) =>
    (column && isSimpleSection(section)) ||
    !(filled(section) || (writing && !section.entries.length)) ? null : (
      <section key={i} className="cv-in">
        {sectionTitle(section, i)}
        {isSimpleSection(section)
          ? simpleList(section, i)
          : section.entries.map((e, j) =>
              e.head || e.place || e.dates || e.details.some(Boolean)
                ? entry(e, `s${i}e${j}`, j)
                : null,
            )}
      </section>
    ),
  );

  // ——— Colonne de couleur ———
  // Les coordonnées y sont une par ligne : chacune se modifie, la ligne entière est retenue.
  const contactItems = editing && !contacts.length ? [""] : contacts;
  const sidebar = column ? (
    <aside
      style={{
        width: u(SIDEBAR.width),
        flexShrink: 0,
        background: aside?.dark ? accent : tint(accent, 0.9),
        color: sideInk,
        padding: `${u(MARGIN.top)} ${u(SIDEBAR.padX)} ${u(MARGIN.bottom)}`,
      }}
    >
      <p
        style={tune("name", 19, 1.15, {
          ...nameStyle,
          color: name || editing ? sideAccent : "#9ca3af",
          overflowWrap: "anywhere",
        })}
      >
        {piece("name", shownName, { placeholder: "Prénom NOM" })}
      </p>
      {cv.title ? (
        <p
          style={tune("title", 10.5, 1.3, {
            marginTop: p(6),
            color: aside?.dark ? tint(accent, 0.75) : undefined,
          })}
        >
          {piece("title", cv.title)}
          {caret("title")}
        </p>
      ) : null}
      {[
        ...(contactItems.length
          ? [
              {
                title: "Contact",
                key: "contact",
                items: contactItems.map((c, j) => ({
                  key: `contact#${j}`,
                  node: piece(`contact#${j}`, c, {
                    styleKey: "contact",
                    placeholder: "Ville · Téléphone · Mail",
                    onText: (typed) =>
                      contactItems
                        .map((v, k) => (k === j ? typed : v))
                        .filter(Boolean)
                        .join(" · "),
                  }),
                })),
              },
            ]
          : []),
        ...sideSections.map((s) => {
          const i = cv.sections.indexOf(s);
          return {
            title: s.title,
            key: `s${i}`,
            items: s.entries
              .map((e, j) => ({ e, j }))
              .filter(({ e }) => e.head)
              .map(({ e, j }) => ({
                key: `s${i}e${j}`,
                node: (
                  <span className="cv-in">
                    {piece(`s${i}e${j}`, e.head)}
                    {caret(`s${i}e${j}`)}
                  </span>
                ),
              })),
          };
        }),
      ].map((group) => (
        <div key={group.key} className="cv-in">
          {group.title ? (
            <p
              style={tune(
                group.key === "contact" ? "contact-title" : group.key,
                9,
                1.1,
                {
                  fontFamily: head,
                  fontWeight: 700,
                  color: sideAccent,
                  textTransform: "uppercase",
                  marginTop: p(14),
                  paddingBottom: p(4),
                  borderBottom: `${hairline(0.6)} solid ${tint(accent, aside?.dark ? 0.4 : 0.6)}`,
                  marginBottom: p(8),
                },
              )}
            >
              {group.key === "contact"
                ? group.title
                : piece(group.key, group.title)}
              {group.key === "contact" ? null : caret(group.key)}
            </p>
          ) : null}
          {group.items.map((item) => (
            <p
              key={item.key}
              style={tune(
                group.key === "contact" ? "contact" : item.key,
                group.key === "contact" ? 8.8 : 9,
                1.42,
                {
                  overflowWrap: "anywhere",
                  marginBottom: group.key === "contact" ? 0 : p(2),
                },
              )}
            >
              {item.node}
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
        className="cv-paper group relative overflow-hidden rounded-sm bg-white shadow-[0_1px_3px_rgba(0,0,0,0.12),0_8px_24px_rgba(0,0,0,0.08)]"
        style={
          {
            "--k": "calc(100cqw / 595.28)",
            // Surlignage de la ligne en cours d'écriture (globals.css, .cv-paper) : la couleur du CV, très claire.
            "--cv-ink": tint(accent, 0.82),
            "--cv-accent": accent,
            minHeight: u(PAGE.height),
            color: INK,
            fontFamily: body,
            display: column ? "flex" : "block",
            flexDirection: aside?.side === "right" ? "row-reverse" : undefined,
            padding: column
              ? 0
              : `${d.layout === "bandeau" ? 0 : u(MARGIN.top)} ${u(MARGIN.x)} ${u(MARGIN.bottom)}`,
          } as CSSProperties
        }
      >
        {column ? (
          <>
            {sidebar}
            <div
              style={{
                flex: 1,
                minWidth: 0,
                padding:
                  aside?.side === "right"
                    ? `${u(MARGIN.top)} ${u(SIDEBAR.gap)} ${u(MARGIN.bottom)} ${u(MARGIN.x)}`
                    : `${u(MARGIN.top)} ${u(MARGIN.x)} ${u(MARGIN.bottom)} ${u(SIDEBAR.gap)}`,
              }}
            >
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
        {writing ? <CvCursors page={page} accent={accent} /> : null}
        {/* Au-delà d'une page même à 80 % : on montre où la feuille se coupe. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 hidden border-t border-dashed border-neutral-300 group-data-[over=1]:block"
          style={{ top: u(PAGE.height) }}
        />
      </div>
    </div>
  );
}
