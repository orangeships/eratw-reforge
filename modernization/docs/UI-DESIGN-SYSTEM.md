# eraTW 玩家端组件与设计规范

适用于 Web/Tauri 游戏界面。按用途检索 [组件索引](UI-COMPONENT-CATALOG.json)。索引覆盖可复用入口、业务界面、事件展示、样式变量以及资源来源。各条目的 `source` 和 `related` 路径相对于仓库根目录，`exports` 是可读取的程序入口，`appliesTo` 标注当前玩家界面。

## 新增或修改界面

1. 先在索引按用途找现有组件、动效、样式变量和立绘／场景资源。读所用组件、同类调用与相应测试。
2. 有现成入口就复用。出现共用需求时优先扩展相应组件的 props 或局部样式。只有现有接口无法容纳独立语义或业务生命周期时，才新建组件。
3. 把主题变化放在 CSS，业务分支和文案交给已有的组件拥有者。新增可复用组件或资源时，同时更新索引和实际调用入口。
4. 从 `web/` 运行 `pnpm.cmd run validate-ui-catalog` 和相关 focused 测试。修改 TypeScript 时运行 `pnpm.cmd exec tsc --noEmit`。实际改变视觉时，检查桌面、窄屏、弹窗打开与减少动效状态。

## 沉浸式界面与排版

Web、Tauri 和玩家构建统一使用沉浸式 ASCII 界面。窄屏、触控和桌面共用同一套组件。在 [基础样式](../../web/app/styles.css)、[主布局](../../web/app/game/immersive.css)、[字符界面](../../web/app/game/ascii/ascii-ui.css)、[场景对话](../../web/app/game/scene-dialogue.css) 与 [响应式样式](../../web/app/game/responsive-ui.css) 中按职责调整。

- 把场景、日志、命令与会话放回现有 [GameClient](../../web/app/game/GameClient.tsx) 槽位。沿用现有动作、事件与数据契约。
- 字符画、字符边框和地图按显示列宽排版。地图格子复用 [cellEmWidth](../../web/app/game/map-cell-width.ts)，ASCII 装饰区域保留网格，正文按容器自然换行。
- 新布局沿用已有响应式作用域和玩家字号偏好。网格与弹性列允许收缩，长角色名、地点名和按钮文案可以换行，前景操作在键盘和触屏上都能触达。portal 到页面根节点的面板也要检查主题与焦点样式。

## 字体、颜色与层级

公共值集中在 [ui-tokens.css](../../web/app/game/ui-tokens.css)。ASCII 模式与响应式字号沿用各自覆盖，新样式引用对应变量。

| 用途 | 优先使用 |
| --- | --- |
| 字体与基础字号 | `--era-mono`、`--era-fs` |
| 页面、面板、前景面板 | `--era-bg`、`--era-panel`、`--era-panel-raised` |
| 分隔、正文、次要信息 | `--era-line`、`--era-line-soft`、`--era-text`、`--era-muted` |
| 焦点／系统、正向值、选中／金钱、既有蓝色强调 | `--era-cyan`、`--era-green`、`--era-gold`、`--era-blue`，按相邻界面的既有语义使用 |

- 取消、危险、可用和选中同时使用文字或控件状态，颜色作辅助。角色台词色沿用当前渲染器与角色调色；地图地形、天气及作画配色留在所属资源。
- 相同语义需要跨界面共享时，增加一个可命名的语义变量。单个场景的美术值或角色表现参数保存在所属资产或描绘模块。

## 对话、文本框和事件

| 需求 | 首选实现 |
| --- | --- |
| 指令口上、剧情正文、自由聊天的完整交互 | [InteractionBox](../../web/app/game/InteractionBox.tsx)，沉浸场景通过 [SceneDialogueOverlay](../../web/app/game/SceneDialogueOverlay.tsx) 挂载 |
| 确定性事件提示、选项和结算 | [EventChoicePanel 与 EventResultLines](../../web/app/game/EventChoicePanel.tsx) |
| 地文与历史 | [SceneAmbientPanel 与 SceneHistoryPanel](../../web/app/game/SceneSidebar.tsx)、[场景文本适配器](../../web/app/game/scene-intro.ts) |
| 移动途中等待、路过提示与主动搭话 | [AutomaticWalkEncounter](../../web/app/game/AutomaticWalkEncounter.tsx) |

私室门前沿用当前场景和移动层的面板，选项交给 EventChoicePanel。只有强开等已公开的检定回执显示骰点和修正，聆听与察觉的隐藏检定只显示实际可知的反馈。长选项列表将离开按钮固定在可滚动列表之外。

门前、生活备忘与邀约使用同一套整行选择样式。普通动作省略耗时，备忘省略倒计时，保留噪声风险、自选菜品和赴约时刻。门前按访问会话启用方向键和 Esc，新的回应排在前面。窄屏使用视口高度，低矮横屏在选项较多时分两列。其他事件默认沿用原有焦点与按键规则。

- 项目已有事件协议 [ObservationEvent](../../modernization/schemas/types.ts) 和 [玩家可见投影](../../web/app/game/player-visible-events.ts)。事件新增展示时按该协议和当前可见性处理。固定房间描述走 `intro`，场景动态文字走 `ambientProse`，口上走所属会话。
- 先让 Runtime 结算并产生事件，界面再根据现有事件和会话显示文字、按钮与反馈。对话、移动、着装与其他权威状态通过已有 Runtime 入口执行。
- 异步文本必须绑定 [DialogueSession](../../web/app/state/dialogue-session.ts) 或所在流程已经拥有的会话身份。发布前检查当前拥有者，识别读档、换场、取消和过期结果。生成文案或 AI 选择经现有校验与确定性结算后，才影响游戏。
- 消息状态用 `role="status"` 等对应语义，选项用真实按钮。保留焦点可见、禁用原因可感知和按键方式可用。对话待选时沿用已有关闭与完成规则。

## 动效

- L1 台词和场景 speech 行可在 text 之前返回可选的 `"performance":{"emotion":"苦恼","beats":[["明明","重读"],["但还是","迟疑"]]}`。枚举见 [dialogue-performance](../schemas/dialogue-performance.ts)。流式和完整回包共用 [speechHints](../../web/app/ai/dialogue-performance.ts)，只保留白名单情绪、最多四个唯一匹配且不重叠的短语与演法。错误标记不影响安全正文。禁止执行模型提供的样式、脚本或时间参数。历史、记忆及玩法结算只消费原有字段。
- 「口上文字演出」默认开启，开启时 [speechScore](../../web/app/game/speech-score.ts) 使用全部演法，每行最多选择四个重点，按原文位置排序。无标记时可用本地词句规则。主对话及侧栏沿用 `useTypewriter` 的补完、字速和减弱动效，留屏与整句气泡不重播逐字过程。

- 角色台词使用 [KojoText](../../web/app/game/KojoText.tsx)。主对话与完成后留屏共用 `DialogueText`，按完整原文识别短促的句首惊叹、括号收尾的小声补充、`『重读』`／`【重读】`、`一块……不对，两块` 一类短语改口。演出保留原字符与人名配色，逐字时只显示已到达的部分。阅读设置可试读或关闭。旁白、玩家发言和历史记录不应用这套演出。

- 文本逐字用 [AsciiEffects](../../web/app/game/ascii/AsciiEffects.tsx) 的 `AsciiText`／`useTypewriter`，用稳定的行 ID 接续流式文本。首字未到时用 `AsciiSpinner`，短流程需跳字提示时用 `AsciiWaveStatus`，数值与字符条用 `AsciiNumber`／`AsciiBar`。
- 先表达文字出现、数值变化或等待，再考虑场景氛围。场景天气和粒子走 [AsciiSceneMotion](../../web/app/game/ascii/AsciiSceneMotion.tsx) 与 [motionProfile](../../web/app/game/ascii/scene-motion.ts)。静态资源没有活动效果时保持静止。
- 纯表现动效提供完整可访问文本，尊重项目减少动效偏好和系统 `prefers-reduced-motion`。可跳过的逐字展示沿用补完入口。游戏效果、选项完成、请求结果与超时由当前业务流程决定。

## 立绘与场景资源

- 角色展示走 [PortraitSprite](../../web/app/game/PortraitSprite.tsx)。用 [classicPortraitForDisplay](../../web/app/game/portrait-display.ts) 取得已选包、着装与表情的裁切。预览、固定头像和指令图等需要指定维度、包号或访问中间结果时用同文件的 resolveClassicPortrait。即使经典图为空也要交给组件判断本机图片、分层立绘和缺图回退。固定头像用 CharacterFace，随机角色用 MobPortrait。
- 玩家在 [PortraitVariantPicker](../../web/app/game/PortraitVariantPicker.tsx) 按角色分别导入静态立绘与颜绘。[本地图库](../../web/app/game/local-portraits.ts) 只在当前应用或浏览器站点的 IndexedDB 保存图片和启用状态。内置包仍由 Runtime 按存档管理。
- 新增或替换内置立绘按 [立绘接入说明](PORTRAIT-OUTFIT-WIRING-GUIDE-2026-10-05.md) 更新来源与清单生成器。场景资产从 [场景登记表](../../web/app/game/ascii/authored-scene-art.ts) 解析，新增资产走现有 scene ID 和生成流程。
- 已生成的 bundle、SVG 和动效数据由源文件与生成器维护。需要改图时定位来源，再重建并核对输出。保持上游 ERB、CSV 与资源为只读。

## 索引维护

`primitive` 是可复用的纯 UI 基元，`component` 是组件入口，`pattern` 是业务或展示流程的既有接入方式，`resource` 是资源清单或入口，`tokens` 是可复用的样式变量。更新时保留稳定 `id`，写清用途与首选接入方式。目录增长时按实际复用入口登记，专属页面内部元素由其业务组件维护。校验命令检查索引字段、重复 ID、资源路径、声明的源码导出和 CSS 变量。
