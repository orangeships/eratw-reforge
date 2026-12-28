# 特殊服装差分：剩余接线工作细节指南

> **日期**：2026-10-05
> **范围**：图像 / 立绘接线**剩下的所有工作**。**不含实机验收**（dev/Tauri 画面人工确认）。
> **写给谁**：下一个接手这件事的人。目标是让你**不重复我这几轮踩过的坑**，尤其别把「fail-closed」当成「可以猜」。

---

## 0. 先读这一节：三条铁律

这三条决定了下面每一条做法。违反任何一条的后果都是**画出错的立绘**（用户看到别人的衣服），而不是「少画一张」（用户看到没换装）。

### 铁律一：任何不确定的量 → 0 / false，绝不猜

判定是 OR 结构。猜 `true` 会让整条规则命中 → 画错图；给 `false` 只是这张图不出现 → 少画一张。**后者可见、可查、可报告；前者不可见。**

具体到几个高危处：

| 量 | 猜 true 的后果 | 给 false 的后果 |
|---|---|---|
| `clothesSet` | 随便一个套装 → 角色穿错衣服 | 所有 `== 55/74/...` 不成立 → 少图 ✅ |
| `checkNude` | 穿衣角色被画成裸体 | 裸体角色选不到 `_裸_` 分支 → 少图 ✅ |
| `bathrobeSwitch` | 所有角色在浴室都套浴袍 | 浴袍不出 → 少图 ✅ |
| `bra_visible` | 所有角色都穿内衣图 | `_下着` 三族不出 → 少图 ✅ |
| `BETWEENTIME` 端点 | 填 0/0 → 恒等于「恰好 0 点」 | 睡衣不出 → 少图 ✅ |

**特别注意**：`BETWEENTIME` 抽取器已经把端点存成 CFLAG 槽位号了。**绝对不要在抽取期把它填成 0** —— 那不是 fail-closed，那是猜值。

### 铁律二：查图不做跨表示形式回退

上游只寻址**一个** 表示形式（`立絵` / `顔絵` / `別立ちN` / `別顔N`），找不到时的回退是 `%表示形式%_服_通常_NO`（`QOL_IMAGE.ERB:510`）—— **同包的普通立绘**，不是别的包的换装图。

所以 `portraitForOutfitInPack`（`web/app/game/portrait-expression.ts:261`）**刻意不查 `packs`**。基包没有 `_バニー` 就返回 `undefined`，哪怕 1 号包有。

**证据**：萃香的 `_下着` 只存在于 `EN_IMG/327/10_別立.webp`（`別立ち_服_下着_通常_10`），基包 `立絵` 下根本没有。

### 铁律三：忠实移植 = 保留上游的 bug

上游有几处「看起来是 bug」的地方。**修掉它们会让立绘和上游不一致** —— 那才是真的错。

清单见 §6。

---

## 0.5 ⚠️ 接手第一件事：有三处「已实现，但实现是错的」

这三处**不会**出现在任何测试失败或抽取器报告里 —— 它们语法合法、能跑、测试全绿，但**会画出错的立绘**。优先于所有「待办」处理。

| # | 位置 | 现在的实现 | 上游实际语义 | 后果 | 详见 |
|---|---|---|---|---|---|
| **1** | `portrait-outfit-context.ts` 的 `checkCloOf` | `TEQUIP:上半身着衣状況 === 0` | `CHECK_CLO.ERB:13-19` 判 **7 个具体 EQUIP 槽位是否为空** 且穿着上半身内衣 | 判得过宽 → 穿衣角色被当成「内衣可见」→ 命中 `_下着` → **给穿别的衣服的角色画内衣立绘**。挡住 69 条规则 | **§3.6** |
| **2** | `build-special-outfit.ts` 的 `call()` 里 `GROUPMATCH` | `nums[nums.length - 1]`（无条件取最后一个数字） | 全量统计 70 次调用，**15 处是多候选或主语是标志** | **9 个角色 / 226 条规则**的条件可能判错。且错得「有时对有时错」（玩家选 1 号包时恰好蒙对） | **§3.2** |
| **3** | `portrait-special-outfit.ts:362` 的 `inWrap` | `lo <= hi ? v >= lo && v <= hi : v >= lo \|\| v <= hi` | `COMMON.ERB:851-862` 的 `BETWEENTIME` 是 `IF ARG < ARG:1`（**严格小于**）+ `TIME >= ARG && TIME < ARG:1`（**半开区间**） | 两处偏差：①右端点应排除，我的包含；②`lo === hi` 时上游走 `ELSE` 分支 → `TIME >= lo \|\| TIME < lo` → **恒真**，我的只在恰好等于时真 | **§3.7** |

**第 2 项我之前判断错过。** 上一轮我在 DEBUG-BOARD 写「实测 `g` 只有 {1,2,3,4} 且全是单候选，所以 `groupMatch(v,g) ≡ (v===g)` 安全」—— 那是**转述一个只抽查了 4 例的代理结论**，我自己没做全量统计。全量统计后结论相反。**教训：转述代理的数字前要自己复算。**

三处的修法都在指南里给了可直接抄的代码。

---

## 1. 现状快照（2026-10-05 实测）

| 项 | 数字 | 怎么测的 |
|---|---|---|
| 上游判定规则 | 132 角色 / **1,287 条** / 272 个不同词 | `pnpm build-special-outfit` |
| 换装图入包 | **390 个 (角色,服装词,表示形式) 组合** / 78 词 / 2,521 条裁切 | 同上 + `build-portraits` |
| `portraits` 目录 | 618 → **856 文件**，123.9 → **153.6 MB**（+24%） | `build-portraits` |
| IR (角色,token) 覆盖 | **307/908 = 33.8%** | 其余 601 对**上游本来就没图**（已逐词核实） |
| 尚未实现的条件 | **13 类 / 29 处** | 抽取器报告 |
| 状态 id 存在性 | **31/32 核实存在**，仅 `CFLAG:9128` 缺 | 逐个反查 `settlement.ts` / `tflag.ts` |
| 静态立绘画点 | **9 处**，已接 2 / 未接 7 | 全仓库 `<SpriteCrop` 穷举 |
| MobPortrait 画点 | 6 处，走独立 mob 图层链，**不适用** | 同上 |

### 三条链的当前状态

```
判定侧  @IMAGE_In_特殊服装  →  IR  →  ✅ 完成（132/1287）
素材侧  XML 索引 → 裁切 → bundle.outfits  →  ✅ 完成（390 组合）
接线侧  GameState → OutfitContext → token → 查图 → 渲染  →  ⚠️ 部分完成（2/9 画点）
```

**所以游戏里现在只有 SceneView 和 HSessionView 两个场景会出换装立绘**，其余 7 个画点仍是普通立绘。

---

## 2. 渲染接线：7 个未接画点

### 2.1 画点全表（穷举 `<SpriteCrop` 得到的，非估计）

| # | 文件:行号 | 画的是什么 | 已接 | 有裸/服分支 | 有立绘/颜绘分支 |
|---|---|---|---|---|---|
| 1 | `SceneView.tsx:393` | 场景立绘栏 | ✅ `:310-312` | ✅ `:302-305`（本轮补的） | ✅ `:297` |
| 2 | `HSessionView.tsx:116` | H 会话立绘栏 | ✅ `:75` | ✅ `:69-70` | ✅ `:67` |
| 3 | `GameClient.tsx:1737` | 上锁房门卡片 | ❌ | ❌ | ✅ `:1732` |
| 4 | `GameClient.tsx:1843` | 移动遭遇卡片 | ❌ | ❌ | ✅ `:1838` |
| 5 | `DanmakuBattleScreen.tsx:336` | 弹幕 BOSS 本体 | ❌ | ❌ | ✅ `:206` |
| 6 | `DanmakuBattleScreen.tsx:337` | 弹幕 BOSS 分身（共用 `:207` 变量） | ❌ | ❌ | ✅ 共用 |
| 7 | `NightSettlementScreen.tsx:308` | 夜间结算块 | ❌ | ❌ | ⚠️ 仅 onanism 分支 `:305` |
| 8 | `InteractionBox.tsx:349` | 互动框 Kojo/COM 立绘 | ❌ | ❌ | ❌ |
| 9 | `PortraitVariantPicker.tsx:83` | 替换包选择器预览 | ❌ | ❌ | ✅ `:69` |

**不适用**（走 `mob-portraits.bundle.json` 的程序生成图层，与「初期立绘资源名」无关）：
`GameClient:1720`、`GameClient:1829`、`HSessionView:114`、`InteractionBox:342`、`MobGirlCandidatePanel:126`、`SceneView:385`。

**自动继承、无需改**：`SceneView:407` 的 ASCII 立绘遮罩消费的是 `SceneView` 已接链的下游产物。

### 2.2 逐个的接法与前置缺失

> **所有 7 处都缺裸/服分支。** 按铁律，补 token 之前必须先补 `describeCloring` + `portraitForClothing` —— 否则 `naked` 只能硬传 `false`，会让原本该显示裸图的场景在叠加换装后画错资源名。**所以工作量不是「插一行」。**

#### 第 1 批：结构同构，无语义争议（3 处）

**`GameClient.tsx:1735`（上锁房门）/ `:1841`（移动遭遇）**

当前 `portraitForState` 是**内联在 `dimensionForKind` 参数里**的，没有独立变量。必须先拆：

⚠️ **`GameClient.tsx` 目前没有 import `describeClothing` / `portraitForClothing`**（我 grep 过，`app/game/GameClient.tsx` 里两者都是 0 命中）。改之前先加：

```ts
import { describeClothing } from "../../../modernization/runtime/state/clothing.js";
import { portraitWithOutfit } from "./portrait-special-outfit-runtime.js";
// 走包内查表时还需要（PortraitVariantPicker 用它，因为它的包 id 不是"当前选中包"）：
import { portraitForOutfitInPack } from "./portrait-expression.js";
```

（`DanmakuBattleScreen.tsx` / `NightSettlementScreen.tsx` / `PortraitVariantPicker.tsx` 同样要各自确认 import，不要假设已经有了。）

```ts
// 现状（:1732-1735 附近）
const dim = dimensionForKind(
  portraitForState(state, owner, portraitSourceForState(state, owner, PORTRAITS)),
  portraitKind(state),
);
// 改成
const source = portraitForState(state, owner, portraitSourceForState(state, owner, PORTRAITS));
const kind = portraitKind(state);
const dimension = dimensionForKind(source, kind);
const naked = state.charas[owner] ? (describeClothing(state.charas[owner])?.naked ?? false) : false;
const clothingDimension = portraitForClothing(dimension, naked);
const portrait = portraitWithOutfit(state, owner, source, clothingDimension, naked, kind);
```

然后把 `<SpriteCrop source={dim}>` 换成 `source={portrait}`。**注意**：`portraitWithOutfit` 在无图时返回 `dimension` 本身（`portrait-special-outfit-runtime.ts:97`），不会引入新的 `undefined`，所以判空语义安全。

**`DanmakuBattleScreen.tsx:209`**

两个画点共用 `:207` 的同一个 `portrait` 变量，所以在变量定义处加一步即可，天然早于 `:336`/`:337`：

```ts
// :206-209 现状
const portrait = dimensionForKind(portraitForState(...), portraitKind(state));
// 改成
const source = portraitForState(state, session.config.target, portraitSourceForState(...));
const kind = portraitKind(state);
const dimension = dimensionForKind(source, kind);
const naked = ...describeClothing...;
const clothingDimension = portraitForClothing(dimension, naked);
const portrait = portraitWithOutfit(state, session.config.target, source, clothingDimension, naked, kind);
```

分身（`:337`）是否也该继承换装，**未验证**（见 §7 R5）。建议先一起接（保持一致），但标注为待确认。

#### 第 2 批：含一个既有 bug（1 处）

**`NightSettlementScreen.tsx:299-308`**

```ts
const source = portraitForState(state, block.charaNum, portraitSourceForState(...));  // :299-303
const portrait = block.onanism
  ? portraitForExpression(dimensionForKind(source, "face"), "lust")                    // :305
  : source;                                                                             // :306  ← 缺 dimensionForKind
```

插入点：**`:303` 之后、`:304` 之前**（必须早于整个三元表达式，否则只有 onanism 分支吃到换装）。

⚠️ **`:306` 是换装之前就存在的独立 bug**：非 onanism 分支直接用 `source`，没有 `dimensionForKind` —— 颜绘模式下夜间结算会画出立绘图。**先修它再接 token**，否则换装在颜绘模式下仍然拿错资源名。

#### 第 3 批：不能靠「插一行」，需要先决策（2 处）

**`PortraitVariantPicker.tsx:69-70` —— 实现陷阱**

```ts
const dimension = dimensionForKind(portraitForVariant(source, id), kind);  // id = 正在预览的候选包
const preview = portraitForExpression(dimension, expression);
```

**不能直接调 `portraitWithOutfit`**：它内部用 `portraitVariantOf(state, charaNum)` 取**玩家当前已选**的包（`portrait-special-outfit-runtime.ts:89`），而这里 `id` 是**正在被预览的候选包**。对非当前包调用会画出别的包的图。

正确做法是直接走底层：

```ts
const pack = source.packs?.find((p) => p.id === id);
const outfitDim = token
  ? portraitForOutfitInPack(source, pack, token, kind, naked)
  : undefined;
const preview = portraitForExpression(outfitDim ?? dimension, expression);
```

token 要用 `currentOutfitToken(state, charaNum)` 现算（不能缓存，状态会变）。

**`InteractionBox.tsx:241-246` —— 语义已判定：不要接**

当前是 `portraitForSpriteName(已解析包, DISPLAY_COM_IMAGE 传入的 sprite 名)`。

我核实了 `HSessionView.tsx:85` 的 `portraitForCommand(dimension, ...)` 用的是**换装前**的 `dimension`（不是 `outfitDimension`），这是**有意的、不是遗漏**，两条理由：

1. `buildDimension` 已把裸/服两栏合并进顶层 `commandImages`（`build-portraits.ts:469-474`），所以 `portraitForCommand(dimension, ...)` 与 `portraitForCommand(clothingDimension, ...)` **结果完全等价**。
2. `outfitDimension` 子树**根本没有 `commandImages`**（`buildOutfitClothing` 只生成 `variants`）。所以命令图路径叠换装会直接返回 `undefined`。

更根本的原因：**`DISPLAY_COM_IMAGE` 走的是完全独立的第三套实现**（`STAND_COM_IMAGE.ERB`），它有自己的换装机制（见 §5 EagloV），资源名格式也不同。`@IMAGE_In_特殊服装` 的 token 不适用于它。

**结论：`InteractionBox` 不接 `portraitWithOutfit`。** 若要让它出换装图，要移植的是 EagloV 那套（另一件事，见 §5）。

---

## 3. 判定侧：13 类 / 29 处未实现

### 3.1 可机械修复的（6 类 / 20 处）

| # | 类别 | 处数 | 根因 | 修法 |
|---|---|---|---|---|
| 1 | `cflagTruthy == undefined` | 10 | `CFLAG:現在位置 == CFLAG:CHARA:初期位置` —— **右值是字段路径不是字面量** | 加 `cflagEqField{id, otherId}` 节点 |
| 2 | `talentTruthy == undefined` | 3 | **`-1` 被分词器吞成标识符**（见下） | `literalValue()` 里把 `id` 且匹配 `/^[+-]?\d+$/` 的当数字 |
| 3 | `取模后只能与 0 比较，收到 dayMod == 6` | 1 | `DAY:3 % 10 == 6` —— `dayMod` 只支持 `% m == 0` | 泛化成 `dayModCmp{n, m, v}`（同理 timeMod/cflagMod/equipMod/tflagMod/tequipMod/tcvarMod） |
| 4 | `tcvar <= 0` | 1 | `tcvarTruthy` 只支持 `==`/`!=` | 补 `<` `<=` `>` `>=` → `tcvarCmp`（同理 tequipEq/tflag） |
| 5 | `tflagTruthy == undefined` | 1 | `TFLAG:103 == CHARA` —— 同样是字段路径 | 加 `tflagEqField` |
| 6 | `BETWEENTIME 端点未解析` | 1 | `BETWEENTIME(CFLAG:CHARA:就寝時間-180, CFLAG:CHARA:起床時間+30)` —— **参数里有算术** | 需要一个数值表达式 IR（`cflagAdd{id, delta}`） |

**第 2 项的证据**（我实测过分词器）：

```
op  "("
id  "TALENT:26:年齢"
op  "=="
id  "-1"     ← 被当成标识符，不是 num  token
id  "TALENT:26:幼児／幼児退行"   ← 全角 ／ 没问题（否定字符集 [^\s<>!(),"%] 已包含）
id  "TALENT:26:体型"
op  "<"
num 0
```

原因：`-` 不在运算符表 `"<>!(),%"` 里，所以 `-1` 被标识符分支整个吞掉。**我之前加的 `literalValue()` unary-minus 修复根本没机会触发** —— 这类「修在了错误的层」的 bug 是最难查的。

⚠️ **别改分词器**：把 `-` 移出标识符字符集会破坏 `BETWEENTIME(A-180, B+30)` 这类二元减法。在 `literalValue()` 里兜一行是安全的。

### 3.2 ⚠️ `GROUPMATCH` 被误译：15 处，影响 9 个角色（第二个「已实现但错了」）

**我之前（转述勘察代理）说「实测 1,287 条里 `g` 只有 {1,2,3,4} 且全是单候选，所以 `groupMatch(v,g) ≡ (v===g)` 安全」—— 这个结论是错的。** 代理只抽查了 4 例。我全量统计了 70 次调用：

| 形态 | 次数 | 我的抽取器行为 | 判定 |
|---|---|---|---|
| `GROUPMATCH(CFLAG:n:差し替え適用, 1)` 主语是字段、1 个数字候选 | **53** | `variantGroup{g:1}` → `ctx.variant === 1` | ✅ 正确 |
| `GROUPMATCH(FESTIVAL(), "萬聖節", …)` 字符串候选 | 2 | 特判成 `festivalIn` | ✅ 正确 |
| **`GROUPMATCH(1, TEQUIP:CHARA:新妻PLAY)`** 主语是字面 1、候选是标志 | **13** | 取 `g=1` → 变成「variant==1」 | ❌ **错** |
| **`GROUPMATCH(DAY:2, 2, 3)`** 主语是字段、2 个数字候选 | **1** | 取 `g=3` → 变成「variant==3」 | ❌ **错** |
| **`GROUPMATCH(1, TEQUIP:CHARA:縄, TEQUIP:CHARA:拘束)`** | **1** | 取 `g=1` | ❌ **错** |
| **`GROUPMATCH(CFLAG:51:差し替え適用, 0, 2)`** 2 个数字候选 | **1** | 取 `g=2` | ❌ **错** |

根因在 `build-special-outfit.ts` 的 `call()`：

```ts
case "GROUPMATCH":
  return nums.length ? { k: "variantGroup", g: nums[nums.length - 1]! } : this.unsupported("GROUPMATCH");
```

**无条件取最后一个数字参数**，既不检查主语是什么、也不检查候选个数。

**受影响的角色与规则数**（这些角色的规则都可能受影响，是上限）：

| 角色 | 规则数 | 误译的调用 |
|---|---|---|
| 43 華扇 | 66 | `GROUPMATCH(1, 縄, 拘束)` ×1、`(1, 新妻PLAY)` ×2 |
| 140 龍 | 40 | `GROUPMATCH(1, 縄, 拘束)`、`(1, 新妻PLAY)` |
| 15 咲夜 | 38 | `GROUPMATCH(1, 新妻PLAY)` ×2 |
| 102 神綺 | 31 | `GROUPMATCH(1, 新妻PLAY)` |
| 59 小悪魔 | 17 | `GROUPMATCH(1, 新妻PLAY)` |
| 134 美宵 | 12 | `GROUPMATCH(1, 新妻PLAY)`、`(DAY:2,2,3)` |
| 54 白蓮 | 11 | `GROUPMATCH(1, 新妻PLAY)` ×2 |
| 119 ネムノ | 8 | `GROUPMATCH(1, 新妻PLAY)` |
| 52 鈴仙 | 3 | `GROUPMATCH(CFLAG:51:差し替え適用,0,2)` |
| **合计** | **226** | **15 处** |

**错的方向分析**：`GROUPMATCH(1, TEQUIP:新妻PLAY)` 被译成 `ctx.variant === 1`。当玩家选了 1 号替换包时它为 true —— **恰好蒙对**；但玩家选 0 号包时为 false，而上游会看 `TEQUIP:新妻PLAY` 标志。**所以是「有时对有时错」**，比恒假更危险：它会在某些状态下放行原本该拦住的分支。

**正确修法**（需要 3 个新节点，不是改一行）：

```ts
// 形态 1：主语字段 + 多个数字候选 → {k:"variantIn", ids:[0,2]}
// 形态 2：主语 DAY:n + 多个数字候选 → {k:"dayIn", n, lo, hi}（已有，复用）
// 形态 3：主语字面 1 + 标志候选    → any(标志) 展开成 or(tequipTruthy, tequipTruthy, …)
```

形态 3 里的标志候选是 `TEQUIP:CHARA:<名>`，可以用已有的 `tequipTruthy` 展开，**不需要新节点**。形态 1 需要新的 `variantIn{ids}`。

**候选名的数据我已核实存在**（我一度怀疑键表校验漏了它们，实测是多虑）：

| 名字 | 生成键表 | 上游 `AutoConst_Tequip.ERH` | `settlement.ts` 的 `TEQUIP_ID` |
|---|---|---|---|
| `新妻PLAY` | 33 | 33 | 33 |
| `縄` | 19 | 19 | 19 |
| `拘束` | 25 | 25 | 25 |

三张表一致。顺带记一个上游别名：`新妻PLAY` 与 `新妻プレイ` **都是 33**（同一套装的日文/中文别名，和 EQUIP 槽位那边的别名机制一样）。

**建议**：形态 3（13 处，7 个角色）优先 —— 只需展开成 `or`，改动最小，数据已就位。

#### ⚠️ 另一处 `CAN_半脱` 恒 0，导致 `IS_半脱` 宽分支 ≡ 窄分支

`魔改内容/qol/qol_脱衣.ERB:5-25`：

```
@CAN_半脱(ARG = -1)
IF ARG == -1
	SIF !TARGET
		RETURNF 0
	ARG = TARGET
ENDIF

SIF TEQUIP:ARG:上衣脱衣完毕 == 1 || TEQUIP:ARG:上半身裸露状態 == 1 || EQUIP:ARG:0 == 0
	RETURNF 0
...
```

⚠️ **`EQUIP:ARG:0` 恒为 0** —— 我核对了 `CSV/Equip.csv`，装备槽位是 **1..22**，**没有 0 号槽**。所以 `EQUIP:ARG:0 == 0` **恒真** → 这个 SIF 永远成立 → **`CAN_半脱` 恒返回 0**。

于是 `IS_半脱(ARG, ARG:1)` 的**宽分支**（`:35-48`）：

```
SIF TEQUIP:ARG:上半身裸露状態 → RETURNF 1    ← 可达
SIF !CAN_半脱(ARG)           → RETURNF 0    ← CAN_半脱 恒 0，所以 !0 = 恒真 → 永远走这里
SIF CFLAG:ARG:诶嘿嘿          → RETURNF 1    ← 不可达
SIF GROUPMATCH(PREVCOM,...)   → RETURNF 1    ← 不可达
```

**结论：`IS_半脱(ARG, ARG:1)` 的宽窄两个分支，上游语义完全相同**，都等于 `TEQUIP:ARG:上半身裸露状態`。**一行搞定，不用管 `ARG:1`。**

这同时是 §6 上游 bug 保留清单的第 9 条：**如果有人"顺手修好" `EQUIP:ARG:0`（比如改成某个真实槽位或加个全空判断），`IS_半脱` 宽分支就会通过 `诶嘿嘿`/`PREVCOM` 返回 1 → 换一批立绘。**

---

### 3.3 非确定性，不该实现（2 类 / 5 处）

| 类别 | 处数 | 上游源码 | 决定 |
|---|---|---|---|
| `未知 SELECTCASE 主体 "RAND:3"` | 3 | `Chara_data_162_チミ.ERB:177-181`：`SELECTCASE RAND:3 / CASE 2 → _比基尼 / CASE 1 → _内衣` | **保持 fail-closed**。`RAND` 是伪随机变量，确定化移植必须自己选一个值 —— 那就是猜。少图 ✅ |
| `未知字段 RAND:4` | 2 | `Chara_data_42_はたて.ERB:209`：`GROUPMATCH(FESTIVAL(),…) \|\| !RAND:4` | 同上 |

**注意**：这两处上游本来就每次运行结果不同，玩家看到的立绘是随机的。我们给 `false` 意味着「泳装时不随机换内衣/比基尼」—— 表现稳定但不随机。**这是刻意的选择，要写进文档。**

### 3.3b 依赖环境状态查询（5 类 / 4 处 + 未来更多）

| 类别 | 处数 | 上游 | 缺什么 |
|---|---|---|---|
| `未知函数 CHK_DATENOW()` | 2 | `Chara_data_58_美鈴.ERB:166` | 约会事件状态机（`CFLAG:约会中` 当天的 MAPID 比对） |
| `未知函数 K63_HOOD()` | 2 | `Chara_data_63_影狼.ERB:280` | 角色专属函数（影狼的兜帽） |
| `未知函数 SPIRIT_马尾判定_64()` | 1 | `Chara_data_64_勇儀.ERB:177` | 角色专属 + SPIRIT 运行期图层合成系统 |
| `未知函数 GET_TARGETNUM()` | 1 | `Chara_data_76_小町.ERB:199` | 场景参演者计数（`GET_TARGETNUM`） |
| `未知标识符 PREVCOM` | 1 | `Chara_data_70_小鈴.ERB:178`：`PREVCOM == 480` | ⚠️ **状态已存在**，见下 |

**`PREVCOM` 是「差一个 IR 节点」不是「缺字段」**（我核实过）：

```
modernization/runtime/state/tflag.ts:164   prevCom?: number;
modernization/runtime/state/tflag.ts:182   const previousCommandNo = state.turnContext?.prevCom;
modernization/runtime/state/game-state.ts:981  previousCommandNo?: number;
```

`state.turnContext?.prevCom` 直接可读。加一个 `prevComEq{n}` 节点 + 一行 `ctx` 填充即可。**1 处规则，不值得单独立项，做第 0 批时顺手带上。**

**建议**：这 5 类都是 1-2 处的零散函数。**优先级低于 §3.1**，因为：
- 它们影响 0.3% 的规则
- 角色专属函数（`K63_HOOD`、`SPIRIT_马尾判定_64`）本质是**角色特例**，硬编码进通用判定层是污染。正确做法是给它们建「角色专属覆盖表」，不是改求值器。

---

### 3.3b.1 这 5 个函数的逐字定义（全部已核实）

#### `GET_TARGETNUM()` — `COMMON.ERB:430-434`

```
;関数名:GET_TARGETNUM
;同室中のTARGETの数を返す
@GET_TARGETNUM()
#FUNCTION
RETURNF MAX(0, FINDELEMENT(TARGET, 0) - 1)
```

**语义**：同房间的 TARGET 数量（`FINDELEMENT(TARGET, 0)` 返回数组长度，减 1 去掉 0 号空位）。**不是"当前选中目标"**。

现代能不能做：取决于 GameState 有没有「房间参演者数组」。`Chara_data_76_小町.ERB:199` 的用法是 `... && GET_TARGETNUM() == 1`（房里只有一个人）。**先查现代有没有房间成员列表再决定**。

#### `CHK_DATENOW(ARG)` — `MOVEMENTS/物件関連/COMMON2.ERB:7-19`

```
;-----------------------------------------------------------
;约会中かどうか判定する関数
;現在はCFLAG:约会中が現在位置のMAPIDとして使われている為、约会中の判定が別途必要になった
;ARG      CFLAG:X:约会中（MAPID)
;RETURNF  0=约会してない,1=约会してる
;-----------------------------------------------------------
@CHK_DATENOW(ARG)
#FUNCTION
#LOCALSIZE 1
#LOCALSSIZE 1
;#DIM MAPID_DATE
;SIF GMF_GETBIT("幻想乡大地图")
;	RETURNF GMF_CHK_DATENOW(ARG)
IF ARG == MAIN_MAP
	RETURNF 0
ELSE
	RETURNF 1
ENDIF
```

**语义极简**：就是 `ARG != MAIN_MAP`。`ARG` 是 `CFLAG:X:约会中`，注释明说它存的是 **MAPID**（不是 place id），所以 `ARG == MAIN_MAP` 是 MAPID 比 MAPID，**没有 bug**。

**现代可做**：`settlement.ts:84` 有 `CFLAG_ID.约会中 = 12`，注释写「0 = MAIN_MAP / not on a date」。`MAIN_MAP` 是 `#DIM SAVEDATA MAIN_MAP`（`DIM.ERH:245`），**不是常量**、是存档变量（我在 `SYSTEM.ERB`/`TITLE.ERB`/`DIM.ERH` 里没找到赋值处，默认应为 0）。

若确认 `MAIN_MAP` 恒为 0，实现就是一行：`dateNow = (cflag[12] ?? 0) !== 0`。**动手前先确认 `MAIN_MAP` 的取值来源。**

⚠️ 这条与用户正在并行开发的**约会流程**直接相关（`modernization/runtime/world/date-event.ts`），改动前要确认不会与那边冲突。

#### `IS_半脱(ARG, ARG:1)` — `魔改内容/qol/qol_脱衣.ERB:27-49`

```
@IS_半脱(ARG,ARG:1)
#LOCALSIZE 1
#LOCALSSIZE 1
#FUNCTION

IF !ARG:1
	;狭义判定，就是执行了着衣Play之后变成半脱状态
	RETURNF TEQUIP:ARG:上半身裸露状態
ELSE
	;广义判定，用于不严格的，服装-立绘关联判定
	SIF TEQUIP:ARG:上半身裸露状態
		RETURNF 1
	;接下来应该是讨论性爱、胸爱抚和私处爱抚相关指令会导致衣物敞开，暂时简化讨论了，...TODO
	SIF !CAN_半脱(ARG)
		RETURNF 0
	;诶嘿嘿时半脱
	SIF CFLAG:ARG:诶嘿嘿
		RETURNF 1
	;性骚扰时弄乱衣服
	SIF (GROUPMATCH(PREVCOM,313,314,315,316) && TFLAG:103 == ARG) || (GROUPMATCH(SELECTCOM,313,314,315,316) && TFLAG:104 == ARG)
		RETURNF 1
ENDIF
RETURNF 0
```

**两个分支难度差别很大**：

| `ARG:1` | 语义 | 依赖 | 可实现性 |
|---|---|---|---|
| **0（窄）** | `TEQUIP:上半身裸露状態` | 只有 `TEQUIP_ID.上半身裸露状態 = 3`（**已核实存在**） | ✅ **一行** |
| **1（宽）** | 上半裸露 / `CAN_半脱` / `CFLAG:诶嘿嘿` / `PREVCOM`+`TFLAG:103` / `SELECTCOM`+`TFLAG:104` | `CAN_半脱` 未查 | 部分 |

**注意这里还有一处 4 候选 `GROUPMATCH(PREVCOM,313,314,315,316)`** —— 进一步证明多候选是上游真实写法（虽然在特殊服装函数外，不影响我的 IR）。

特殊服装里的调用点（我核实过 `Chara_data_76_小町.ERB:202` 是 `IS_半脱(CHARA,1)`，即**宽判定**）。**建议只实现窄判定分支**，`ARG:1` 为真时返回 false（少图，安全）。

#### `WORKING(ARG, ARG:1)` — `COMMON.ERB:1013-1027`

```
;関数名:WORKING
;概　要:その角色の仕事時間帯かどうかを返す関数
@WORKING(ARG, ARG:1) ;custom code
#FUNCTION
#LOCALSIZE 1
#LOCALSSIZE 1
IF !SHIRAHU(ARG) && !ARG:1 ;custom code
	RETURNF 0
ELSEIF !BETWEENTIME(TCVAR:ARG:工作開始,TCVAR:ARG:工作結束)
	RETURNF 0
ELSEIF BASE:ARG:工作量 <= 0
	RETURNF 0
ELSEIF CHARA_HOLIDAY(ARG)
	RETURNF 0
ELSE
	RETURNF 1
ENDIF
```

⚠️ **两个参数**（`ARG, ARG:1`），我在 IR 里按 0 元处理了。依赖 4 个东西：`SHIRAHU(ARG)`、`TCVAR:工作開始/工作結束`、`BASE:工作量`、`CHARA_HOLIDAY(ARG)`。

**全部未查**。`BETWEENTIME` 的半开区间语义（§3.7）在这里也会用到。

#### `BATHROOM(ARG)` — `MOVEMENTS/物件関連/PLACE_拠点共通.ERB:289-301`

```
;-----------------------------------------------------------
;なぜか２つあるお風呂関数
;引数ARGが無くても機能する,というかそれでしか使ってない样子
;こっちは拠点内の風呂だけ
;-----------------------------------------------------------
@BATHROOM(ARG)
#FUNCTION
#LOCALSIZE 1
#LOCALSSIZE 1
;幻想乡大地图，GMF调用函数修改MAIN_MAP后获得对应地图返回值
IF GMF_GETBIT("幻想乡大地图") && GMF_METHOD_STACK != "BATHROOM"
	RETURNF GMF_MAP_METHODF(ARG, 1, "BATHROOM", 0, ARG)
ENDIF
SIF !ARG
	ARG = CFLAG:MASTER:現在位置
SIF !IN_HOME(ARG)
	RETURNF 0
RETURNF BATHCHECK(ARG)
```

**剥掉 GMF 那个存档开关分支，它就是 `IN_HOME(master位置) && BATHCHECK(master位置)`。**

```ts
// 现代两个函数都已存在（modernization/runtime/world/location-predicates.ts）
function bathroomOf(state: GameState): boolean {
  const loc = state.master.location;          // 无参调用 → master 位置（见上）
  if (!inHome(loc)) return false;            // :121
  return bathCheck(state, loc);              // :214
}
```

⚠️ **`ctx.bathroom` 绝不能接 `outRoof`**（那是 `OUTROOF`，屋外判定，语义完全不同）。也**不能接 `placeFlagsOf` 直接读 `場所_風呂` 位** —— `BATHCHECK` 还带 `OMANEKIBEYA() && TFLAG:泡風呂` 和 `ODEKAKEMAP_SETTING(ARG,"風呂")` 两条支路（现代把后两条 defer 成 false，注释里已写明）。

**这是剩余缺口里最值钱的一条：46 条规则，包括全部 `_浴袍`（39 个角色）。** 之前它被标成「缺房间表、未查」—— **那是我没查现代代码的错**，现代早就有。

#### `OUTROOF(ARG)` 与房间位域表 —— 现代已移植

我之前在 §11 标「未查，缺房间表」，**也是错的**。实际：

| 上游 | 现代 | 位置 |
|---|---|---|
| `ROOMDATA:(ARG%100) & 場所_屋内/場所_屋根` | `placeFlagsOf(location): bigint` | `location-predicates.ts:90` |
| `@OUTROOF(ARG)` | `outRoof(state, location): number` | `location-predicates.ts:250` |
| `@IN_HOME(ARG)` | `inHome(location)` | `location-predicates.ts:121` |
| `@GET_MAPID(ARG)` = `ARG/100` | `mapIdOfLocation(location)` | `location-predicates.ts:127` |
| `@IN_ROOM(ARG)` | `inRoom(state, location)` | `location-predicates.ts:192` |
| `@BATHCHECK(ARG)` | `bathCheck(state, location)` | `location-predicates.ts:214` |
| `@CHK_DATENOW(ARG)` | `chkDateNow(mapId)` | `location-predicates.ts:137` |

`outRoof` 的三个分支（`場所_屋内`→0 / `場所_屋根`→0 / 否则 1）都已移植；`IS_GAP_GUEST` 和 `ODEKAKEMAP_SETTING` 两条支路 defer 成注释里写明的默认值。

上游那张表是 `#DIM SAVEDATA ROOMDATA, 100`（`DIM.ERH:505`），位常量在 `DIM.ERH:506-535`（`場所_被窝=1p0`、`場所_屋内=1p1`、**`場所_風呂=1p2`**、`場所_屋根=1p27`…），由各地图的 `ROOMSETTING_<n>.ERB` 在运行期填充。现代的 `LOCATION_PLACE_FLAGS` 就是它的生成产物。

#### `WORKING` 依赖的 id —— 已逐个核实

| 名字 | 上游 `AutoConst` | 现代常量表 | 一致 |
|---|---|---|---|
| `CFLAG_衰弱` | 316 | 316 | ✓ |
| `CFLAG_時間停止行動` | 344 | 344 | ✓ |
| `CFLAG_睡眠` | 313 | 313 | ✓ |
| `CFLAG_陪睡中` | 334 | 334 | ✓ |
| `TCVAR_工作開始` | 325 | 325 | ✓ |
| `TCVAR_工作結束` | 326 | 326 | ✓ |
| `TCVAR_烂醉` | 145 | **缺** | ✗ |
| `BASE:工作量` | `CSV/Base.csv:13` | `BASE_ID` 里没这个名 | 需按 13 直接用 |

**除 `TCVAR_烂醉` 外全部齐了。** `SHIRAHU` 少一项就是 fail-closed（`!TCVAR:烂醉` 恒真 = 「没醉」= 安全方向），所以 **`WORKING` 现在可实现**。

#### 角色专属两个

**`K63_HOOD(ARG)`** — `Chara_data_63_影狼.ERB:332-339`：

```
@K63_HOOD(ARG)
#FUNCTION
SIF CFLAG:63:うふふ
	RETURNF 0
;人里にいる、もしくは冬場で屋外
SIF GET_MAPID(CFLAG:63:現在位置) == 2 || (OUTROOF(CFLAG:63:現在位置) && DAY:2 == 4)
	RETURNF 1
RETURNF 0
```

- `うふふ` 与 `诶嘿嘿` **是同一个 CFLAG 317**（`.als` 里的日文别名），已核实
- `GET_MAPID(ARG) = ARG / 100`（`COMMON2.ERB:30`）—— 纯算术
- `OUTROOF(...)` 屋外判定 —— **已查实：现代 `outRoof(state, location)`（`location-predicates.ts:250`）已移植，`ROAD_TO`/`ODEKAKEMAP_SETTING` 两条支路 defer**

**可部分实现**：只做 `GET_MAPID(現在位置) == 2` 这一支（人里），`OUTROOF && 冬` 那支 fail-closed。**少图，安全。**

**`SPIRIT_马尾判定_64`** — `魔改内容/GRAPH系_ImgChara.ERB:395-399`：

```
@SPIRIT_马尾判定_64
#LOCALSIZE 1
#LOCALSSIZE 1
#FUNCTION
RETURNF FLAG:9 % 2
```

**一行。** ⚠️ 但依赖 `FLAG:9` 数字 FLAG —— **正是我 `flag: EMPTY_ARRAY` 那个遗漏**。

**所以：修 `flag`（3-4 行）顺带解锁勇儀的 `_马尾`。** 这是修 `flag` 的第二个理由（第一个是 22 处 `FLAG:n` 规则）。

⚠️ `SPIRIT_*` 是整套**运行期图层合成系统**（`魔改内容/GRAPH系.ERB` + `GRAPH系_ImgChara.ERB`，`SPIRIT_BUILD_BASE_IMAGE` / `SPIRIT_全图索引` / `SPIRIT_颜像生成` / `RM_RESOURCECHECK`）。**`SPIRIT_马尾判定_64` 本身是纯判定，可以单独移植；但整套 SPIRIT 合成层不移植**（与当初判断一致）。

#### `FESTIVAL()`

**没有 `@` 定义** → 是 Emuera 内置函数。返回当天节日名（无节日时返回空串）。

特殊服装里的用法（`Chara_data_29_文.ERB:226`）：`GROUPMATCH(FESTIVAL(),"萬聖節","聖誕節","平安夜","情人節")` —— 4 个**字符串**候选。已在抽取器里特判成 `festivalIn`，**正确**。

现代映射点：`modernization/runtime/world/calendar.ts:146 festivalNow(time)`（代理报的，我未逐行核实）。

#### `睡眠時間(ARG)` / `睡眠時間２(ARG)` — `COMMON.ERB:886-902` / `:908+`

```
@睡眠時間(ARG)
#FUNCTION
SIF ARG == MASTER
	RETURNF CFLAG:MASTER:睡眠
IF CFLAG:ARG:衰弱
	RETURNF 1
ELSE
	;睡眠時間をチェックする
	CALLF 睡眠時間２(ARG)
	IF !BETWEENTIME(CFLAG:ARG:起床時間, CFLAG:ARG:就寝時間 + CFLAG:ARG:清醒劑)
		RETURNF 1
	ELSE
		RETURNF 0
	ENDIF
ENDIF
```

**三个分支，我只实现了第一个的一半**：

| 支 | 语义 | 我现在 | 依赖 |
|---|---|---|---|
| `ARG == MASTER` | `CFLAG:MASTER:睡眠` | ✅ 实现了 | `CFLAG:313` |
| `CFLAG:衰弱` | 恒 1 | ❌ 缺 | `CFLAG:衰弱`（**没查 id**）—— **一行** |
| 其余 | `!BETWEENTIME(起床, 就寝+清醒剤)` | ❌ 缺 | 三个 CFLAG + `BETWEENTIME` 半开区间 |

⚠️ **`CALLF 睡眠時間２(ARG)` 的返回值根本没被使用** —— 下一行只看 `BETWEENTIME`。`睡眠時間２` 是纯副作用（它会 `CFLAG:清醒剤 -= 30` 并 `RESTART` 来修正漂移的作息，`:929-930`）。**又一处上游「调用只为副作用」**，别把它当成判定的一部分。

**建议**：先补 `衰弱` 那一支（一行），`BETWEENTIME` 跨零点那支等 §3.7 修好 `inWrap` 再说。

---

### 3.3c 两个「现在不痛、接下去会痛」的接线陷阱

#### `条件式 token`（`RESULTS = _%\@ A ? X # Y\@%`）—— 类型支持但当前 0 条

IR 的 `OutfitToken` 是 `string | {when, then, otherwise}`，`evalOutfitToken` 也能求值。**但实测 1,287 条规则里条件式 token 是 0 条**（全部是字面量）。

⚠️ **所以这是个潜在陷阱，不是活 bug**：`build-portraits.ts` 的 `buildOutfits` 用

```ts
tokens.add(typeof rule.token === "string" ? rule.token : rule.token.then);
```

当 bundle 的键。**如果将来上游出现条件式 token，`otherwise` 那一支的图会静默缺失** —— 症状是「某个状态下换装图不出来」，没有任何线索。

**修法（将来需要时）**：把它改成

```ts
if (typeof rule.token === "string") tokens.add(rule.token);
else { tokens.add(rule.token.then); tokens.add(rule.token.otherwise); }
```

**建议在 `build-portraits.ts` 里加一条断言**：若 `rule.token` 是对象就 throw，强制处理者显式决定。静默丢一半是这个模式的典型失败方式。

#### ⚠️ `naked` 的口径分歧：渲染路径 vs 换装判定路径

这是**接线时最容易踩的坑**，而且是既有分歧（不是我引入的，但接换装后会叠加）。

| 路径 | 用什么判「裸」 | 口径 |
|---|---|---|
| 渲染层选服装分支 | `describeClothing(chara).naked`（`clothing.ts:267-271`） | **上下衣 + 两种内衣全空**才算裸（严格的「全裸」） |
| 换装判定 | `buildOutfitContext` 的 `checkNudeOf`（`portrait-outfit-context.ts`） | **`CHECK_NUDE`**（`IMAGE.ERB:898-910`） |

**上游 `CHECK_NUDE` 根本不看内衣**：

```
SIF FLAG:立絵種類 && !TEQUIP:上半身着衣状況                          → 1   ;顔絵：只看上半身
SIF !FLAG:立絵種類 && !TEQUIP:上半身着衣状況 && !TEQUIP:下半身着衣状況 → 1   ;立絵：看上半身+下半身
SIF BATHROOM(CFLAG:CHARA:現在位置) && !TFLAG:泡風呂                  → 1
```

**所以「只穿内衣、其它全裸」时两者结论相反**：

| 状态 | 上游 `CHECK_NUDE` | `describeClothing().naked` | 后果 |
|---|---|---|---|
| 立絵 + 只穿内衣 | **true**（服装段=裸） | **false**（服装段=服） | 底图选 `服` 分支、token 按 `裸` 判定 → 拼出上游不存在的组合 |
| 顔絵 + 上半身裸、下半身穿内裤 | **true** | false | 同上 |

**我核实过：现代代码里没有任何 `CHECK_NUDE` 实现**（全仓库 `CHECK_NUDE|checkNude` 只命中我新增的 `portrait-outfit-context.ts` 和测试）。也就是说 `HSessionView` 原本就用 `describeClothing(target)` 选服装分支，**这个偏差在换装之前就存在**；我把同样的口径复制到了 `SceneView`，并让 `portraitWithOutfit` 也吃这个 `naked`。

**处理建议（三选一，必须明确决定）**：

1. **对齐上游（推荐）**：渲染层也改用 `CHECK_NUDE` 口径。即把 `checkNudeOf` 提到共享位置，7 个画点全部用它选 `portraitForClothing` 的分支。**这会改变现有非换装场景的表现**（只穿内衣时从 `服` 图变 `裸` 图），属于「修既有偏差」，要和实机一起验。
2. **保持现状并在换装层补偿**：让 `portraitWithOutfit` 内部**不接收** `naked`，改为自己调 `checkNudeOf` 算服装段，与底图口径解耦。风险是底图和 token 可能取自不同分支。
3. **暂时不动**：只记录，不改。代价是「只穿内衣」这类状态可能画错。

**不要做的事**：不要在 `portraitForOutfitInPack` 里「顺手」用 `describeClothing().naked` 覆盖 `naked` 参数 —— 那会让同一个 token 在不同调用点取到不同分支，且没有任何测试会红。

### 3.4 ⚠️ `BETWEENTIME` 是半开区间 —— 我实现成了闭区间（第三个 P0）

上游 `COMMON.ERB:847-863`：

```
;関数名:BETWEENTIME
;概　要:TIMEがARGからARG:1までの間なのか返す関数
@BETWEENTIME(ARG,ARG:1)
#FUNCTION
#LOCALSIZE 1
#LOCALSSIZE 1
IF ARG < ARG:1
	IF TIME >= ARG && TIME < ARG:1
		RETURNF 1
	ELSE
		RETURNF 0
	ENDIF
ELSE
	IF TIME >= ARG || TIME < ARG:1
		RETURNF 1
	ELSE
		RETURNF 0
	ENDIF
ENDIF
```

**两个关键细节**：

1. **半开区间 `[lo, hi)`** —— `TIME < ARG:1`，右端点**排除**。
2. **分支条件是 `ARG < ARG:1`（严格小于）** —— 所以 `lo === hi` 走 **`ELSE` 分支** → `TIME >= lo || TIME < lo` → **恒真**。

我的实现（`portrait-special-outfit.ts:362-363`）：

```ts
function inWrap(v: number, lo: number, hi: number): boolean {
  return lo <= hi ? v >= lo && v <= hi : v >= lo || v <= hi;   // ← 两处都错
}
```

| 场景 | 上游 | 我的 | 差异 |
|---|---|---|---|
| `lo < hi`，`v == hi` | **false** | true | ❌ 我多算了一个边界 |
| `lo == hi` | **恒 true** | `v === lo` 才 true | ❌ 差得更多 |

**正确实现**：

```ts
function inWrap(v: number, lo: number, hi: number): boolean {
  return lo < hi ? v >= lo && v < hi : v >= lo || v < hi;
}
```

**影响范围**：IR 里 `BETWEENTIME` 出现 1 处（`Chara_data_13_大妖精.ERB:169`）。但 **`BETWEENTIME` 还被 `WORKING` 和 `睡眠時間` 用**，所以修它是为那两条铺路。

⚠️ **注意别和 `INRANGE` 搞混**：`差分画像用関数` 里用的是 `INRANGE(WAKEUPTIME - SLEEPTIME, 120, 840)`，那是**闭区间**（§3.4 末尾的 `inRange` 用 `v <= hi` 是对的）。**两个函数语义不同**：`INRANGE` 闭、`BETWEENTIME` 半开。

### 3.5 已知谓词的完整分支缺口（`unsupported` 之外，但同样让规则失效）

这些**不会**出现在抽取器的 unsupported 报告里（因为 IR 节点已经生成），但运行期值恒为 0/false：

| 谓词 | 已实现 | 缺什么 | 影响 |
|---|---|---|---|
| `checkClo("bra_visible")` | ⚠️ **实现是错的**，见 §3.5 | 只需第二分支的 `SWIMWEAR` | 挡住 `_下着`/`_ノーパン下着`/`_ノーブラ下着` 整族（69 处规则） |
| `currentClothesSet` | 只有第 4 支（= 最终 else，已验证是 `CHECK_CLO.ERB:305`） | 分支 1/2 **现在就能实现**；分支 3 需要衣装セット按名查表 | 大量 `== 62/74/89` |
| `checkNude` | 前两条（依赖 `TEQUIP:0/1`） | 第三条 `BATHROOM(CFLAG:CHARA:現在位置) && !TFLAG:泡風呂`。`TFLAG_ID.泡風呂 = 227` **常量已有**（`tflag.ts:73`），缺的是浴室设施表 | 浴室场景 |
| `sleepingCheck` | 只有 `CFLAG:313 睡眠` | 跨零点区间比较，需要 `就寝時間`/`起床時間`/`清醒剤` 三个 CFLAG | 350 处 IR 引用 |
| `bathroom` | **无，一律 false** | 地点 → 有无浴室的设施表。⚠️ **绝不能接 `location-predicates.ts:214 bathCheck()`** —— 那是 `BATHCHECK`（该地点*有*浴室设施），语义不同 | 46 处 |
| `isHalfUndressed` / `working` | 无 | `IS_半脱` 读 `TEQUIP:上半身裸露状態` + 一组 EQUIP；`WORKING` 读工作状态 | 各 3 处 |
| `flag`（`FLAG:n` 数字） | **无，恒为 `[]`** | ⚠️ **这是一个真遗漏，见下** | 22 处 |

**`flag` 那条是真遗漏**（已核实到行）：

```
modernization/runtime/state/portrait-outfit-context.ts:315    flag: EMPTY_ARRAY,
modernization/runtime/state/game-state.ts:1049                flagStore: Record<number, number>;
```

数据一直在，只是**没接进 `OutfitContext`**。类型上 `OutfitContext.flag` 是 `readonly number[]` 而 `state.flagStore` 是 `Record<number, number>`，需要一次稀疏 map → 数组的转换而不是直接赋值。**3-4 行修复，解锁 22 处规则**（`FLAG:9 % 4 == 0`、`FLAG:70 == 1` 这类）。**建议作为第 0 批第一件事。**

---

### 3.6 ⚠️ `bra_visible` 我实现错了 —— 而且比原先以为的更好补

上游全文（`ERB/fromEN/CHECK_CLO.ERB:13-19`，逐字读过）：

```
CASE "bra_visible"
  RETURNF (!EQUIP:ARG:上半身上着１ && !EQUIP:ARG:上半身上着２ && !EQUIP:ARG:外衣
       && !EQUIP:ARG:着物 && !EQUIP:ARG:ワンピース && !EQUIP:ARG:レオタード && !EQUIP:ARG:ボディースーツ
       && (EQUIP:ARG:上半身下着１ || EQUIP:ARG:上半身下着２))
    || GETMETH_INT(ARG, "衣装セット", CURRENT_CLOTHES_SET(ARG), "SWIMWEAR")
```

**我当前的实现（`portrait-outfit-context.ts` 的 `checkCloOf`）是错的**：

```ts
// 现状（错）
const upperOff = readTequip(chara, TEQUIP_ID.上半身着衣状況) === 0;
return { bra_visible: upperOff };
```

`TEQUIP:上半身着衣状況` 是 `recomputeExposure`（`clothing-write.ts:163`）维护的**暴露度标记**，而上游判的是 **7 个具体 EQUIP 槽位是否为空**。两者不是一回事。

**错的方向是危险的那一侧**：`upperOff` 更容易为 true → 穿衣角色被判成「内衣可见」→ 命中 `_下着` → **给穿别的衣服的角色画内衣立绘**。挡住 69 条规则。

#### 好消息：两个分支都不需要外部数据

第二分支的 `GETMETH_INT(ARG, "衣装セット", <套装id>, "SWIMWEAR")` 读的是 eraTW 的 **METH 类系统**（**不是**角色 CSV —— 我确认过 `CSV/Chara/*.csv` 里没有 `衣装` 段）。它等价于「**这个服装套装自带固有泳衣**」。

我扫了 `ERB/OBJ/CLASS/衣装セット.ERB` 和 `METH_衣装セット.ERB`，**恰好 10 个套装对象有 `CASE "SWIMWEAR"`，值都是 1**：

```
衣装セット24 / 25 / 26 / 27 / 28 / 29 / 30 / 47 / 52 / 53
```

（与 `Chara_data_162_チミ.ERB:174` 的「`CURRENT_CLOTHES_SET == 52 || == 53` → `_比基尼`」互相印证 —— 52/53 确实是泳装。）

**所以第二分支就是一个 10 元素集合判断，不需要任何外部数据。**

#### 正确实现

```ts
/** `ERB/OBJ/CLASS/衣装セット.ERB` 里带 `CASE "SWIMWEAR"` 的 10 个套装。 */
const SWIMWEAR_SET_IDS = new Set([24, 25, 26, 27, 28, 29, 30, 47, 52, 53]);

function checkCloOf(chara: CharaSlot | undefined, clothesSet: number): Record<string, boolean> {
  if (!chara) return {};
  const e = (slot: number): boolean => (chara.state.EQUIP[slot] ?? 0) !== 0;
  // 槽位 id 全部来自 EQUIP_ID_BY_NAME / CSV/Equip.csv（1..22），不要手抄
  const upperBodyBare = !e(17) && !e(16) && !e(18) && !e(14) && !e(13) && !e(9) && !e(10);
  const hasTopUnderwear = e(7) || e(8);
  return {
    bra_visible: (upperBodyBare && hasTopUnderwear) || SWIMWEAR_SET_IDS.has(clothesSet),
  };
}
```

⚠️ `上半身下着１`/`上半身下着２` 这两个名字**不在 IR 的 18 个 equip key 里**（它们只出现在 `CHECK_CLO` 函数体内，抽取器看不到），但**在 `EQUIP_ID_BY_NAME` 的 41 个名字里**。别以为「IR 没用过就可以忽略」。

#### 顺带：另外两个合法 name 暂时不用实现

`belly_visible`（`CHECK_CLO.ERB:8-12`）是同一套槽位检查去掉最后一段，IR 里 **0 次引用**。

`bra_overridden` / `panties_overridden`（`:20-33`）需要 `CFLAG:9128`（现代缺这个常量）。IR 里也 **0 次引用**。不过 `OVERRIDE_UNDERWEAR_TOP` / `OVERRIDE_UNDERWEAR_BOTTOM` **在 `衣装セット.ERB` 里是有实现的**（各 21 处），所以将来要补只差 `CFLAG:9128` 那一个 id。

### 3.7 `CURRENT_CLOTHES_SET` 全文结构（256 行，我逐字读过）

`ERB/fromEN/CHECK_CLO.ERB:50-305`。四个分支：

| 支 | 行号 | 内容 | 可实现性 |
|---|---|---|---|
| 1 | `:52-53` | `IF TCVAR:ARG:EVENT_CLOTHING_SET → RETURNF 它` | ✅ **现在就能做**。`TCVAR_ID_BY_NAME["EVENT_CLOTHING_SET"] = 911` 已在生成键表里 |
| 2 | `:54-55` | `IF INRANGE(CFLAG:ARG:衣装一時変更, 1, 99) → RETURNF 衣装一時変更` | ✅ **现在就能做**。`CFLAG_ID.衣装一時変更 = 656` 已有 |
| 3 | `:57-301` | **245 行**对「衣装セット」表的反向查表 | ⚠️ 需要衣装セット的**按名**查表 + `CFLAG:(600+slot)`（= 609/610） |
| 4 | `:305` | `RETURNF CFLAG:ARG:基本服装セット` | ✅ **已实现**（这就是最终 else，已验证） |

**分支 3 的形态**（每一行都是同一个模式）：

```
IF EQUIP:ARG:ボディースーツ == GETMETH_INT(ARG, "衣装セット", 64, "ボディースーツ")
   || CFLAG:ARG:(600 + EQUIP_ボディースーツ) == GETMETH_INT(ARG, "衣装セット", 64, "ボディースーツ")
   RETURNF 64
```

即「当前这个槽位装的是**哪件衣物件**，反查它属于**哪个套装**」。

**要补的东西**：
1. `衣装セット` 表的**按名**访问。现代有 `modernization/runtime/state/outfit-sets.generated.ts` 的 `OUTFIT_SETS: Record<setId, {名前, 基本套装, pieces}>`，`pieces` 是 `Record<槽位数字, 衣物件id>` —— **但没有「槽位名 → 槽位数字」和「衣物件名 → id」的反查**。需要加两张反查表（都能从 `AutoConst_Equip.ERH` 生成，和现有键表同源）。
2. `CFLAG:609` / `CFLAG:610`（= `600 + 9` / `600 + 10`）。**现代没有这两个常量**（我核实过 `CFLAG_ID` 表）。
3. `[[暗杀者套装]]` / `[[圣诞套]]` / `[[啦啦队制服]]` 等常量名 —— 来自 `CSV/_Rename.csv` 的 `;OBJ` 段（抽取器已经在读这张表）。

**好消息**：分支 3 里有些分支是**硬编码 id**、不查表，例如 `:293-294`：
```
ELSEIF EQUIP:上半身内衣１ == 23 && EQUIP:下半身内衣２ == 36
   RETURNF 47
```
所以补表不是全量的必要条件。但**不补表就直接跳过整个分支 3 是安全的**（`衣装一時変更==100` / `基本服装セット==1000` 是极少数状态）→ 落回分支 4 → 少图 ✅。

**建议**：先做分支 1、2（各 2 行），分支 3 单独立项。

---

## 4. 状态字段缺口

### 4.1 已核实：**IR 引用到的所有 id 都存在**

逐个反查 `modernization/runtime/state/` 下所有常量块的结果：**31/32 存在**。

| 缺失 | 用途 | 是否阻塞 |
|---|---|---|
| `CFLAG:9128` | 上游 `CHECK_CLO` 引用（`FAVORITE_OVERRIDE_UNDERWEAR`） | **不阻塞** —— 它只服务 `bra_overridden`/`panties_overridden`，而这两个合法 name 在 1,287 条 IR 里 **0 次引用** |

**一条更正**：我之前（转述勘察代理）说「`TCVAR_ID` 没有 `EVENT_CLOTHING_SET`」——**错的**。它在生成的键表里：`portrait-outfit-keys.generated.ts` 有 `TCVAR_ID_BY_NAME["EVENT_CLOTHING_SET"] = 911`。代理只查了 `settlement.ts`，而 `TCVAR_ID` 块里确实没有，但生成的键表有。**`currentClothesSet` 第 1 支现在就能实现。**

### 4.2 键名映射：自动生成，不要手写

IR 的变量键是**数字与中日文名混用**：

| 族 | 不同 key 数 | 说明 |
|---|---|---|
| `equip` | 18（16 名字 + 2 数字） | `下半身下着２`/`下半身内衣２` 都是 6；`外搭`/`外衣` 都是 18；`和服`/`着物` 都是 14；`連衣裙`/`ワンピース` 都是 13 |
| `talent` | 7 | `幼児／幼児退行`→150（现代 `TALENT_ID` 里有，我之前说缺是错的） |
| `tequip` | 5 | `SWIMMING`→900、`上半身裸露状態`→3、`上半身着衣状況`→1、`下半身着衣状況`→0 |
| `tcvar` | 4 | `発情`→142、`弾幕勝負結果`→296、`媚薬`→140 |
| `cflag`/`abl`/`tflag` | 8/3/0 | 全是数字 |

**这张表由 `build-special-outfit.ts` 的 `writeKeyModule()` 从 `AutoConst_*.ERH` 自动生成**，输出到 `modernization/runtime/state/portrait-outfit-keys.generated.ts`（4 张表：EQUIP 41 / TEQUIP 108 / TCVAR 303 / TALENT 257 个名字）。

**它对「IR 里出现而表里查不到」的键硬失败** —— 这是故意的。不能退化成 0：`EQUIP:CHARA:上半身着衣１` 被当成槽 0 会去读「装飾品」，让「穿着上衣」恒假，**把穿衣角色画成裸体**。

> **手写别名表是陷阱**：上游同一个槽位的中日文/旧译名有十几种，抄漏一种就是「某个角色少一张图」或「画错一套衣服」。

---

## 5. 完全未移植的系统：EagloV（第三/四套换装机制）

**我核实了，这是此前完全没记录的一块。**

`DISPLAY_COM_IMAGE`（`ERB/口上・メッセージ関連/STAND_COM_IMAGE.ERB`）**不走** `@IMAGE_In_特殊服装`，它有自己的一套：

```
STAND_COM_IMAGE.ERB:11   表示形式 = %GET_BASESTYLE(TARGET, "立絵")%
STAND_COM_IMAGE.ERB:13   TRYCALLFORM SPECIAL_BASE_IMAGE_{TARGET}
STAND_COM_IMAGE.ERB:14   IF STRCOUNT(RESULTS, "EagloV")
STAND_COM_IMAGE.ERB:16     TRYCALLFORM EagloV_Version{TARGET}
STAND_COM_IMAGE.ERB:19     服装 = %EagloV_服装初步判定(TARGET)%
STAND_COM_IMAGE.ERB:21       TRYCALLFORM EagloV_特殊服装%Version%_{TARGET}
STAND_COM_IMAGE.ERB:23         服装 += RESULTS
STAND_COM_IMAGE.ERB:26       TRYCALLFORM EagloV_特殊内衣%Version%_{TARGET}
```

规模（实测）：

| 项 | 数量 |
|---|---|
| `ERB/ステータス表示関連/EagloV/EagloV_ImgChara.ERB` | 100 个函数，35,918 字节 |
| `ERB/ステータス表示関連/EagloV/EagloV_ImgFunc.ERB` | 57 个函数，74,929 字节 |
| `@EagloV_特殊服装_n` | **12 个角色** |
| `@EagloV_特殊内衣_n` | **22 个角色** |

**关键差异（决定它不能和主系统合并）**：

| | `@IMAGE_In_特殊服装`（已移植） | EagloV（未移植） |
|---|---|---|
| 触发路径 | `QOL_IMAGE.ERB:945-950` 名字拼装 | `DISPLAY_COM_IMAGE` → `STAND_COM_IMAGE.ERB` |
| token 形式 | `RESULTS = _セーラー`（**带前导下划线**） | `RESULTS = 白无垢`（**中文，无下划线**） |
| 服装值域 | 裸/服 | 服 / 内衣 / 胸罩 / 胖次 |
| 守卫 | 有 `服装 == ""` 守卫 | 无 |
| 表情状态机 | 有（`@CALC_EXPRESSION_CORE`） | 无 |
| 影响画点 | SceneView / HSessionView 等 9 处 | 只有 COM 图路径 |

**⚠️ token 名字会重叠**：`白无垢`、`兔女郎` 在两套系统里都出现。所以**不能靠 token 名字合并两套系统** —— 必须靠触发路径区分。

**优先级判断**：低。它只影响 COM 图（`InteractionBox`、`HSessionView` 的命令图分支），且是 22-34 个角色的小范围。之前记的「不做 SPIRIT/EagloV 运行时分层合成（已 100% 覆盖、0 可见影响）」这个结论**只对 SPIRIT 成立，对 EagloV 的换装判定不成立** —— 这里要更正。

---

## 6. 必须保留的上游 bug / 反直觉语义

| # | 位置 | 现象 | 修掉的后果 |
|---|---|---|---|
| 1 | `ERB/キャラデータ/差分画像用関数.ERB:51-55` | `NUDITYCHECK` 的「下身衣服」链里 `;裙子` 注释下面是 `ELSEIF EQUIP:13` / `ELSEIF EQUIP:14`，但外层 `ELSE` 已保证 13/14 都为 0 → **死代码**。`EQUIP:15 裙子` 全函数从未被引用 | 穿裙子的裸体角色裸露度变化 → 换一套立绘，与上游不一致 |
| 2 | 同上 `:33-45` | `NUDITYCHECK` 是 **`IF/ELSEIF` 链不是独立求和**：13/14/10 只命中一个（+9/+9/+4），16/17 只命中一个（+5），11/12 只命中一个（+4）。上限 32 = 3+20+9 | 连衣裙+和服 会得 18 而非 9 → 选到完全不同的立绘。**我第一版就写错了。** |
| 3 | `BATHROOM(ARG)` `ERB/MOVEMENTS/物件関連/PLACE_拠点共通.ERB:297-298` | `SIF !ARG; ARG = CFLAG:MASTER:現在位置` —— **无参调用取的是主角位置**。而 `CHECK_NUDE` 内部用的是 `BATHROOM(CFLAG:CHARA:現在位置)`（目标角色） | 同一个概念两处语义不同。照抄成「目标角色位置」会让 46 条判错 |
| 4 | `BATHCHECK` vs `BATHROOM` | 两个不同函数：`BATHCHECK(loc)` = 该地点**有**浴室设施；`BATHROOM()` = 当前**在**浴室。现代 `location-predicates.ts:214` 的 `bathCheck` 是**前者** | 接错函数 46 条全判错。**实测特殊服装函数里 `BATHROOM`×46、`BATHCHECK`×0**，所以抽取器合并两者当前无害，但接运行期时必须按 BATHROOM 语义实现 |
| 5 | `[SKIPSTART]` / `[SKIPEND]` | eraTW 定制引擎的**加载期注释块**。证据两条：①`Emuera_LazyLoadingV3.0_x64.exe` 词法表里 `SKIPSTART · IF_NDEBUG · IF_DEBUG · IF · ELSEIF · ELSE · SKIPEND`（第三方 DLL 无此串）；②作者注释 `TEMP_CHARA_LIST_BY_DT_個別処理.ERB:90`「…**所以排除了这个分支**」紧跟 `[SKIPSTART]` | 当成普通代码会多出 2 条规则（小悪魔的 `_Ｓ`/`_Ｍ`） |
| 6 | `IMAGE.ERB:669-736`、`:931-1072` | **死代码区**（`@GET_BASE_RESOURCE` 在 `:666` 转发 + `:667 RETURN`）。活的「服装组装 + 特殊服装」在 **`QOL_IMAGE.ERB:945-950`** | 按死代码里的行号去改，改了个不执行的地方 |
| 7 | `image-build:500-502` 的 `PREV_立绘選択` | 从不恢复 → 永久污染 CFLAG | 移植时若"顺手修好"会导致行为与上游不同 |
| 8 | 缺图回退 | 是 `%表示形式%_服_通常_NO`（`QOL_IMAGE.ERB:510`），**不是裸体图** | 回退成裸体图会让穿衣角色在缺图时被画成裸体 |
| 9 | `魔改内容/qol/qol_脱衣.ERB:15` 的 `EQUIP:ARG:0 == 0` | 装备槽位是 **1..22**（`CSV/Equip.csv` 核实），**没有 0 号槽** → 该条件恒真 → `CAN_半脱` **恒返回 0** | 修好它会让 `IS_半脱` 宽分支开始通过 `诶嘿嘿`/`PREVCOM` 返回 1 → 换一批立绘。**连带结论：`IS_半脱` 宽窄两分支上游语义相同** |
| 10 | `COMMON.ERB:896` 的 `CALLF 睡眠時間２(ARG)` | 返回值**根本没被使用** —— 下一行只看 `BETWEENTIME`。`睡眠時間２` 是纯副作用（它会 `CFLAG:清醒剤 -= 30` + `RESTART` 修正作息漂移，`:929-930`） | 把它当成判定的一部分会引入上游没有的分支 |

---

## 7. 素材侧：命名形状全表

上游 5 段式 sprite 共 **9,273 条**，分三类：

| 类 | 条数 | 形态 | 状态 |
|---|---|---|---|
| **A1** | 594 | `立絵_服装_表情_号` | ✅ 已接 |
| **A2** | 665 | `顔絵_服装_表情_号` | ✅ 已接 |
| **A3** | 1,433 | `別立ち_服装_表情_号` | ✅ 已接 |
| **A4** | 997 | `別顔_服装_表情_号` | ✅ 已接 |
| **A5** | 919 | `別立ちN_服装_表情_号` | ✅ 已接 |
| **A6** | 747 | `別顔N_服装_表情_号` | ✅ 已接 |
| **B** | （含在 A1/A2 里） | `立絵_体形_表情_号_服装`（服装**在末尾**） | ✅ 已接（`findOutfitStill` 两种拼法都试） |
| **C** | **3,212** | `{id}{包名}_服装_表情占位_表情`，如 `35AS06MARKIV_服_バニーギャル_表情_イキ顔` —— **id 在开头**、第 4 段是字面量 `表情` | ❌ **未接** |
| **MOB 部件** | ~706 | `bodyGraph_V_pussy_…`（232）、`CN15_肌_身体_…`（89）、`CN01_他_装飾_…`（65）等，来自 `MISC/モブ子パーツ関連/`、`MISC/infoThumb/` | ✅ 天然排除（生成器只认 A/B 前缀，不会误取） |

**C 形状的规模**：`As06MARK-IV` 一个索引文件就 3,121 条，是最大的单一来源。接它需要**新增一个「画集」概念**（`{id}AS06MARKIV` 这种不是 `別立ちN` 表示形式，无法映射到 `packs[]`）。

**它的第 5 段大量是姿势叠加图**（`揉胸覆盖`/`膝枕覆盖`），不是普通表情 —— 所以即使接入，也只能取第 5 段命中已知表情名的那部分。**建议优先级低。**

**另一处寻址缺口**：`P####` 地点常量。`INRANGE(CFLAG:CHARA:現在位置, P1001槐安通路, 1059)` 这类（`Chara_data_26_紫.ERB` 等，2 处）。需要一张 `P常量名 → 数字` 表。

---

## 8. 建议的实施顺序

按「改动面小 → 大」「风险低 → 高」排。每项都标了**为什么在这个位置**。

### 第 0 批：修「已实现但错了」+ 纯判定侧，零渲染风险（最高性价比）

| 优先级 | 项 | 文件 | 理由 |
|---|---|---|---|
| **P0** | **`bra_visible` 改成 7 槽位判定** | `portrait-outfit-context.ts` | §0.5-1。现在会画错图 |
| **P0** | **`GROUPMATCH` 多候选 + 标志候选** | `build-special-outfit.ts` + IR + 求值器 | §0.5-2。现在会画错图，影响 9 角色 |
| P1 | `flag` 接进 context | `portrait-outfit-context.ts` | 3-4 行，解锁 22 处，外加 `SPIRIT_马尾判定_64` |
| P1 | **`bathroom` 接 `inHome` + `bathCheck`** | `portrait-outfit-context.ts` | **46 条规则**（含全部 `_浴袍`）。两函数现代都有；**`outRoof` 不要接** |
| P1 | `WORKING` | 同上 | 依赖 id 已核实齐（§3.3b.1），3 条规则 |
| P1 | `IS_半脱` 窄判定分支 | `portrait-outfit-context.ts` | 一行（`TEQUIP:上半身裸露状態` = id 3 已核实） |
| P1 | `K63_HOOD` 的 `GET_MAPID(...) == 2` 支 | `portrait-outfit-context.ts` | `GET_MAPID = arg/100` 纯算术；`OUTROOF` 支 fail-closed |
| P1 | `currentClothesSet` 分支 1、2 | `portrait-outfit-context.ts` | 各 2 行，`TCVAR:911` / `CFLAG:656` 都已核实存在 |
| P1 | `PREVCOM` 节点 | IR + context | `state.turnContext?.prevCom` 已存在，只差节点 |
| P0 | `inWrap` 改半开区间 + `lo < hi` 严格判断 | `portrait-special-outfit.ts:362` | 见 §3.4。2 行，但 `WORKING` / `睡眠時間` 都依赖它 |
| P2 | `SPIRIT_马尾判定_64` | `portrait-outfit-context.ts` | 一行（`FLAG:9 % 2`），依赖上面的 `flag` |
| P2 | `睡眠時間` 的 `CFLAG:衰弱` 支 | 同上 | 一行（需先查 `衰弱` 的 id） |
| P2 | `CHK_DATENOW` | 同上 | 一行，但必须先定死 `MAIN_MAP` 的值（§11） |
| P2 | `-1` 当数字 | `build-special-outfit.ts` `literalValue()` | 一行，解锁 3 处 |
| P2 | 字段==字段（`cflagEqField`/`tflagEqField`） | IR + 抽取器 + 求值器 | 解锁 11 处 |
| P2 | `*ModCmp` 泛化 | 同上 | 解锁 1 处，但避免以后再踩 |
| P2 | `tcvar/tequip/tflag` 关系比较 | 同上 | 解锁 1 处 |

**P0 三项做完，`unsupported` 计数不变（它们本来就不报 unsupported），但画对的图会明显变多。所以别用「unsupported 计数」验收 P0，用 §0.5 / §3.4 的具体断言。**

**P1 里 `flag` + `IS_半脱` + `K63_HOOD` 三项加起来只有 5-6 行代码，但解锁 22 条以上规则，外加勇儀的 `_马尾` 和影狼的 `_フード`，性价比最高。**

### 第 1 批：3 个同构画点

`GameClient:1735` / `GameClient:1841` / `DanmakuBattleScreen:209`。纯加法，无语义争议。

### 第 2 批：夜间结算

`NightSettlementScreen:303`。同时修 `:306` 缺 `dimensionForKind` 的既有 bug。

### 第 3 批：需要先补数据

- `bra_visible` 完整版（需角色 CSV `SWIMWEAR` 字段）→ 解锁 `_下着` 三族
- `bathroom` 设施表 → 解锁 46 处
- `sleepingCheck` 跨零点 → 解锁 350 处 IR 引用
- `currentClothesSet` 第 2/3 支（需移植 `ERB/OBJ/CLASS/衣装セット.ERB`）

### 第 4 批：扩大覆盖

- 形状 C（3,212 张，需新增「画集」概念）
- EagloV 换装（22-34 角色，独立系统）
- `P####` 地点常量表

---

## 9. 本指南**没有**覆盖的（明确边界）

| 项 | 为什么不在范围 |
|---|---|
| 实机验收 | 用户明确排除。需要玩家在 dev/Tauri 里人工确认 |
| `RAND` 的确定化策略 | 需要产品决策（选哪个 case），不是技术问题 |
| 角色专属函数（`K63_HOOD`/`SPIRIT_马尾判定_64`）的架构 | 是「通用判定层 vs 角色特例」的设计问题，需要单独讨论 |
| `MODERNIZATION/scripts/build-portraits.ts` 里外部包（`user-assets/`）的换装支持 | 外部包 JSON schema 目前没有 `outfits` 字段。要不要支持是产品决策 |
| 序列化 / 存档 | 换装 token 是**每帧从状态算出来的**，没有持久化需求。已确认 `game-state-store.ts` 只有 `togglePortraitKindAction` / `setPortraitVariantAction` 两个写 action，换装不写状态 |

---

## 10. 验证方法（每批改完都要跑）

```powershell
cd web
# 1. 三处类型检查（scripts 是本轮新建的，之前没被覆盖过）
node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json
node node_modules/typescript/bin/tsc --noEmit -p tsconfig.scripts.json
node node_modules/typescript/bin/tsc --noEmit -p tsconfig.node.json

# 2. 重跑两个生成器（顺序不能反：build-portraits 依赖 special-outfit.json）
node node_modules/tsx/dist/cli.mjs ../modernization/scripts/build-special-outfit.ts
node node_modules/tsx/dist/cli.mjs ../modernization/scripts/build-portraits.ts

# 3. 相关测试
node node_modules/vitest/vitest.mjs run `
  app/game/portrait-special-outfit.test.ts `
  app/game/portrait-outfit-lookup.test.ts `
  app/game/portrait-special-outfit-runtime.test.ts `
  ../modernization/tests/unit/world/portrait-roster-integrity.test.ts
```

**基线**：上述 4 个文件 2026-10-05 全绿（18 + 12 + 16 + 18 = 64 tests）。
全量 `app/game/` 是 848 tests / 3 挂，那 3 条是 `ai-chat-command.test.tsx` 的**既有红**（约会并行改动带进来的，与本功能无关）。

⚠️ **`build-portraits` 缺 `special-outfit.json` 会硬失败**（`--no-outfits` 是显式逃生口）。这是故意的：静默降级会导致「换装图无声消失」，症状是「兔女郎不见了」且无线索。

---

## 11. 本指南里哪些结论是我实测的、哪些是转述的

按上一轮复盘的教训，这一节明确标出证据等级。**「实测」= 我自己跑命令/读源码看到的；「转述」= 来自子代理，我复核过关键项。**

| 结论 | 证据等级 | 怎么来的 |
|---|---|---|
| 9 个静态立绘画点 / 6 个 MobPortrait | **实测** | 自己 grep `<SpriteCrop` / `<MobPortrait` 全仓库，计数与代理一致 |
| 5 个未接文件**全部没有** `portraitForClothing`/`describeClothing`；`InteractionBox` 连 `dimensionForKind` 都没有 | **实测** | 自己逐文件 grep 计数（0/0/0/0/0） |
| 7 个未接点的建议插入行号 | **实测** | 自己逐个读了 `GameClient:1724-1746`、`GameClient:1836-1848`、`DanmakuBattleScreen:203-212`、`NightSettlementScreen:297-312`、`InteractionBox:238-250`、`PortraitVariantPicker:61-86`、`HSessionView:65-96`。**与代理给的行号完全一致** |
| 状态 id 31/32 存在 | **实测** | 自己写的反查脚本扫 `state/` 全部常量块 |
| 命名形状分类与计数 | **实测** | 自己扫全部 XML 的 5 段式 sprite，按前缀分类 |
| `bra_visible` 上游定义 + 我实现错了 | **实测** | 自己逐字读 `CHECK_CLO.ERB:13-19` |
| `CURRENT_CLOTHES_SET` 四分支结构 | **实测** | 自己读完 `CHECK_CLO.ERB:50-305`（256 行） |
| `GROUPMATCH` 15 处误译 | **实测** | 自己写脚本全量统计 70 次调用并按形态分类 |
| `BETWEENTIME` 半开区间 + 我实现成闭区间 | **实测** | 自己逐字读 `COMMON.ERB:847-863` 并对照 `portrait-special-outfit.ts:362` |
| `GET_TARGETNUM` / `CHK_DATENOW` / `IS_半脱` / `WORKING` / `SPIRIT_马尾判定_64` / `K63_HOOD` 的定义 | **实测** | 自己逐字读了 `COMMON.ERB:430`、`:1013`、`魔改内容/qol/qol_脱衣.ERB:27`、`魔改内容/GRAPH系_ImgChara.ERB:395`、`Chara_data_63_影狼.ERB:332`、`MOVEMENTS/物件関連/COMMON2.ERB:7` |
| 13 类 unsupported 的源码位置 | **实测** | 自己打印每处的上游上下文 |
| NUDITYCHECK 是 ELSEIF 链 + 死代码 | **实测** | 自己逐字读 `差分画像用関数.ERB:1-59` |
| `PREVCOM` 状态已存在 | **实测** | 自己 grep 到 `tflag.ts:182` |
| `flag: EMPTY_ARRAY` 是遗漏 | **实测** | 自己 grep `portrait-outfit-context.ts:315` vs `game-state.ts:1049` |
| EagloV 第四套系统规模 | **实测** | 自己数 `EagloV/*.ERB` 的函数与 `@EagloV_特殊服装/内衣` |
| `SPIRIT` 是运行期图层合成系统 | **实测** | 自己读 `魔改内容/GRAPH系.ERB:6-105` 与 `GRAPH系_ImgChara.ERB` |
| `[SKIPSTART]` 语义 | **实测**（二进制 + 作者注释双证据） | 自己扫 exe 词法表 + 读作者注释 |
| `INRANGE` 参数顺序 | **实测** | 自己读 `COMMON.ERB:3961` 的 `MIN/MAX(ARG:1, ARG:2)` 包装 |
| `-1` 被吞成标识符 | **实测** | 自己复刻分词器逐 token 打印 |
| `BATHROOM` vs `BATHCHECK` 比例 46:0 | **实测** | 自己统计特殊服装函数里的出现次数 |
| `festivalNow(time)` 是现代映射点 | **转述**（代理报 `world/calendar.ts:146`，我没逐行核实） | 需要时自查 |
| `MAIN_MAP` 是「当前主地图 id」，0 是有效值 | **实测** | `MAP_MANAGE.ERB:39` 开局设为 0；`SHOP_住環境設定.ERB:64` 视 0 为默认；`TEST.ERB:1207-1212` 循环 0..11。**不是「未设置」哨兵** |
| `SHIRAHU` / `CHARA_HOLIDAY` / `OUTROOF` / `CAN_半脱` 的定义 | **实测** | 逐字读了 `COMMON.ERB:827-841`、`JOB_仕事内容.ERB:9-21`、`PLACE_拠点共通.ERB:105-135`、`qol_脱衣.ERB:5-25` |
| `CAN_半脱` 恒返回 0（`EQUIP:0` 不存在） | **实测** | 逐条核对 `CSV/Equip.csv` 确认槽位是 1..22 |
| `bra_visible` 第二分支 = 10 个套装 id 的集合 | **实测** | 扫 `ERB/OBJ/CLASS/衣装セット.ERB` + `METH_衣装セット.ERB` 的 `CASE "SWIMWEAR"`，得 `{24,25,26,27,28,29,30,47,52,53}` |
| `GET_TARGETNUM` 的现代对应物 | **实测** | `modernization/runtime/scene/presence.ts:43 presentNpcs(state, location)`，其文档明写是为上游 `FOR LOCAL,1,GET_TARGETNUM()+1` 建的 |
| `OUTROOF` / 房间位域表 | **实测 —— 我先前标「未查」是错的** | 现代已有 `outRoof`(`location-predicates.ts:250`) + `placeFlagsOf`(`:90`) + `inHome`(`:121`) + `mapIdOfLocation`(`:127`) + `inRoom`(`:192`)。上游表 = `DIM.ERH:505 #DIM SAVEDATA ROOMDATA, 100`，位常量 `DIM.ERH:506-535` |
| `BATHROOM` 的现代对应物 | **实测** | `= inHome(master.location) && bathCheck(state, master.location)`，两函数都在 `location-predicates.ts`。**46 条规则** |
| `CHK_DATENOW` 的现代对应物 | **实测** | `chkDateNow(mapId)` 已存在于 `location-predicates.ts:137`，注释直接引用 `COMMON2.ERB:7`；同文件 `:64 MAIN_MAP_ID = 0` |
| `WORKING` 依赖的 8 个 id | **实测** | `CFLAG_衰弱`=316、`CFLAG_時間停止行動`=344、`TCVAR_工作開始`=325、`TCVAR_工作結束`=326 —— **上游 AutoConst 与现代常量表逐项一致**；仅 `TCVAR_烂醉`=145 现代缺（fail-closed 方向安全）。`BASE:工作量` 见 `CSV/Base.csv:13` |
| `FLAG:時間停止` 的数字位 | **实测 = 70** | `CSV/FLAG.csv:70` 与 `CSV/FLAG.als:70` 一致；现代 `settlement.ts` 的 `FLAG_ID.時間停止 = 70` 也一致。⚠️ 我上一轮查错了地方（去 `DIM.ERH` 找，那里只有 `喪失_時間停止=1p10` 这种**位掩码**，不是 FLAG 槽位）。**`SHIRAHU` 需要的也只是 `flagStore[70]` —— 和 P1 的 `flag` 遗漏是同一件事** |
| IR 里的条件式 token（`{when,then,otherwise}`） | **实测 = 0 条** | 1,287 条规则全是字面量。但 `build-portraits.ts` 的 `buildOutfits` 只取 `.then` 当 bundle 键，将来出现条件式 token 会**静默丢 `otherwise` 的图**。见 §3.3c |
| `SceneView:407` 的 ASCII 立绘遮罩「自动继承」 | **实测** | 它消费的 `portraitSource` 定义在 `SceneView.tsx:313` = `portraitForExpression(outfitDimension, expression)` —— 确实在已接线的链末端，无需改 |
| `GameClient` 代码片段所需 import | **实测** | `describeClothing(chara: CharaSlot)`（`clothing.ts:265`）；`state.charas[id]` 就是 `CharaSlot`（GameClient:806/873/1078 已这么用）。⚠️ 但 `GameClient.tsx` 目前对 `describeClothing`/`portraitForClothing` 都是 **0 命中**，改前必须先加 import |
| 渲染层 vs 换装层的 `naked` 口径 | **实测不一致** | 渲染层 `describeClothing().naked`（上下衣+两种内衣全空）vs 换装层 `CHECK_NUDE`（**不看内衣**）。**现代没有任何 `CHECK_NUDE` 实现**，是既有偏差。见 §3.3c |
| `bra_overridden` / `panties_overridden` | **实测** | `OVERRIDE_UNDERWEAR_*` 在 `衣装セット.ERB` 里有实现（各 21 处），只差 `CFLAG:9128` |

**§11 的「未查」项已归零。** 原先列在最后的那一项（`FLAG:時間停止` 的数字位）实测是 **70**，两侧一致；而且 `SHIRAHU` 需要的就是 `flagStore[70]` —— 与 P1 的 `flag` 遗漏是同一件事。

另有一项**不是「未查」而是「待决策」**：渲染层与换装层的 `naked` 口径不一致（§3.3c），需要明确选定「对齐上游 / 保持现状 / 只记录」三者之一。

原先列在这里的三项 ——「`OUTROOF` 缺房间表」「`GET_TARGETNUM` 无对应物」「`MAIN_MAP` 默认值未知」—— **经核实全部是错的**：都已经实现或已查实（见上表与 §3.3b.1）。

> **教训：把「我没查」写成「现代没有」，是一个比单纯漏查更具体的错误形态。** 它的危害是让下游以为「这是个大工程、以后再说」，从而把一条 5 行的修复排到最后。

**⚠️ 本轮我又差点栽在同一个坑上**：查 `SWIMWEAR` 时用 PowerShell 的 `Select-String -Path '..\..\**\*.ERB'` 得到「全树只有 1 处」，差点把「第二分支是死代码」写进指南。实际是 **PowerShell 的 `**` 不递归**（今天第三次踩）。换 grep 工具后是 19 处。**凡是要下「不存在」结论的搜索，必须用可靠工具 + 至少两种写法复核。**

---

## 12. 勘察过程中被推翻的假设（防止你重走）

我在这轮勘察里**自己推翻过 4 次**，都记下来：

| 我先以为 | 实际 | 怎么发现的 |
|---|---|---|
| 全角 `／` 不在标识符字符集里，导致 `幼児／幼児退行` 解析失败 | 字符集是否定类 `[^\s<>!(),"%]`，`／` 本来就在 | 复刻分词器打印 token |
| `TCVAR_ID` 没有 `EVENT_CLOTHING_SET` | 在**生成的键表**里有（= 911），只是 `settlement.ts` 里没有 | 扫了 `state/` 全部常量块而非只扫 `settlement.ts` |
| `GROUPMATCH` 全是单候选 | 70 次里 15 处不是 | 不信代理的 4 例抽查，自己全量统计 |
| `settled` 类别里 CFLAG/TEQUIP 全部缺 | 只缺 `CFLAG:9128`，其余 31 个都在 | 逐个反查而不是看总数 |
| IR 里有条件式 token（`then`/`otherwise` 两支） | **0 条** | 写了脚本逐条统计 `typeof rule.token !== "string"` |
| 渲染层和换装层用同一个 `naked` | **口径不同** | `describeClothing().naked` 要四种衣物全空；`CHECK_NUDE` 根本不看内衣 |

**共同点**：四次都是「结论听起来合理 + 只有很窄的证据支撑」。**每一条结论至少要有两个独立来源，或者一次全量统计。**

