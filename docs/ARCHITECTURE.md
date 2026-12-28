# 从一次玩家操作看代码分工

| 顺序 | 入口 | 责任 |
| --- | --- | --- |
| 1 | [GameClient](../web/app/game/GameClient.tsx) 和 [游戏状态仓库](../web/app/state/game-state-store.ts) | 展示可操作内容，接收输入，协调等待与交互 |
| 2 | [applyIntent](../modernization/runtime/intent/apply-intent.ts) 和 [CommandResolver](../modernization/runtime/command/resolver.ts) | 校验意图、指令条件和当前可执行性，交给已注册的处理器 |
| 3 | [指令与结算](../modernization/runtime/command/) · [时间收尾](../modernization/runtime/intent/finalize-elapsed-action.ts) · [世界](../modernization/runtime/world/) | 按规则写入数值、推进时间并触发事件。移动位置统一通过[房间映射](../modernization/runtime/world/room-id-location.ts)同步 |
| 4 | [口上](../modernization/runtime/kojo/) · [对话会话](../web/app/state/dialogue-session.ts) | 解析可展示台词、条件、选项和允许提交的效果，维护当前交互归属 |
| 5 | [GameState](../modernization/runtime/state/game-state.ts) · [IPC 桥](../web/app/ipc/tauri-bridge.ts) | 保存可序列化结果，隔离浏览器与桌面存储方式 |

这是常用的追踪顺序。部分指令会在执行前后都请求口上，选项可暂停后续结算。修复问题时沿相应事件和会话跟踪，避免在显示组件重算规则、推进时钟或重复写入。

## 按改动定位测试

- 游戏规则、地图、时间和角色状态采用 [Runtime 单元测试](../modernization/tests/unit/)。涉及旧档时同时检查 [game-state-migration.ts](../modernization/runtime/state/game-state-migration.ts)。
- 导入逻辑放在 [importer](../modernization/importer/)，生成器放在 [scripts](../modernization/scripts/)。[Oracle](../modernization/oracle/) 负责与原版数据对照。原版文件保持只读，保留混合编码识别和中文、日文、含空格路径支持。
- [Web 应用](../web/app/) 包含共用的游戏界面、创作工具及平台适配。组件测试与源码放在一起。桌面本地能力在 [Rust 端](../web/src-tauri/src/)。
- AI 的请求、提示和展示在 [web/app/ai](../web/app/ai/)，受约束的状态与校验在 [agent](../modernization/runtime/agent/)、[ai-state](../modernization/runtime/ai-state/) 等模块。参见 [AI 与存档边界](AI-AND-SAVES.md)。

## 调试时优先核对

- 指令明明可见却不能执行时，分别核对显示条件、执行条件和失败原因。
- 台词缺失或串场时，检查[路由结果、来源与会话](KOJO.md)，保留受条件限制的作者内容。
- 页面上的数值与读档后不同，沿状态写入、迁移、存档适配顺序核对。临时变量须按生命周期清理。
- 看起来需要新组件时，先读[设计规范](../modernization/docs/UI-DESIGN-SYSTEM.md)和[组件索引](../modernization/docs/UI-COMPONENT-CATALOG.json)，检查现有弹窗、事件和动效的扩展点。
