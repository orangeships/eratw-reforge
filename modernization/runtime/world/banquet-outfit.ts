import type { CharaSlot } from "../state/game-state.js";
import { outfitSetIdByName } from "../state/outfit-sets.generated.js";
import { CFLAG_ID, TCVAR_ID } from "../state/settlement.js";
import { JOB_ID } from "./work/work-manifest.js";

// 宴会.ERB @宴会服决定. The existing portrait pack chooses the actual art.
const formalwear: Record<number, string> = {
  15: "晚宴礼服套装", 102: "晚宴礼服套装", 77: "浴衣穿搭", 78: "浴衣穿搭", 134: "浴衣穿搭",
  88: "鸟兽伎乐套装", 130: "生足美鈴套",
};

export function banquetOutfit(slot: CharaSlot) {
  const name = formalwear[slot.charaNum];
  if (!name) return;
  const { CFLAG: f, TCVAR: t } = slot.state;
  const job = f[CFLAG_ID.职种];
  if ((job !== JOB_ID.宴会参加 && job !== JOB_ID.酔いつぶれる) || !f[CFLAG_ID.宴会参加] ||
      f[CFLAG_ID.睡眠] || f[CFLAG_ID.同行] || t[TCVAR_ID.EVENT_CLOTHING_SET] || f[CFLAG_ID.衣装一時変更]) return;
  const id = outfitSetIdByName(name);
  return id === undefined ? undefined : { id, name };
}
