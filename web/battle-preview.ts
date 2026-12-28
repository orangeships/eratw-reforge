/**
 * Dev-only preview for the 斗虫 battle page.
 *
 * Renders the exact text the COMF483 handler emits, through the exact runtime
 * modules (`bug-battle`, `bug-sprite`, `mushi-battle-frame`) and the exact
 * stylesheet (`ascii-ui.css`) the game uses. Nothing here is game logic — it
 * exists so the battle screen can be inspected in a real browser without first
 * catching insects and finding an opponent in a save file.
 *
 * It is intentionally NOT wired into the production build: vite only treats
 * `index.html` as an entry, so this page never ships.
 */

import {
  FRAME_WIDTH,
  battleFrameSequence,
  renderBattleFrame,
} from "../modernization/runtime/state/mushi-battle-frame.js";
import {
  runBugBattle,
  toBattleBug,
  type BattleBattler,
} from "../modernization/runtime/state/bug-battle.js";

const stage = document.getElementById("stage") as HTMLDivElement;
const stats = document.getElementById("stats") as HTMLSpanElement;

/** Deterministic RNG so the preview always shows the same fight. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

const caught = (bugNum: number, rank: number, g = false, x = false) => ({
  id: `p${bugNum}`, bugNum, rank, gType: g, xType: x, caughtDay: 1, location: "博丽神社:境内",
});

function battler(player: number, name: string, plan: readonly (readonly [number, number, boolean, boolean])[]): BattleBattler {
  const bugs = [0, 1, 2].map((i) => {
    const spec = plan[i];
    if (!spec) return undefined as never;
    const [num, rank, g, x] = spec;
    return toBattleBug(caught(num, rank, g, x), 0, i + 1) as never;
  });
  return {
    player,
    charaNum: player === 1 ? 0 : player,
    name,
    team: player % 2,
    mental: 900,
    bugs,
    standIndex: 0,
    forfeited: false,
    placement: 0,
    status: [],
  };
}

// 你方：独角仙（兜虫）/ 黄金鬼锹形虫（锹形虫）/ 菜粉蝶（蝶）
// 对方：赫拉克勒斯大兜虫（兜虫）/ 剑角蝗（蝗虫）/ 熊蜂（蜂）
const battlers = [
  battler(1, "你", [[88, 46, true, false], [87, 40, false, false], [1, 24, false, false]]),
  battler(2, "八云紫", [[93, 52, false, true], [19, 30, false, false], [36, 44, false, false]]),
];

const FIELD = 1 | 2 | 4; // 草原 + 花畑 + 森林
const result = runBugBattle(
  { battlers, field: FIELD, team: false, maxRounds: 30 },
  seeded(11),
);

const frames = battleFrameSequence({
  battlers,
  snapshots: result.snapshots,
  field: FIELD,
  rounds: result.rounds,
  finish: result.finish,
  winner: result.winner,
});

function measure(): void {
  const probe = stage.querySelector<HTMLElement>(".preview__frame");
  if (!probe) return;
  const one = document.createElement("span");
  one.style.cssText = "position:absolute;visibility:hidden;white-space:pre;left:-9999px";
  one.style.font = getComputedStyle(probe).font;
  document.body.appendChild(one);
  const widthOf = (ch: string): number => {
    one.textContent = ch.repeat(40);
    return +(one.getBoundingClientRect().width / 40).toFixed(2);
  };
  const table: ReadonlyArray<readonly [string, string]> = [
    ["A", "A"], ["─", "─"], ["│", "│"], ["█", "█"], ["░", "░"],
    ["★", "★"], ["●", "●"], ["○", "○"], ["◆", "◆"], ["虫", "虫"], ["　", "　"],
  ];
  const widths = table.map(([label, ch]) => `${label}=${widthOf(ch)}px`).join("  ");
  one.remove();
  stats.textContent =
    `　帧数 ${frames.length}　胜者 ${result.winner === 1 ? "你" : "八云紫"}` +
    `　模型 ${FRAME_WIDTH} 格　实际 ${probe.getBoundingClientRect().width.toFixed(0)}px` +
    `　容器 ${stage.clientWidth}px　│ ${widths}`;
}

stats.textContent =
  `　帧数 ${frames.length}　胜者 ${result.winner === 1 ? "你" : "八云紫"}　宽度 74 格`;

let currentIndex = 0;
let autoTimer: number | undefined;

function draw(index: number): void {
  const frame = frames[index];
  if (!frame) return;
  currentIndex = index;
  stage.replaceChildren();
  const block = document.createElement("pre");
  block.className = "preview__frame";
  block.dataset.kind = index === 0 ? "banner" : index === frames.length - 1 ? "result" : "round";
  block.textContent = renderBattleFrame(frame).join("\n");
  stage.appendChild(block);
}

function toggleAuto(): void {
  if (autoTimer !== undefined) {
    window.clearInterval(autoTimer);
    autoTimer = undefined;
    return;
  }
  autoTimer = window.setInterval(() => {
    if (currentIndex >= frames.length - 1) {
      window.clearInterval(autoTimer);
      autoTimer = undefined;
      return;
    }
    draw(currentIndex + 1);
  }, 1100);
}

draw(Math.min(frames.length - 1, 1));
measure();

document.addEventListener("keydown", (event) => {
  switch (event.key) {
    case " ":
    case "ArrowDown":
    case "PageDown":
      event.preventDefault();
      draw(Math.min(frames.length - 1, currentIndex + 1));
      break;
    case "ArrowUp":
    case "PageUp":
      event.preventDefault();
      draw(Math.max(0, currentIndex - 1));
      break;
    case "Home":
      event.preventDefault();
      draw(0);
      break;
    case "End":
      event.preventDefault();
      draw(frames.length - 1);
      break;
    case "a":
    case "A":
      event.preventDefault();
      toggleAuto();
      break;
  }
});
