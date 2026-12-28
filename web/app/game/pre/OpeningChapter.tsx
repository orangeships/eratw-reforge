import { useLayoutEffect, useRef } from "react";
import { usePreGameStore } from "../../state/pre-game-store.js";
import { RESIDENCE_OPTIONS } from "./newgame-draft.js";

const chapters = ["称呼", "能力", "素质", "口上", "居所", "核对", "启程"] as const;

/** Read-only chapter marks. Navigation belongs to the existing wizard. */
export default function OpeningChapter({ step }: { step: typeof chapters[number] }) {
  const name = usePreGameStore(s => s.draft.callName);
  const home = usePreGameStore(s => s.draft.homeLocation);
  const heading = useRef<HTMLElement>(null);
  const current = chapters.indexOf(step);
  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true });
    if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
  }, [step]);
  return (
    <header className="opening-chapter" ref={heading} tabIndex={-1} aria-label={`新游戏 · ${step}`}>
      <div className="opening-chapter__name">
        <strong>幻想乡 <span>／</span> 新游戏</strong>
        {current > 0 && <span>{name.trim() || "主人公"}
          {current >= 4 && `　·　${RESIDENCE_OPTIONS.find(o => o.value === home)?.label ?? home}`}
        </span>}
      </div>
      <ol aria-label="开场进度">
        {chapters.map((label, index) => (
          <li key={label} aria-current={step === label ? "step" : undefined}
            className={index < current ? "done" : undefined}>{label}</li>
        ))}
      </ol>
    </header>
  );
}
