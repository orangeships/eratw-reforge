# 口上与扩展

## 从一条台词定位问题

1. 记录角色、口上版本、触发类型、地点、时间、关系条件和玩家刚完成的操作。复现档只在本机使用。
2. 对照本地 4.980 的 `ERB/口上・メッセージ関連`，确认分发函数、版本和条件。用 [kojo-source](../modernization/importer/kojo-source/) 查看源结构，避免用全库搜索命中生成包或同名的其他变体。
3. 在 [Runtime 口上模块](../modernization/runtime/kojo/) 核对来源、条件、返回值、选择和待提交效果。浏览器通过[静态路由](../web/app/game/kojo-router.ts)读取生成的树或[按角色分片](../web/app/game/player-kojo-loader.ts)。桌面开发模式还可以经 [Tauri 适配器](../web/app/game/tauri-kojo-cache.ts)使用本地源及 `KojoCache`。
4. 如果命中后没有正确显示，继续查看[会话所有者](../web/app/state/dialogue-session.ts)和当前交互。途中遭遇、指令与夜间消息有各自的触发时机。避免用共享缓冲覆盖尚未完成的对话。

遇到无法解析的条件、文本或效果，保留诊断并停止该条显示和效果提交。仅真正缺少作者内容的 `not-authored` 路径可以尝试 AI 补充。受条件限制的台词要保留作者的限制。两种适配器使用相同的 `KojoResolution` 契约。

## 修改与验证

- 创建个人内容时，使用工作台或独立的本机 `user-mods/` 目录。原版目录只读。共享扩展时提供独立文件、适用角色与版本、触发条件及可复现的样本，避免打包个人配置、完整工程或存档。
- 调整解析器或路由时，在 `modernization/tests/unit/kojo/`、`modernization/tests/unit/kojo-source/` 或相应 Web 适配器旁增加回归。覆盖未命中、条件拒绝、不支持、选择恢复和跨视图切换中适用的路径。
- 在 `web/` 运行 `pnpm.cmd run setup:dev` 可重建本机完整输入。仅改动分类或名单时使用对应 `build-…` 和 `validate-…` 命令。核对真实上游文件、角色名单和可变版本，避免覆盖手工维护的黄金样本。
- 旧 `modernization/runtime/kojo-vm/` 只用于开发对照和兼容性测试。测试分片位于 `modernization/out/kojo-vm/`。玩家启动与回退路径使用当前静态路由。

## 如何理解验证结果

`validate-kojo-coverage` 和 `validate-kojo-effects` 统计生成树对条件、效果的支持。`modernization/oracle/` 的固定样本验证特定路径。以上结果无法证明每条原版剧情均可触发，玩家界面的呈现与选择恢复仍需相应测试。

可从 `pnpm.cmd run test:focused -- ../modernization/tests/unit/oracle/kojo-4980.test.ts` 开始做本地数据回归。原版执行、新采集和基准更新是单独任务。普通初始化和日常 CI 都不会启动原版程序。
