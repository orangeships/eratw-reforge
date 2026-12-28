import type { GameState } from "../state/game-state.js";
import { CFLAG_ID, EXP_ID, FLAG_ID, TALENT_ID } from "../state/settlement.js";
import type { KojoResolution } from "./types.js";
import { resolveActiveKojoVariantCode } from "./variant-selection.js";

export function danmakuSpeechEnabled(state: Readonly<GameState>, target: number): boolean {
  return !state.disabledKojo?.[target] && (!(state.flagStore[FLAG_ID.扮演] ?? 0) ||
    !!state.charas[target]?.state.CFLAG[CFLAG_ID.扮演口上有]);
}

// COMF480 calls MESSAGE_COM_K*_DANMAKU separately from the numeric COM
// route. Keep the shrine packs' result branches common to both adapters.
export function danmakuAfter(
  state: Readonly<GameState>, target: number, won: boolean, phase: number,
): KojoResolution | undefined {
  const slot = state.charas[target];
  if (!slot) return;
  const result: KojoResolution = {
    status: "resolved", lines: [], effects: [], diagnostics: [], unsupportedEffects: [], unsupportedPredicates: [],
  };
  if (!danmakuSpeechEnabled(state, target)) return { ...result, status: "gated" };
  const lines = (line: number, ...texts: string[]) => {
    for (const text of texts) result.lines.push({ text, line: line++, form: "PRINTFORML" });
    return result;
  };
  const lover = !!slot.state.TALENT[TALENT_ID.恋人];
  const master = state.master.callName || "你";
  // Remaining cards select dialogue only. The normal reward calculation
  // keeps its original binary win/loss inputs.
  const left = won ? 0 : 5 - phase;
  switch (target) {
    case 5:
      return lines(109 - left * 2, ["「果然很强呢……」", "「胜者为王！」", "「万岁！」", "「哇ー咿做到了！」", "「唉嘿！」"][left]!);
    case 9:
      if (won) return lines(121, "「没想到我竟然会输啊……我本来还挺有自信的呢……」", "「真是场好比赛，下次再来玩吧。」");
      if (left === 1) return lines(118, "「呼……好险啊，差点就被你打败了。」", "「说不定下次就能赢了哦？」");
      if (left === 2) return lines(116, `「能给我一击，${master}也挺厉害的嘛，下次再来玩吧。」`);
      return lines(114, "「修行还远远不够呢……下次再来吧。」");
    case 120: {
      const variant = resolveActiveKojoVariantCode(state, target, ["0", "1"], "0");
      if (variant === "0") return won
        ? lines(182, "「哇，我投降了！！实在是太强了……", `${master}，你不想也来试着做一做守护神兽吗？」`, "阿吽向你投来尊敬的目光。")
        : lines(150, "「这次好像是我的胜利呢！因为我是守护神兽，理所当然啦！」", "阿吽显得十分得意。");
      if (won) return lines(111, "「呜哇…我认输！好强的实力…」", ...(lover
        ? ["「这样下去怕不是要变成你来保护我了…」", "「不过…这样也不错呢…」"]
        : ["「居然真的打败我了！」", "「但只要拼命修炼绝对能赢回来！」"]));
      if (left === 1) return lines(102, lover ? "「不愧是我看上的人！」" : "「你比表面看起来强得多嘛。」",
        "「要是不认真点，下次可能就被你反杀啦！」");
      if (left === 2) return lines(91, "「见识到本狛犬的厉害了吗？」", "「啊，但别灰心！」", "「你还有很大成长空间！继续修炼再来挑战我吧！」", "「好吗？」");
      return lover ? lines(79, "「这、这就结束了？」", "「你没事吧？几乎没见你还手啊！」")
        : lines(82, "「我可是狛犬，获胜是理所当然的！」");
    }
    case 159: {
      const close = lover || !!slot.state.TALENT[TALENT_ID.恋慕];
      // Personal pack-local flag, not a shared relationship value.
      const alternate = !!slot.state.CFLAG[1800];
      if (won && alternate) return lines(242, "「你的实力已经足够强了呢……」");
      if (won || left >= 3) {
        const detail = won ? "K159 DANMAKU ASK_M reward" : "K159 DANMAKU CHANGE_CFLAG / GET_ITEM";
        return { ...result, status: "unsupported", unsupportedEffects: [detail], diagnostics: [{ code: "unsupported-effect", detail }] };
      }
      if (left === 2) return lines(202,
        alternate ? "「有点实力、但是不多」" : "「不过……你的进步空间还很大哦。」",
        ...(close ? ["「这样啊……虽然还差了一点、但是以你的力量足以在这个世界好好生活下去哦、」",
          "「我也不知道我什么时候会回到那个时代……这样的话、在那之前、我会教导你成为更强的人……有什么问题吗？」"]
          : ["「棋差一着啊、你能做到这种地步也蛮不错了，下次加油吧」"]));
      if (!alternate) result.effects.push({ kind: "add", target: { ns: "EXP", scope: target, id: EXP_ID.戦闘経験 }, value: 15, line: 226 });
      return lines(225, alternate ? "「你的成长、可真是肉眼可见的快呢。」" : "「这种程度……你也从来没有放弃吧，辛苦你了」",
        "「胜者的奖励……那种东西、其实并不怎么感兴趣」",
        close ? "「我会等着你的、并且看着你超过我」" : "「跟你战斗也是令人愉快的事情哦」");
    }
    default:
      return undefined;
  }
}
