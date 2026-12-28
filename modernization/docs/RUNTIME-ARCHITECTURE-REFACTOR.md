# 4.980 架构重构记录

本轮从五批玩家体验复核之后的工作区取样，与同一份资料上的拆分结果对照。下文的文件行数、依赖数、接口和截图对照以四期拆分集成时点为准。全量回归期间，共享工作区另有商店结账、初见展示和训练结束原因的改动，未计入本轮重构。目标是分开玩家交互、异步展示与确定性规则。4.980 的上游 ERB、CSV 和资源保持原样。这里的前后对照检验现代版行为是否改变，不能据此判断全部 4.980 内容已经迁完。

## 修改位置

| 阶段 | 原有入口 | 拆出的职责 | 保留的边界 |
| --- | --- | --- | --- |
| P0 会话与结算 | [game-state-store.ts](../../web/app/state/game-state-store.ts) | [队列与当前阅读器](../../web/app/state/dialogue-session.ts)、[请求归属与模式切换](../../web/app/state/dialogue-request.ts)、[生成文本转换](../../web/app/state/ai-dialogue-output.ts) | 唯一 Zustand 实例仍管理命令、存读和状态发布。本次提取保留原有 GameStateStore 接口。 |
| P1 状态与时钟 | [settlement.ts](../runtime/state/settlement.ts)、[clothing-write.ts](../runtime/state/clothing-write.ts) | [编号](../runtime/state/settlement-ids.ts)、[运算](../runtime/state/settlement-math.ts)、[恢复与计时](../runtime/state/base-recovery.ts)、[衣物暴露度](../runtime/state/clothing-exposure.ts) | 旧导入路径继续可用。[clock.ts](../runtime/world/clock.ts) 统一执行时间推进与跨日。 |
| P2 静态口上 | [static-router.ts](../runtime/kojo/static-router.ts) | [条件](../runtime/kojo/static/conditions.ts)、[取值](../runtime/kojo/static/expressions.ts)、[作者函数](../runtime/kojo/static/function-registry.ts)、[遍历](../runtime/kojo/static/walk.ts)、[文本](../runtime/kojo/static/render-lines.ts)、[暂存效果](../runtime/kojo/static/stage-effect.ts)、[结果](../runtime/kojo/static/resolution.ts) | Browser 和 KojoCache 仍走同一组入口。[effects.ts](../runtime/kojo/effects.ts) 控制可提交的效果。 |
| P3 玩家界面 | [GameClient.tsx](../../web/app/game/GameClient.tsx) | [命令投影](../../web/app/game/game-command-menu.ts)、[操作区](../../web/app/game/GameCommandSurface.tsx)、[提示与选项](../../web/app/game/GameCommandPrompt.tsx)、[工具](../../web/app/game/GameTools.tsx)、[活动](../../web/app/game/useGameActivities.ts)、[途中遭遇](../../web/app/game/WalkEncounterPanels.tsx)、[事件与邀请](../../web/app/game/GameEventOverlays.tsx) | 保留 GameClientProps、原有组件和 CSS。可用命令与最终执行仍由 Runtime 判定。 |

### P0 的收尾规则

| 请求类型 | 收尾时允许做什么 |
| --- | --- |
| [待结算命令](../../web/app/state/deferred-command-dialogue.ts) | 只发布一次已计算的命令结果。回复通过校验后一起发布正文、选项和状态。无效回复恢复作者文本，切换模式只保留原命令应得结果。 |
| [已结算的选项或附带反应](../../web/app/state/settled-command-dialogue.ts) | 更新所属阅读器，不能再次扣时、扣资源或发奖励。 |
| [自由聊天](../../web/app/state/free-chat-dialogue.ts) | 管理对话请求和已有的校验流程，不持有等待命令结算的锁。 |
| [本地剧情归档](../../web/app/state/offline-hook-dialogue.ts) | 归档结果必须匹配原世界与请求。失败时回退剧情发布，保留仍有效的原命令成本。 |

**复现并修正一处时序问题。** 旧的成功与错误回退路径先清除等待标记，随后发布命令成本。同步订阅者若在两次更新之间关闭 AI，会读到 COM300 执行前的 480 分钟，并使后续状态校验失效。现在首次观察到结束时已经是 490 分钟，最终仍是 490。正常命令的耗时定义没有改动。剧情回复退到后台时，按会话和请求两个编号定位。世界已切换就清理仍属旧请求的等待项，保留前台阅读器和新世界。见[异步提交回归](../../web/app/state/async-commit-guard.test.ts)与[请求归属测试](../../web/app/state/dialogue-request.test.ts)。

原版数值是否启用继续由 [original-effects.ts](../runtime/state/original-effects.ts) 判定。没有更换模型、AI 权限、开关默认值或口上回退资格。存档仍用 [schema 61](../runtime/state/game-state-migration.ts) 和[版本 2 的存档外层](../../web/app/ipc/tauri-bridge.ts)，没有增加持久化字段。新请求登记表只存在于会话内。

### 依赖与维护成本

| 入口 | 行数变化 | 直接引用的本地模块数 |
| --- | ---: | ---: |
| game-state-store.ts | 7,601 → 6,688 | 84 → 88 |
| settlement.ts | 2,780 → 339 | 3 → 5 |
| static-router.ts | 6,451 → 267 | 57 → 9 |
| GameClient.tsx | 2,865 → 1,835 | 80 → 63 |

[依赖回归](../tests/unit/runtime-dependencies.test.ts)检查 `modernization/{runtime,importer,schemas}` 和 `web/app` 的静态值导入与转出。排除测试、夹具、声明文件、文件名含 `.generated.` 的产物、纯类型引用和退役的 kojo-vm。相对路径和 `#kojo-source` 按文件对去重。生产模块从 1,055 个增至 1,087 个，依赖边从 4,849 条增至 5,045 条。原先分别涉及 41、20、2 个文件的三组环均已消除。核心层反向依赖 Web 为 0。该检查不覆盖动态加载、Rust 或性能。

- 世界与天气直接读取编号或恢复函数。两份衣物生成脚本也改用编号模块，重新生成后，444 件衣物和 167 份默认搭配的数据未变。
- 口上效果直接从定义处导入状态克隆，避开汇总导出引入的迁移与委托链。衣物写入和收集共享暴露度计算。
- 状态字段索引已重建。114 项键、编号、生命周期、权威来源、重置方和写入方均与拆分前一致，读取引用随文件移动。
- 仍需重点维护状态仓库。它还负责开局读档、夜间推进、地图转场、命令与剧情编排，直接依赖略有增加。后续宜按业务变更逐项提取，先保留读档与夜间等待的顺序测试。动态 ASK_M 菜单属于单独的机制迁移。

## 核验

全量四分片分别通过 2,654、2,297、3,336、2,799 项，合计 813 个文件 11,086 项通过，0 失败。另有 `app/ai/story-runtime.live.test.ts` 的 3 项在线测试跳过。下文的重点回归和快速回归与全量有重叠。

**共享工作区补验。** 四分片运行期间其他改动陆续写入，分片结果反映各自运行时点。合并后补跑商店、初见、会话和迁移等 12 个文件，585 项通过。字段索引新增了睡眠处理中的 3 处写入和旧档恢复的 1 处读取。检查发现恢复逻辑直接访问起床标记，现用 [getTflag](../runtime/state/tflag.ts) 读取同一份已清洗的存档数据，保留原判断和编号。重新生成并校验索引，另跑 7 个文件 115 项通过，涵盖旧档、训练、时钟标记、界面路由、存档隔离和依赖。再次对照 1,701 组输入仍一致。补验与全量不累加。合并后快照共 1,087 个模块、5,047 条静态值依赖，仍无环或反向依赖。

- 固定时钟与随机种子，对重构前源码快照和当前源码分别打包。离线、仅开启 AI 表现、仅开启 L2、两者同时开启，共 1,701 组序列化结果一致。包含 1 组导出、24 组模拟存档的两次迁移与警告、16 组时钟、4 组命令列表、1,040 组命令结果、256 组衣物组合、360 组口上与下一次随机值。命令结果中 60 组成功、952 组受阻、28 组无操作。
- 重点回归按测试文件取最后一次结果，33 个文件 826 项通过。首次集成发现的错误回退时序已用修复后的会话测试覆盖。快速回归 7 个文件 476 项通过，与重点回归有重叠。类型检查、UI 目录 53 项、状态引用、口上分类、名册、四角色闭环、条件与效果、石子比赛文本校验通过。
- 隔离的 Chromium 使用生产组件和合成数据，按 1440×900、390×844、667×360 测试天之声、打西瓜、日记、夜间结算、EV28、斗虫、宴会请帖。交互断言通过，21 张截图与拆分前的 PNG 字节一致。该夹具未加载完整场景美术，测试角色仅用于检查长列表与选择操作。
- 临时目录内 Vite 玩家构建、复制资源与产物校验通过。Chromium 桌面正常启动，窄屏模拟共享口上首次 503 后重试，均由晨间菜单进入主界面，没有页面错误或外部请求。仍有大块与混合静态、动态导入警告。
- 三适配层的 24 项测试包含在重点回归中。测试使用隔离的模拟状态、本地缓存与模拟模型。没有进入玩家存档、调用在线模型或启动原生 Tauri 与 Android 客户端。

## 日常验证

从 `web/` 运行以下命令能定位会话、依赖、时钟、口上、存档与角色资料等主要回归。运行全量测试可再依次执行 `pnpm.cmd run test:full:shard:1` 至 `pnpm.cmd run test:full:shard:4`。

```powershell
pnpm.cmd run test:focused -- app/state/async-commit-guard.test.ts app/state/dialogue-request.test.ts app/state/game-state-store.test.ts app/ai/game-state-store-ai.test.ts app/ipc/tauri-bridge.test.ts app/ai/memory-archive.test.ts
pnpm.cmd run test:focused -- ../modernization/tests/unit/runtime-dependencies.test.ts ../modernization/tests/unit/state/settlement-modules.test.ts ../modernization/tests/unit/state/game-state-migration.test.ts ../modernization/tests/unit/state/state-field-registry.test.ts
pnpm.cmd run test:focused -- ../modernization/tests/unit/kojo/static-router.test.ts ../modernization/tests/unit/kojo/roster-parity.test.ts app/game/GameClient.test.tsx app/game/GameClient.scene-dialogue.test.tsx
pnpm.cmd exec tsc --noEmit
pnpm.cmd run validate-state-field-usage
pnpm.cmd run validate-ui-catalog
pnpm.cmd run validate-kojo-coverage
pnpm.cmd run validate-kojo-effects
pnpm.cmd test
```
