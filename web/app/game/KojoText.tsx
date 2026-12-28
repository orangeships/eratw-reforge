import type { CSSProperties, ReactNode } from "react";
import type { DialoguePerformance } from "../../../modernization/schemas/dialogue-performance.js";
import { speechScore } from "./speech-score.js";
import type { GameState } from "../../../modernization/runtime/state/index.js";
import type { ObservationEvent } from "../../../modernization/schemas/types.js";
import { isPlainKojoProse } from "../components/TextWindow.js";
import { TypingHead } from "./ascii/AsciiEffects.js";
import { eventMentions, kojoMentions } from "./kojo-mentions.js";
import { cellEmWidth } from "./map-cell-width.js";
import { kojoColor } from "./kojo-colors.js";
import "./kojo-text.css";

type PrintArt = { text: string; width: number; rows: number; speaker: number };
type DialoguePage = ObservationEvent & { artwork?: PrintArt };

function drawingRow(row: ObservationEvent): row is Extract<ObservationEvent, { kind: "DIALOGUE_LINE" }> {
  return row.kind === "DIALOGUE_LINE" && (row.form === "PRINTL" || row.form === "PRINTDL") && row.origin !== "ai" &&
    row.charaNum > 0 && row.text.length >= 12 &&
    // Repeated strokes such as 二二二二二 can be part of the picture.
    !/[\p{Script=Han}\p{Script=Hiragana}a-zA-Z]{4}/u.test(row.text.replace(/(\p{Script=Han})\1{3,}/gu, " ")) &&
    (row.text.match(/[\p{P}\p{S}\s]/gu)?.length ?? 0) >= row.text.length * .6;
}

/** A multi-line drawing is one reader page. Leave ordinary PRINTL prose,
 * short dividers, AI text and the original transcript used for history intact. */
export function dialoguePages(events: readonly ObservationEvent[]): readonly DialoguePage[] {
  if (!events.some(drawingRow)) return events;
  const pages: DialoguePage[] = [];
  for (let i = 0; i < events.length;) {
    const first = events[i]!;
    if (!drawingRow(first)) { pages.push(first); i++; continue; }
    const rows = [first.text];
    let end = i + 1;
    while (end < events.length) {
      const next = events[end]!;
      if (!drawingRow(next) || next.charaNum !== first.charaNum || next.form !== first.form) break;
      rows.push(next.text);
      end++;
    }
    const text = rows.join("\n");
    const symbols = text.match(/[\p{P}\p{S}]/gu) ?? [];
    if (rows.length >= 6 && symbols.length >= 5 * rows.length && new Set(symbols).size >= 5) {
      const width = rows.reduce((max, row) => Math.max(max, cellEmWidth(row)), 1);
      pages.push({ ...first, artwork: { text, width, rows: rows.length, speaker: first.charaNum } });
    } else {
      for (let j = i; j < end; j++) pages.push(events[j]!);
    }
    i = end;
  }
  return pages;
}

export function KojoArt({ art, inScene }: { art: PrintArt; inScene?: boolean }) {
  return <div className="kojo-art" data-scene-dialogue-line={inScene || undefined}
    onClick={event => {
      // Releasing a drag over the drawing must not turn the page or dismiss the scene.
      const selection = event.currentTarget.ownerDocument.getSelection();
      if (selection && !selection.isCollapsed &&
        (event.currentTarget.contains(selection.anchorNode) || event.currentTarget.contains(selection.focusNode))) {
        event.stopPropagation();
      }
    }}
    style={{ "--art-width": art.width, "--art-rows": art.rows, color: kojoColor(art.speaker) } as CSSProperties}>
    <pre aria-label="字符画">{art.text}</pre>
  </div>;
}

export function expressiveSpeaker(event: ObservationEvent | undefined, enabled: boolean) {
  return enabled && event?.kind === "DIALOGUE_LINE" && event.charaNum > 0 && !isPlainKojoProse(event)
    ? event.charaNum : undefined;
}


const graphemes = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;

// Only animate the leading edge. Completed paragraphs return to ordinary
// text nodes so long conversations never accumulate a span per character.
function reveal(part: string, offset: number, end: number): ReactNode {
  if (!part || offset + part.length <= end - 12) return part;
  const letters: ReactNode[] = [];
  let prefix = "";
  for (const item of graphemes?.segment(part) ?? Array.from(part)) {
    const glyph = typeof item === "string" ? item : item.segment;
    if (offset < end - 12) prefix += glyph;
    else letters.push(<span className="kojo-letter" key={offset}>{glyph}</span>);
    offset += glyph.length;
  }
  return [prefix, ...letters];
}

interface Props {
  state: Readonly<GameState>;
  text: string;
  speaker: number;
  shown?: number;
  performance?: DialoguePerformance;
}

export function KojoText({ text, state, speaker, performance, shown = text.length, cursor = false }: Props & { cursor?: boolean }) {
  const score = speechScore(text, performance);
  const typing = shown < text.length;
  const head = cursor && typing && <TypingHead seed={shown} />;
  const runs: ReactNode[] = [];
  let start = 0;
  let inAside = false;
  function append(end: number, effect = "plain") {
    if (start >= shown || end <= start) return;
    const from = start;
    const part = text.slice(from, Math.min(end, shown));
    inAside = effect === "aside";
    const animate = typing && effect !== "lead";
    runs.push(<span key={from} className={"kojo-" + effect}>
      {kojoMentions(part, state, speaker, animate ? (value, at) => reveal(value, from + at, shown) : undefined)}
      {inAside && head}
    </span>);
    start = end;
  }
  for (const phrase of score.phrases) {
    if (phrase.start >= shown) break;
    append(phrase.start);
    append(phrase.end, phrase.effect);
  }
  append(text.length);
  return <span className="kojo-text" aria-hidden={typing || undefined} data-typing={typing || undefined}
    data-mood={score.mood}>
    {runs}{!inAside && head}
  </span>;
}

export function DialogueText({ event, state, text, shown = text.length, enabled }: Omit<Props, "speaker" | "performance"> & {
  event: ObservationEvent; enabled: boolean;
}) {
  const speaker = expressiveSpeaker(event, enabled);
  const typing = shown < text.length;
  return <>
    {speaker !== undefined
      ? <KojoText state={state} speaker={speaker} performance={event.kind === "DIALOGUE_LINE" ? event.performance : undefined} text={text} shown={shown} cursor />
      : <span aria-hidden={typing || undefined}>{eventMentions(text.slice(0, shown), state, event)}{typing && <TypingHead seed={shown} />}</span>}
    {typing && <span className="interaction-box__stream-source">{text}</span>}
  </>;
}
