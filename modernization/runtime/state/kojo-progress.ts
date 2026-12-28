import type { GameState } from "./game-state.js";

/** Named registers with a verified cross-call *dialogue* use. This list
 * excludes scratch variables, gameplay state and arbitrary script keys.
 * The owner/variant index prevents a route change from inheriting a cue. */
const FIELDS: Readonly<Record<number, readonly string[]>> = {
  14: ["INTRO"],
  30: ["ONEDARI", "連打防止", "K30_没收日", "K30_说教日", "K30_再说教日"],
  36: ["给阿燐初次泡茶", "给阿燐帮忙工作", "给K36初次泡茶", "前回指令"],
  40: ["TIME_STAMP_0", "TIME_STAMP_60", "TIME_STAMP_81", "TIME_STAMP_82", "TIME_STAMP_800"],
  49: ["LAST_LOVEPOINT"],
  63: ["K63_SAILOR_CALLNAME", "K63_CHICKENNAME", "K63_KNACKER"],
  70: ["会話日", "会話回数"],
  132: ["SHOOT_WISH_COUNT"],
};

export function progressKey(state: Readonly<GameState>, owner: number, name: string): string | undefined {
  if (!FIELDS[owner]?.includes(name)) return undefined;
  const variant = state.selectedKojoVariants?.[owner] || "0";
  return /^[\p{L}\p{N}_-]{1,48}$/u.test(variant) ? variant + ":" + name : undefined;
}

export function validKojoProgress(owner: number, key: string, value: unknown): value is number | string {
  const match = /^[\p{L}\p{N}_-]{1,48}:([^:]+)$/u.exec(key);
  if (!match || !FIELDS[owner]?.includes(match[1]!)) return false;
  return ["前回指令", "K63_SAILOR_CALLNAME", "K63_CHICKENNAME"].includes(match[1]!)
    ? typeof value === "string" && value.length <= 64 && !/[{}%[\]\x00-\x1f]/.test(value)
    : typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= 0x7fffffff;
}

export function readKojoProgress(state: Readonly<GameState>, owner: number, name: string): string | number | undefined {
  const key = progressKey(state, owner, name);
  if (key === undefined) return undefined;
  const value = state.kojoMemory?.[owner]?.progress?.[key];
  return validKojoProgress(owner, key, value) ? value : ["前回指令", "K63_SAILOR_CALLNAME", "K63_CHICKENNAME"].includes(name) ? "" : 0;
}

export function writeKojoProgress(state: GameState, owner: number, key: string, value: number | string): void {
  if (!validKojoProgress(owner, key, value)) return;
  const memory = (state.kojoMemory ??= {})[owner] ??= { firstTime: {}, once: {} };
  (memory.progress ??= {})[key] = value;
}
