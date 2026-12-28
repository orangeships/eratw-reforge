/** COM496. Freeze only listener-facing copy, never a whole event, script tree or NPC schedule. */
import type { Narration } from "../../schemas/types.js";
import type { GameState } from "../state/game-state.js";
import { BOOK_NAMES, BOOK_RENTAL_FEE, bookIndexes, heldBookIndex, isBookOut } from "../state/book-rental.js";
import { banquetView } from "./banquet-view.js";
import { advanceCalendarDay, dateOf, DAYS_PER_SEASON, festivalNow, monthName, seasonOf } from "./calendar.js";
import { ROOM_CATALOG_BY_LOCATION } from "./room-catalog.js";

type Edition = NonNullable<Narration["radio"]>;
type Program = Edition["programs"][number];

function clock(tick: number): string {
  const hh = String(Math.floor(tick / 60) % 24).padStart(2, "0");
  const mm = String(tick % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

function airtime(tick: number, now: number): string {
  const day = Math.floor(tick / 1440) - Math.floor(now / 1440);
  return `${["今天", "明天", "后天"][day] ?? `${day}天后`} ${clock(tick)}`;
}

function news(state: Readonly<GameState>): Program {
  const now = state.time.tickValue;
  const feast = banquetView(state);
  if (feast && (feast.active || (feast.start >= now && (feast.stage === "preparing" || feast.stage === "scheduled")))) {
    const where = feast.venue.replace(":", " · ");
    return {
      channel: "news", title: `${feast.title} · ${feast.phase}`, highlight: feast.phase,
      brief: `${feast.title}，${feast.phase}。会场为${ROOM_CATALOG_BY_LOCATION[feast.venue]?.location ?? "公告所列地点"}。${feast.active ? "宴会正在举行。" : `预计${airtime(feast.start, now)}开席。`}`,
      script: feast.active
        ? "——插播！稿子先搁一边！\n那头的碰杯声，隔着话筒都听得清。想知道谁先趴下？这可得您自己去瞧。"
        : "号外，号外！请把报纸翻到背面。\n开席的消息刚送到，没赶上正面那一版。要是有人问，就说是您先听说的！",
      lead: feast.active ? `${where} 正在开席。`
        : `${where} · 预计${airtime(feast.start, now)}开席。${feast.weatherSensitive ? "开席要看天，记得听气象台。" : ""}`,
    };
  }

  const date = { ...state.time };
  let days = 0;
  // The fixed festival calendar repeats every four 31-day seasons.
  while (!festivalNow(date) && days < 4 * DAYS_PER_SEASON) {
    advanceCalendarDay(date);
    days++;
  }
  const festival = festivalNow(date);
  return {
    channel: "news", title: `${days ? "节庆预告" : "今日特刊"} · ${festival}`,
    brief: days ? `距离${festival}还有${days}天。做一期节前民俗小报，不预告未经确认的活动。` : `今天是${festival}。以节日习俗为主题做一篇小特写。`,
    script: days
      ? `剪报的各位，剪这一行就够了。\n下一个要在日历上画圈的日子是${festival}！\n（至于谁约了谁……咳，等我核实。）`
      : `今天是${festival}！编辑叫我去拍一张最有节日气氛的照片。要是看见天上有个黑点，记得抬头笑一笑。`,
    lead: `${monthName(seasonOf(date))}${dateOf(date)}日 · ${days === 0 ? "就是今天" : days === 1 ? "就在明天" : `还有 ${days} 天`}。其余日程可翻看日历。`,
  };
}

function notice(state: Readonly<GameState>): Program {
  const now = state.time.tickValue;
  const event = (state.narrativeEvents ?? [])
    .filter(e => (e.status === "scheduled" || e.status === "ready")
      && e.windowEndTick >= now && e.windowStartTick <= e.windowEndTick
      && e.locationIds.length && e.participantIds.every(id => id === 0 || state.charas[id])
      && (!e.arcId || state.storyArcs?.some(a => a.id === e.arcId && a.status === "active")))
    .sort((a, b) => Number(b.status === "ready") - Number(a.status === "ready")
      || a.windowStartTick - b.windowStartTick || a.id.localeCompare(b.id))[0];
  if (event) {
    const start = event.windowStartTick > now ? airtime(event.windowStartTick, now) : "现在";
    const place = event.locationIds.map(id => id.replace(":", " · ")).join(" 或 ");
    const venue = event.locationIds.map(id => ROOM_CATALOG_BY_LOCATION[id]?.location).find(Boolean);
    const window = `${start} 至 ${airtime(event.windowEndTick, now)}`;
    const objective = event.objectiveText?.trim();
    return {
      channel: "notice", title: event.title, highlight: "线索",
      brief: `收到一则限时告示，${venue ?? "地点见原文"}，${window}。请听众留意随广播附上的原文，不猜测人物和事件。`,
      script: "告示板上压着一张没署名的纸条。我只念正面，背面那行小字，留给你亲自去看。",
      lead: `${objective ? `「${objective}」\n` : ""}${place}｜${window}。到场后留意${event.startCommandLabel ? `「${event.startCommandLabel}」` : "剧情指令"}。`,
    };
  }

  const held = heldBookIndex(state);
  const shelf = bookIndexes().filter(n => !isBookOut(state, n) && n !== held);
  const pick = shelf.length ? shelf[state.time.dayIndex % shelf.length] : undefined;
  return {
    channel: "notice", title: "鈴奈庵 · 书架一角",
    brief: held !== null ? `鈴奈庵提醒《${BOOK_NAMES[held]}》的借阅者可续借。`
      : pick !== undefined ? `鈴奈庵当前有《${BOOK_NAMES[pick]}》可借，请按书名和用途做趣味荐书。` : "鈴奈庵暂时没有可借的书。",
    script: held !== null
      ? `借走《${BOOK_NAMES[held]}》的那位，听见的话应一声……哎呀，忘了这是单向的。没读完的话，带着书来续借吧。`
      : pick !== undefined
        ? `「上回夹的枫叶还在吗？」\n在呀，今天翻《${BOOK_NAMES[pick]}》就看见了。叶子先替你留着，书可留不住，谁先来就借给谁。`
        : "空架子上只剩一排书挡。等有书还回来，我再给大家念书名吧。",
    lead: `人間之里 · 鈴奈庵｜借阅或续借每次 ${BOOK_RENTAL_FEE} 円，借新书会归还手中那本。`,
  };
}

// Location-bound recordings. Independent of the day so travelling or sleeping
// never strands a listener. They can also be discovered out of order.
function letters(location: string): Program {
  const channel = "letters";
  const highlight = "当地录音";
  switch (location) {
    case "神社:鳥居":
      return {
        channel, highlight, title: "迟到的回声 · 一 / 木屐",
        brief: "第一段。女孩在神社鸟居下跺了两脚，很久后才听见大人的木屐也响两声。她在借书卡背面记下此事。书名末尾是「草子」。不解谜。",
        script: "……嗒，嗒。听见了吗？小姑娘走到鸟居下，特意跺了两下脚。隔了好久，才有个大人跟着跺了两下。\n她把那天的事写在借书卡背面。书名只认得末尾两个字，『草子』。",
        lead: "第二段录音夹在借书卡里。到人間之里 · 鈴奈庵，再调回本台。",
      };
    case "人間之里:鈴奈庵":
      return {
        channel, highlight, title: "迟到的回声 · 二 / 借书卡",
        brief: "第二段。灯里翻到《御伽草子》的借书卡，读出两种笔迹。孩子说长高后就还娘的木屐，娘却说送修的是收音机。不解谜。",
        script: "我把《御伽草子》的借书卡翻过来，背面有两行字。\n『娘，等我长到和你一样高，就把你的木屐还你。』\n下面是大人的笔迹。『傻孩子，我寄去修的明明是一台收音机。』",
        lead: "修理单盖着一枚旧印。到魔法之森 · 香霖堂，再调回本台。",
      };
    case "魔法之森:香霖堂":
      return {
        channel, highlight, title: "迟到的回声 · 三 / 修理单",
        brief: "终章。收音机慢了二十年。灯里穿着娘的木屐，听见童年的自己在鸟居下跺脚，跺两脚回应。以第一人称揭晓当年听到的回声来自现在的自己。",
        script: "修理单上写着『慢了二十年』。我拧了一下旋钮，小时候的我在鸟居底下跺了两下脚。\n……嗒，嗒。\n听出来了吗？那天答我的，是今天穿着娘的木屐，站在话筒前的我。",
        lead: "《迟到的回声》完。想听最早的那两声，就去神社 · 鳥居收听第一段。",
      };
    default:
      return {
        channel, title: "迟到的回声 · 没贴邮票的信",
        brief: "序章。灯里收到写给二十年后的自己的无邮票信。信上画着一道红门和木屐，抖动信纸有两声脚步。请路人帮忙听听，不解谜。",
        script: "这封信，收件人是二十年后的我。里面只画了一道红门，两只木屐。信纸一抖，竟然掉出来两声脚步。\n我把话筒留在那道门下了。谁路过，替我听听？",
        lead: "去神社 · 鳥居，打开收音机调回本台。三段录音都留在原地，隔天也能听。",
      };
  }
}

// Daily half-open intervals, in local game minutes. A lower end crosses midnight.
const shifts = [
  { channel: "news", slots: [[360, 510], [720, 780], [1080, 1200]] },
  { channel: "notice", slots: [[540, 690], [900, 1110]] },
  { channel: "letters", slots: [[1260, 120]] },
] as const;

export function radioEdition(state: Readonly<GameState>): Edition {
  const minute = state.time.tickValue % 1440;
  const hour = Math.floor(minute / 60);
  const programs: Program[] = [];
  const schedule = shifts.map(({ channel, slots }) => {
    const hours = slots.map(([start, end]) =>
      `${clock(start)}–${end < start ? "次日" : ""}${clock(end)}`).join(" / ");
    const onAir = slots.some(([start, end]) => end < start
      ? minute >= start || minute < end
      : minute >= start && minute < end);
    if (!onAir) {
      const next = slots.find(([start]) => start > minute)?.[0] ?? slots[0][0] + 1440;
      return { channel, hours, nextStart: airtime(next, minute) };
    }
    programs.push(channel === "news" ? news(state) : channel === "notice" ? notice(state) : letters(state.master.location));
    return { channel, hours };
  });
  return {
    airDate: `${monthName(seasonOf(state.time))}${dateOf(state.time)}日 ${clock(minute)}`,
    weatherIntro: hour < 5 || hour >= 19 ? "夜里值班，先把音量调小些。这里是幻想乡短波气象台。"
      : hour < 12 ? "早安。出门前先别收伞，听完这段观测再决定吧。"
      : "午后的观测记录刚刚送到。晾了衣裳的各位，请留心听。",
    schedule, programs,
  };
}
