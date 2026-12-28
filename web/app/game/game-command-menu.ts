import {
  liveAvailableCommands,
  COM_FILTERS,
  filterOn,
  quickFilterHidden,
  type CommandAvailabilityMode,
} from "../../../modernization/runtime/index.js";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import { CFLAG_ID, getCharaCflag } from "../../../modernization/runtime/state/settlement.js";
import { mushitoriSpot } from "../../../modernization/runtime/state/bug-catching.js";
import { huntingSpot } from "../../../modernization/runtime/state/hunting.js";
import { COMMAND_FAMILIES, familyOf, visibleOnCommandGrid } from "./command-families.js";
import type { CommandGridAction } from "./CommandGrid.js";
import { commandLabel } from "./command-label.js";
import { comFilterClassOf } from "./com-filter-class.js";

/** Ex_COM travel and map controls, time-stop, and unsupported entries stay
 * outside the Act_COM grid (QOL_USERCOM.ERB / USERCOM_コマンド表示処理.ERB). */
const MENU_EXCLUDED_COMMANDS: ReadonlySet<number> = new Set([
  400, 405, 604, 650, 201, 697, 698, 699, 270, 355,
  // Keep registered H commands out while their menu gates or action routes
  // are still unsupported. 187 has an explicit gate and bounded toggle route.
  122, 141, 142, 143, 148, 190, 511,
]);
export const L3_NARRATIVE_OPENING_COMMAND_NO = -30_003;

/** Project the same runtime availability into the normal grid and the H session.
 * This is display-only. A click still has to pass the resolver's live checks. */
export function gameCommandMenu(
  state: GameState,
  actionTarget: number | undefined,
  hMode: boolean,
  commandAvailabilityMode: CommandAvailabilityMode,
) {
  // Parity QA P-10 — query with target 0 when no NPC is focused (not skip),
  // so master-only commands (休憩/做饭/风吕, requiresTarget:false) still show.
  // The upstream loop (QOL_USERCOM.ERB:13-50) runs regardless of TARGET; only
  // the per-command @COM_ABLE decides. target-directed commands block on
  // target<=0 via their own execCheck.
  const filterTarget = actionTarget ?? 0;
  const availability = liveAvailableCommands(
    state,
    filterTarget,
    commandAvailabilityMode,
  );
  const readyNarrativeEvent = (state.narrativeEvents ?? [])
    .filter((event) => event.status === "ready")
    .sort((left, right) => left.windowStartTick - right.windowStartTick || left.id.localeCompare(right.id))
    .find((event) => event.locationIds.includes(state.master.location)
      || (actionTarget !== undefined && event.participantIds.includes(actionTarget)));
  const gridActions: CommandGridAction[] = availability
    .filter((a) => a.usable)
    .filter((a) => !MENU_EXCLUDED_COMMANDS.has(a.commandNo))
    .filter((a) => a.commandNo !== 448 || huntingSpot(state.master.location) !== 0)
    // H exits are pinned in a fixed control strip below; keeping them out of
    // the scrollable Act_COM groups prevents an exit from disappearing below
    // a long H command list or being rendered twice.
    .filter((a) => !(hMode && (a.commandNo === 850 || a.commandNo === 999)))
    // Upstream shows ONE grid: `@QOL_SHOW_USERCOM` walks every command and
    // keeps whatever passes `@COM_ABLE` + `@QUICKFILTER`. Only the everyday
    // page hides the うふふ-only acts (they need a partner in H state).
    .filter((a) => visibleOnCommandGrid(a.commandNo, hMode))
    .filter((a) => !quickFilterHidden(comFilterClassOf(a.commandNo), filterTarget, state))
    .map((a) => {
      return {
        commandNo: a.commandNo,
        label: a.labelOverride ?? commandLabel(a.commandNo, state, filterTarget),
        usable: true as const,
        highlighted: a.commandNo === 351 && filterTarget > 0 &&
          getCharaCflag(state, filterTarget, CFLAG_ID.同行) === 0,
        ...(a.deferred ? { deferred: true as const } : {}),
      };
    })
    .sort((x, y) => x.commandNo - y.commandNo);
  if (readyNarrativeEvent && !hMode) {
    gridActions.push({
      commandNo: L3_NARRATIVE_OPENING_COMMAND_NO,
      label: readyNarrativeEvent.startCommandLabel ?? readyNarrativeEvent.title,
      usable: true,
      narrativeOpening: true,
    });
  }
  const hActionGroups = hMode
    ? COMMAND_FAMILIES.map((family) => ({
        id: family.id,
        label: family.id === "hmode" ? "H 控制" : family.label,
        items: gridActions.filter((action) => familyOf(action.commandNo).id === family.id),
      })).filter((group) => group.items.length > 0)
    : undefined;
  // The exit strip reads its labels from the same runtime authority as every
  // other button. 999's label is state-dependent (结束幽会 / 解除时间停止), so a
  // hard-coded string here would disagree with the command grid. The fallbacks
  // only apply when the command's own gate hides it.
  const exitLabel = (commandNo: number, fallback: string) =>
    availability.find((a) => a.commandNo === commandNo)?.labelOverride ?? fallback;
  const hExitControls = hMode && filterTarget > 0
    ? [
        { commandNo: 999, label: exitLabel(999, "结束幽会"), detail: "结束当前 H 会话并清理插入状态" },
        ...(getCharaCflag(state, filterTarget, CFLAG_ID.诶嘿嘿) === 2
          ? [{ commandNo: 850, label: exitLabel(850, "退出逆推"), detail: "结束对方主导的逆推会话" }]
          : []),
      ]
    : [];

  const bugTrapAvailable = availability.some((action) => action.commandNo === 448 && action.usable) &&
    Boolean(mushitoriSpot(state.master.location)) && (!state.bugTrap || state.bugTrap.location === state.master.location);

  // The filter toggle row (`@过滤器表示`): sex filters (Ｖ/Ａ/ＳＭ/侍奉) only
  // appear during うふふ; the rest always show. Each button's "pressed" state
  // mirrors upstream `!過濾器flag` (pressed = filter OFF = class hidden).
  const filterButtons = COM_FILTERS
    .filter((f) => !f.sexOnly || hMode)
    .map((f) => ({
      toggleId: f.toggleId,
      label: f.label,
      on: filterOn(f, filterTarget, state),
    }));
  return {
    actionTarget, filterTarget, readyNarrativeEvent, gridActions, hActionGroups,
    hExitControls, bugTrapAvailable, filterButtons,
  };
}
