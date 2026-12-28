# AI 与存档边界

## AI 如何接入

| 职责 | 约束 |
| --- | --- |
| L1 对话与表现 | 读取已确定的情境和允许展示的事实。保留原版条件、台词来源和失败回退 |
| L2 角色代理 | 提供受约束的观察、记忆和反应建议。由确定性代码检查是否接受 |
| L3 短事件与长线叙事 | 按已接受的叙事状态组织场景和选项，沿现有运行时接口执行允许的动作 |

AI 连接与呈现在 [web/app/ai](../web/app/ai/)，桌面代理在 [ai_proxy.rs](../web/src-tauri/src/ai_proxy.rs)。命令、时间、关系、物品、奖励等状态由 Runtime 处理。模型输出须先通过校验，禁止直接写入角色数值或存档。

改交互时覆盖模型关闭、缺少配置、超时、拒绝、切换项目和读档后的迟到响应。检查当前会话归属，同一份结算只能提交一次。测试使用本地替身，避免将原文、个人设置或存档发给外部服务。日常 CI 无需模型凭据。

## 存档如何兼容

- [GameState](../modernization/runtime/state/game-state.ts) 保持可序列化。新增持久字段时写明默认值、旧版本缺失值、失效条件和[迁移逻辑](../modernization/runtime/state/game-state-migration.ts)。短期交互状态按原有生命周期处理。
- [Web 与桌面的存储适配](../web/app/ipc/tauri-bridge.ts) 负责槽位和存档封装。[Rust 文件存储](../web/src-tauri/src/game_state.rs) 根据项目键区分档案。浏览器存储按来源隔离，地址或端口不同可能看到不同的存档。相同应用标识下的桌面工作副本可能共用用户数据，切换分支前先备份重要档位。
- 玩家打包通过[生成器](../web/scripts/build-player-seed.mjs)调用正式默认开局，固定时间戳。构建校验对比完整内容，防止把个人记录当作初始档发出。玩家已有档位继续受原安装逻辑保护。
- 回归使用合成或脱敏样本。覆盖创建、旧档导入、往返保存、迁移、已有档保护和损坏输入。示例命令为 `pnpm.cmd run test:focused -- ../modernization/tests/unit/state/game-state-migration.test.ts ../modernization/tests/unit/build/player-seed-save.test.mjs app/ipc/tauri-bridge.test.ts`。
