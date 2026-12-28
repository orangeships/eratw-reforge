import type { ObservationEvent, DialogueLine } from "../modernization/schemas/types.js";
import type { GameState } from "../modernization/runtime/state/game-state.js";
import { tableCheck } from "../modernization/runtime/story/table-checks.js";

type Stage = "fork" | "path" | "voice" | "witness" | "end" | "tomorrow";
export interface Moment {
  stage: Stage;
  lines: ObservationEvent[];
  room: string;
  minutes: number;
  fox: boolean;
  rabbit: boolean;
  together: boolean;
  clue?: string;
  password?: boolean;
  proof?: "voice" | "cord" | "lure";
  ending?: "keep" | "return" | "free" | "leave" | "replay";
}

const say = (text: string, charaNum = 112): DialogueLine => ({
  kind: "DIALOGUE_LINE", text, charaNum, form: "PRINTFORML", origin: "ai", timestamp: 0,
});
const narrate = (text: string, check = false): ObservationEvent => ({
  kind: "NARRATION", timestamp: 0, text, ...(check ? { tableCheck: true } : { tableProse: true }),
});
function menu(moment: Moment, ...choices: string[]) {
  const last = moment.lines.at(-1);
  if (last?.kind !== "DIALOGUE_LINE") throw Error("missing speaker");
  last.aiChoice = { options: choices.map(label => ({ label, lines: [] })) };
  return moment;
}

export const start = menu({
  stage: "fork", room: "迷途竹林:斜角的竹林", minutes: 0, fox: true, rabbit: false, together: false,
  lines: [
    say("「你从哪儿来？」"), say("博丽神社。", 0),
    say("「博丽神社。嗯，这回总算换了个答法。」"),
    narrate("身后的竹林里，有人用你的声音答了一句。「祠堂。」"),
    say("「前两回，你都是这么答我的。要回头看一眼么？」"),
  ],
}, "蹲下来，比对泥里的脚印", "「前两次的我，还说过什么？」", "「陪我去趟祠堂吧。路上先别出声。」");

function after(step: Moment, input: string): Moment {
  const lines = step.lines.map(line => {
    if (line.kind !== "DIALOGUE_LINE" || !line.aiChoice) return line;
    const { aiChoice: _, ...read } = line;
    return read;
  });
  if (step.stage !== "end") {
    const action = /^(蹲|牵|独自|留在|沿着|悄悄|敲|学一|让纯狐|拉住|把竹筒|请铃仙|回头|转身|把筒|离开)/.test(input);
    lines.push(action ? narrate("你" + input.replace(/。$/, "") + "。") : say(input, 0));
  }
  return { ...step, lines };
}

/** Only the preview's copy changes. No free text is sent to a model. */
export function advance(step: Moment, input: string, game: GameState): Moment | undefined {
  const last = step.lines.at(-1);
  const pick = last?.kind === "DIALOGUE_LINE" ? last.aiChoice?.options.findIndex(o => o.label === input) : -1;
  const s = after(step, input);
  const add = (...lines: ObservationEvent[]) => s.lines.push(...lines);
  const matches = (index: number, re: RegExp) => pick === index || (pick === -1 && re.test(input));
  function check(action: string, scene: string) {
    // Each scene starts a check. Carry the observation into the next scene
    // so the same prefilled roll can be replayed with and without the clue.
    const outcome = tableCheck(game, scene, 0, { action }, [], step.clue)!;
    add(narrate(outcome.text, true));
    const success = outcome.receipt.total >= outcome.receipt.difficulty;
    if (!success) s.minutes += 5;
    return success;
  }
  if (/重来|重新开始|再来一次|回到开头/.test(input)) return start;
  if (/^(离开|略过|离开竹林|我先走了|回神社|结束)$/.test(input) && step.stage !== "end" && step.stage !== "tomorrow") {
    s.stage = "end"; s.ending = "leave"; s.together = false; s.minutes += 5;
    add(narrate("你转身沿原路折返。那句「祠堂」一路跟着你。"),
      s.fox ? say("「明天再来时，记得换个地方报。」") : say("「哎，先别走！它还记着你的声音呢。」", 52));
    return menu(s, "次日，回竹林找纯狐", "回到开头");
  }
  if (s.stage === "fork") {
    s.stage = "path";
    if (matches(0, /脚印|足迹|痕迹|地上|调查|搜查/)) {
      const action = "比对脚印";
      if (check(action, "bamboo-echo")) {
        s.clue = action;
        add(narrate("泥里只有你来时的一行脚印。旁边两道细沟，像有什么被一根线反复拖过去。"),
          say("「别踩。瞧，线还在动。」"));
      } else {
        add(narrate("你踩塌了沟边的湿土。等了五分钟，鞋尖底下忽然传来一声轻响。"),
          say("「现在你也听见了。往祠堂那头去了。」"));
      }
    } else if (pick === -1 && /回头|转身|往后看|看身后/.test(input)) {
      s.password = true;
      add(narrate("你身后空无一人。竹叶底下却有人清了清嗓子，连你方才的咳嗽都学得分毫不差。"),
        say("「有意思。我方才也咳了一声。它怎么偏挑你学？」"));
    } else if (matches(1, /前两|前几|问|说了|谁|什么意思|怎么回事|我是|博丽|神社/)) {
      s.password = true;
      add(say("「头一回，你说『祠堂』。第二回，我问你叫什么，你还说『祠堂』。」"),
        narrate("纯狐俯到你耳边，声音压得很低。"), say("「这次换我来答。你听好，看它学谁。」"));
    } else if (matches(2, /陪|一起|同行|带路|牵|跟着|去祠|走吧/)) {
      s.together = true;
      add(narrate("纯狐把一截衣袖递到你手里，点了点头。"),
        narrate("纯狐加入同行。"), say("「……」"));
    } else return;
    return menu(s, s.together ? "牵住衣袖，沿小道去祠堂" : "「一起去祠堂。你绕到后面，我走正门。」",
      "独自沿小道去祠堂", "留在这里，侧耳听竹林里的动静");
  }
  if (s.stage === "path") {
    s.stage = "voice";
    if (matches(2, /听|等|不走|原地|留下/)) {
      const ok = check("侧耳听动静", "bamboo-tube");
      s.minutes += 2;
      if (ok) s.password = true;
      add(narrate(ok ? "竹叶响了两下，第三下从地上那截竹筒里传出来。连轻重都一样。" :
        "风停了好一会儿。你刚想开口，一只小竹筒骨碌碌滚到了脚边。"),
        say("「它在等你开口呢。」"));
    } else if (matches(0, /一起|陪|牵|袖|同行|跟她|绕到/) || matches(1, /独|自己|小道|走|祠|向前/)) {
      s.together = matches(0, /一起|陪|牵|袖|同行|跟她|绕到/);
      s.fox = s.together;
      s.room = "迷途竹林:祠"; s.minutes += 4;
      add(narrate(s.together ? "穿过迷失的小道，纯狐先你一步绕到了祠后。同行 · 四分钟。" :
        "你独自穿过迷失的小道。四分钟后，祠前只剩你自己的脚步声。"));
      if (s.together) {
        add(narrate("供桌底下，一截小竹筒贴着地面往外蹭。"), say(s.password
          ? "「别说话。敲两下，试试它学不学。」" : s.clue ? "「细沟到这儿就断了。线在你左手边。」" : "「我堵着后头。你来？」"));
      } else {
        s.rabbit = true;
        add(narrate("一截小竹筒从供桌下滚了出来。铃仙拨开竹叶冲过来，猛地收住了脚。"),
          say("「当心！那是我送药用的传声筒。别让它再记住你的声音。」", 52));
      }
    } else return;
    return menu(s, s.clue ? "沿着脚印，悄悄靠近竹筒" : "悄悄靠近竹筒，按住筒口",
      s.password ? "敲两下竹筒，听它学不学" : "学一声鸟叫，试试它会不会跟着叫",
      s.together ? "让纯狐堵住另一头，一起收线" : "拉住细线，等它自己停下来");
  }
  if (s.stage === "voice") {
    s.stage = "witness";
    if (matches(0, /按|抓|靠近|拿|捉|捡|盖住|堵住筒口/)) {
      const ok = check(s.clue ? "沿着脚印，悄悄靠近竹筒" : "悄悄靠近竹筒", "bamboo-shrine");
      s.proof = ok ? "voice" : "cord";
      add(narrate(ok ? "竹筒在你手里震了一下。你没松手，筒中终于传出一句完整的话。「药送到祠堂，别等我。」" :
        "你踩中了细线。竹筒钻进落叶堆，花了五分钟才捞出来。里面的话只剩半句。"));
    } else if (matches(1, /敲|鸟|学|吹|叫|喊|说|试|口哨|声音/)) {
      s.proof = "lure";
      add(narrate(s.password ? "你敲了两下。竹筒学了两下。第三下，有人从竹林外敲了回来。" :
        "竹筒学得惟妙惟肖。远处立刻有人回了一声口哨。"));
    } else if (matches(2, /线|等|帮|两头|另一头|合作|纯狐/)) {
      s.proof = "cord"; s.minutes += s.together ? 1 : 4;
      add(narrate(s.together ? "线在两人手里绷直了。纯狐一抖手腕，竹筒正好落进你怀里。" :
        "你把细线绕在指头上，一圈一圈，收回了一只刻着兔耳的小竹筒。"));
    } else return;
    if (!s.rabbit) add(narrate("竹叶一阵急响。铃仙背着药箱，气喘吁吁地跑了过来。"));
    s.rabbit = true;
    add(say(s.proof === "voice" ? "「你听见那句话了？那是我师父留给我的。能再放一遍吗？」"
      : s.proof === "lure" ? "「总算找到你们了！刚才那一声，是谁教它的？」"
      : "「我的传声筒！难怪我喊了半天，整片竹林都在给我指路……」", 52));
    return menu(s, s.proof === "voice" ? "把筒口贴到铃仙耳边，再放一遍师父的留言" :
      "把竹筒还给铃仙，替她把药送到祠堂", "「我想留它一晚。明天在竹林还你。」", "请铃仙抹掉我的声音，再把竹筒还她");
  }
  if (s.stage === "witness") {
    s.stage = "end";
    if (matches(2, /抹|删|忘|清|消掉|擦/)) {
      s.ending = "free"; s.minutes += 1;
      add(narrate("铃仙拔掉木塞。你自己的声音在林子里轻轻说了最后一遍「博丽神社」。"),
        say("「好了。这回你再往哪儿去，只有你自己知道。」", 52));
    } else if (matches(1, /留|借|明天|带回|保管/)) {
      s.ending = "keep";
      add(narrate("铃仙把传声筒递给你，食指却还勾着那根线。"),
        say("「只能一晚。明天 16:35，斜角的竹林，别让我再找第三遍。」", 52));
    } else if (s.proof === "voice" && matches(0, /再放|播放|重放|再听|留言/)) {
      s.ending = "replay"; s.minutes += 1;
      add(narrate("「药送到祠堂，别等我。」铃仙没动。隔了好一会儿，筒里又响了一声。"),
        say("「……『生日快乐』。我还以为师父忘了呢。」", 52));
    } else if (matches(0, /送|还|给她|帮|药/)) {
      s.ending = "return"; s.minutes += s.room.endsWith("祠") ? 1 : 4; s.room = "迷途竹林:祠";
      s.fox = s.together;
      add(narrate("你把药包搁在供桌上。帘子里伸出一只手，递来两粒用蜡纸包好的糖。"),
        say("「这下有收条了。你一粒，我一粒。」", 52));
    } else return;
    return menu(s, "次日，回到斜角的竹林", "回到开头");
  }
  if (s.stage === "end" && matches(0, /次日|明天|第二天|翌日|再见|竹林/)) {
    s.stage = "tomorrow"; s.minutes = 1440; s.room = start.room; s.together = false;
    s.fox = true; s.rabbit = s.ending === "keep" || s.ending === "replay";
    add(narrate("次日 16:35　斜角的竹林。"));
    if (s.ending === "keep") add(say("「昨天约的，倒是一分也不差。」", 52),
      narrate("你把传声筒递回去。铃仙拧开筒盖，里面传出了你昨晚的鼾声。"), say("「……这句倒不必学。」"));
    else if (s.ending === "replay") add(narrate("铃仙从药箱里端出一块蛋糕。奶油上歪歪扭扭写着「给昨天肯听完的人」。"),
      say("「师父说你也有份。快吃，我这药箱可不保冷。」", 52));
    else if (s.ending === "leave") add(narrate("竹林里又传出你那句「祠堂」。"), say("「昨日你走得快。今日可愿意听完？」"));
    else if (s.ending === "free") add(say("「你从哪儿来？」"), narrate("她等了片刻。竹林安安静静。"), say("「很好。这次，等你自己答。」"));
    else add(narrate("纯狐展开一小片蜡纸。"), say("「那只兔子今早又送了一包糖来。托你的福，这回我也有份。」"));
    return menu(s, "重新开始，试另一条路");
  }
}
