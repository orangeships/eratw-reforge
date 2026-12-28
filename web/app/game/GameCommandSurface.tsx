import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import type { ObservationEvent } from "../../../modernization/schemas/types.js";
import { AsciiSpinner } from "./ascii/AsciiEffects.js";
import { everydayCommandGroups } from "./command-families.js";
import { commandLabel } from "./command-label.js";
import CommandGrid, { type CommandGridProps } from "./CommandGrid.js";
import type { gameCommandMenu } from "./game-command-menu.js";

interface CommandSurfaceProps extends Pick<CommandGridProps, "onAction" | "onExit" | "onAiChat" | "aiChatEnabled"> {
  state: GameState;
  menu: ReturnType<typeof gameCommandMenu>;
  hasNpc: boolean;
  continuationStatus?: string;
  continuing: boolean;
  /** Reading in the scene keeps actions visible, but blocks dispatch. */
  stageBlocked: boolean;
  sceneDialogueActive?: boolean;
  movementBlocked: boolean;
  travelling: boolean;
  onToggleFilter?: (toggleId: number, target: number) => void;
}

export function GameCommandSurface({
  state, menu, hasNpc, continuationStatus, continuing, stageBlocked, sceneDialogueActive,
  movementBlocked, travelling, onToggleFilter, onAction, ...gridControls
}: CommandSurfaceProps) {
  const { actionTarget, filterTarget, gridActions, filterButtons, hActionGroups, hExitControls } = menu;
  return (
    <fieldset className="game-client__command-surface" disabled={continuing || travelling || (sceneDialogueActive && stageBlocked)} aria-label="行动指令">
      {/* Parity QA P-1 — the Act_COM filter toggle row (`@过滤器表示`).
          Each button subtracts its class from the grid when pressed
          (pressed = filter OFF). Sex filters only appear in うふふ.
          P-10: the row needs a focused target (per-target filter CFLAGs);
          with no NPC there's nothing target-directed to filter, so hide it
          — but the command grid below still shows master-only commands. */}
      <div className="action-heading">
        <h2 className="text-game-panel__heading">行动</h2>
        {actionTarget !== undefined && <span>{state.charas[actionTarget]?.callName}</span>}
        {continuationStatus && <span role="status"><AsciiSpinner label={continuationStatus} /></span>}
        {hasNpc && (!stageBlocked || sceneDialogueActive) && (
          <div className="command-filter-row" data-testid="command-filter-row">
            <span className="command-filter-row__label">过滤</span>
            {filterButtons.map((f) => (
              <button
                key={f.toggleId}
                type="button"
                className={
                  "command-filter-row__btn" +
                  (f.on ? "" : " command-filter-row__btn--off")
                }
                data-testid="filter-toggle"
                data-toggle-id={f.toggleId}
                data-on={f.on}
                aria-pressed={f.on}
                title={f.on ? `显示${f.label}指令；点击隐藏` : `已隐藏${f.label}指令；点击显示`}
                onClick={() => onToggleFilter?.(f.toggleId, filterTarget)}
              >
                [{f.label}]
              </button>
            ))}
          </div>
        )}
      </div>
      {hExitControls.length > 0 && !movementBlocked && (
        <div className="h-exit-controls" data-testid="h-exit-controls" role="group" aria-label="H 会话控制">
          <span className="h-exit-controls__label">H 会话</span>
          {hExitControls.map((control) => (
            <button
              key={control.commandNo}
              type="button"
              className="h-exit-controls__button"
              data-testid={`h-exit-${control.commandNo}`}
              data-command-no={control.commandNo}
              title={control.detail}
              onClick={() => onAction(control.commandNo)}
            >
              [{control.label}]
            </button>
          ))}
        </div>
      )}
      {/* P-10: the grid always renders — master-only commands (休憩/做饭/
          风吕) show even with no NPC present (upstream loop doesn't gate on
          TARGET; each command's @COM_ABLE decides).
          The bottom zone is PURE Act_COM now: 移动/外出 live in the Ex_COM row
          (showExits=false), faithful to the original Act_COM/Ex_COM split. */}
      <CommandGrid
        exits={[]}
        actionGroups={
          stageBlocked && !sceneDialogueActive && !continuing
            ? []
            : hActionGroups ?? everydayCommandGroups(gridActions, hasNpc)
        }
        onAction={onAction}
        {...gridControls}
        showExits={false}
      />
    </fieldset>
  );
}

/** Renders the `<上回指令:LABEL>` footer line from the last issued command. */
export function PrevCommandFooter({
  eventLog,
}: {
  eventLog: ReadonlyArray<ObservationEvent>;
}) {
  // Backward scan for the most recent COMMAND_ISSUED (O(n) but stops early;
  // eventLog is bounded by the UI's slice window in practice).
  let prevNo: number | undefined;
  for (let i = eventLog.length - 1; i >= 0; i--) {
    const e = eventLog[i]!;
    if (e.kind === "COMMAND_ISSUED") {
      prevNo = e.commandNo;
      break;
    }
  }
  if (prevNo === undefined) return null;
  const label = commandLabel(prevNo);
  return (
    <div className="game-client__footer" data-testid="prev-command-footer">
      <span className="game-client__prev">＜上回指令:{label}＞</span>
    </div>
  );
}
