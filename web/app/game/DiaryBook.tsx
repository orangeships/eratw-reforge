import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { ObservationEvent } from "../../../modernization/schemas/types.js";

type DiaryNarration = Extract<ObservationEvent, { kind: "NARRATION" }> & {
  diary: NonNullable<Extract<ObservationEvent, { kind: "NARRATION" }>["diary"]>;
};

export interface DiaryBookProps {
  events: ReadonlyArray<ObservationEvent>;
  onClose: () => void;
  onTurnPage?: (slot: number) => void;
}

const SEASON_NAMES = ["春之月", "夏之月", "秋之月", "冬之月"] as const;
const DAYS_PER_SEASON = 31;
const DAYS_PER_YEAR = DAYS_PER_SEASON * SEASON_NAMES.length;

function chineseNumber(value: number): string {
  if (value <= 0 || value > 99) return String(value);
  const digits = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
  if (value < 10) return digits[value]!;
  const tens = Math.floor(value / 10);
  const ones = value % 10;
  return `${tens === 1 ? "" : digits[tens]}十${ones === 0 ? "" : digits[ones]}`;
}

/** New games begin on first-year spring day one; Agent diaries retain this
 * monotonic day index even though the live clock also keeps season/date. */
export function formatDiaryCalendarDate(dayIndex: number): {
  era: string;
  day: string;
  full: string;
} {
  const safeDay = Math.max(0, Math.trunc(dayIndex));
  const year = Math.floor(safeDay / DAYS_PER_YEAR) + 1;
  const dayWithinYear = safeDay % DAYS_PER_YEAR;
  const season = Math.floor(dayWithinYear / DAYS_PER_SEASON);
  const date = dayWithinYear % DAYS_PER_SEASON + 1;
  const era = `第${chineseNumber(year)}年 · ${SEASON_NAMES[season]}`;
  const day = `${chineseNumber(date)}日`;
  return { era, day, full: `${era} · ${day}` };
}

function pageLabels(page: Pick<DiaryNarration["diary"], "dayIndex" | "kind" | "authoredSlot" | "sequence">): { primary: string; secondary: string } {
  if (page.dayIndex !== undefined) {
    const date = formatDiaryCalendarDate(page.dayIndex);
    return { primary: date.era, secondary: date.day };
  }
  if (page.kind === "authored") {
    return { primary: "特别篇", secondary: `第${chineseNumber(page.authoredSlot ?? page.sequence ?? 1)}页` };
  }
  return { primary: "无日期记录", secondary: `第${chineseNumber(page.sequence ?? 1)}篇` };
}

export function diaryPages(events: ReadonlyArray<ObservationEvent>): DiaryNarration[] {
  return events.filter((event): event is DiaryNarration =>
    event.kind === "NARRATION" && event.surface === "diary" && event.diary !== undefined,
  );
}

export default function DiaryBook({ events, onClose, onTurnPage }: DiaryBookProps) {
  const opened = useMemo(() => diaryPages(events), [events]);
  const latest = opened.at(-1);
  const contents = onTurnPage && latest?.diary.kind === "authored" ? latest.diary.contents : undefined;
  const pages = contents?.length
    ? contents.map(entry => ({ diary: {
        kind: "authored" as const, pageId: `authored:${entry.slot}`, authoredSlot: entry.slot, unread: entry.unread,
      } }))
    : opened;
  const [localIndex, setSelected] = useState(0);
  const pageRef = useRef<HTMLElement>(null);
  const activeEntry = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const shutButton = useRef<HTMLButtonElement>(null);
  const selected = contents?.length
    ? Math.max(0, contents.findIndex(ref => ref.slot === latest?.diary.authoredSlot))
    : Math.min(localIndex, Math.max(0, pages.length - 1));
  const current = contents?.length ? latest : opened[selected];
  function turn(index: number) {
    if (index === selected || index < 0 || index >= pages.length) return;
    const chapter = contents?.[index];
    if (chapter) onTurnPage?.(chapter.slot);
    else setSelected(index);
  }

  function handleKey(event: KeyboardEvent<HTMLElement>) {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "Tab") {
      const boundary = event.shiftKey ? closeButton.current : shutButton.current;
      if (event.target === boundary) {
        event.preventDefault();
        (event.shiftKey ? shutButton.current : closeButton.current)?.focus();
      }
      return;
    }
    if (event.shiftKey || !["Escape", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    if (event.key === "Escape") onClose();
    else turn(selected + (event.key === "ArrowLeft" ? -1 : 1));
  }

  useEffect(() => {
    setSelected((index) => Math.min(index, Math.max(0, pages.length - 1)));
  }, [pages.length]);

  const hasPage = !!current;
  useLayoutEffect(() => {
    if (!hasPage) return;
    const previous = document.activeElement;
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [hasPage]);

  useLayoutEffect(() => {
    // Only a received page moves the reader. An author choice can suspend the book.
    pageRef.current?.focus({ preventScroll: true });
    activeEntry.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [current?.diary.pageId, selected]);

  if (!current) return null;
  const labels = pageLabels(current.diary);
  const extras = events.filter((event) =>
    event.kind === "NARRATION" && !(event.surface === "diary" && event.diary),
  );

  return (
    <div className="diary-book__scrim" data-testid="diary-book" onClick={onClose}>
      <section
        className="diary-book"
        role="dialog"
        aria-modal="true"
        aria-label={current.diary.bookTitle}
        onKeyDown={handleKey}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="diary-book__header">
          <div>
            <span className="diary-book__eyebrow">日记记录</span>
            <h2>{current.diary.bookTitle}</h2>
          </div>
          <span className="diary-book__counter" aria-live="polite" aria-atomic="true">{selected + 1} / {pages.length}</span>
          <button ref={closeButton} type="button" className="diary-book__close" aria-label="关闭日记本" aria-keyshortcuts="Escape" title="关闭日记本 (Esc)" onClick={onClose}>[关闭]</button>
        </header>

        <div className="diary-book__spread">
          <nav className="diary-book__index" aria-label="日记目录">
            <div className="diary-book__index-title">目录</div>
            <div className="diary-book__index-list">
              {pages.map((page, index) => {
                const item = pageLabels(page.diary);
                return (
                  <button
                    type="button"
                    key={page.diary.pageId}
                    ref={selected === index ? activeEntry : undefined}
                    className={`diary-book__index-entry${selected === index ? " is-active" : ""}`}
                    aria-current={selected === index ? "page" : undefined}
                    data-testid={`diary-book-index-${index}`}
                    onClick={() => turn(index)}
                  >
                    <span>{item.primary}</span>
                    <small>{item.secondary}</small>
                    {page.diary.unread && <i aria-label="新解锁">新</i>}
                  </button>
                );
              })}
            </div>
          </nav>

          <article key={current.diary.pageId} ref={pageRef} tabIndex={0}
            aria-label={`${labels.primary} · ${labels.secondary}`} className="diary-book__page" data-testid="diary-book-page">
            <div className="diary-book__date">
              <span>{labels.primary}</span>
              <strong>{labels.secondary}</strong>
              {current.diary.unread && <span className="diary-book__stamp">未读</span>}
            </div>
            <div className="diary-book__rule" />
            <div className="diary-book__prose">
              {current.diary.body.split("\n").map((line, index) => <p key={index}>{line || "\u00a0"}</p>)}
            </div>
            <footer className="diary-book__page-footer">
              <span>{selected + 1}</span>
            </footer>
          </article>
        </div>

        <footer className="diary-book__controls">
          <div className="diary-book__aside-note">
            {extras.map((event, index) => <span key={index}>{event.kind === "NARRATION" ? event.text : ""}</span>)}
          </div>
          <button type="button" aria-keyshortcuts="ArrowLeft" disabled={selected === 0} onClick={() => turn(selected - 1)}>← 上一篇</button>
          <button type="button" aria-keyshortcuts="ArrowRight" disabled={selected === pages.length - 1} onClick={() => turn(selected + 1)}>下一篇 →</button>
          <button ref={shutButton} type="button" className="diary-book__shut" onClick={onClose}>合上日记</button>
        </footer>
      </section>
    </div>
  );
}
