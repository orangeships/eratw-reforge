/** Explicit string slots from ERB/Headers/AutoConst_CSTR.ERH.
 * Kojo owns prose only. The kiss subsystem owns dates, partners and EXP. */
export const CSTR_ID = {
  K17_已读记录: 0,
  自称: 20,
  K30_私下称呼: 80,
  K30_日记日期天气: 81,
  K30_日记称呼场所: 82,
  初吻喪失履歴: 45,
  ファーストキス喪失履歴: 45,
  処女喪失履歴: 46,
} as const;

/** Default self-addresses explicitly initialized by the K14/1 update
 * (事件系:124) and K24/1 first meeting (事件系:141). Older saves may
 * predate these hooks. An authored change, including "", always wins. */
export function initialKojoString(subject: number, id: number): string | undefined {
  if (id !== CSTR_ID.自称) return undefined;
  return subject === 14 ? "本小姐" : subject === 24 ? "橙" : undefined;
}

export function kojoStringId(key: string): number | undefined {
  if (/^\d+$/.test(key)) return Number(key);
  return Object.prototype.hasOwnProperty.call(CSTR_ID, key)
    ? CSTR_ID[key as keyof typeof CSTR_ID] : undefined;
}
