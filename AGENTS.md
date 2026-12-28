# GensoEra 协作开发约定

先读 [README](README.md)、[贡献指南](CONTRIBUTING.md) 和[架构导航](docs/ARCHITECTURE.md)，检查 Git 状态。保留其他人未完成的工作。按任务查阅相关模块和测试，避免全仓扫描大型输出。

- 以本地 eraTW 4.980 为行为参考。`eratw-sub-modding-main` 可能是外部目录链接，保持只读。来源文件可能混用 UTF-8、CP932 和 GB18030。
- 指令、数值、结算、时间和存档状态由 `modernization/runtime` 负责。UI 只消费已有规则和事件。AI 功能可选，模型不直接写入游戏状态。参见 [AI 与存档](docs/AI-AND-SAVES.md)。
- [口上](docs/KOJO.md) 使用静态树或桌面 KojoCache。未支持的条件、效果和文本安全停止。旧 ERB 执行器仅供对照测试。
- 前端先看[设计规范](modernization/docs/UI-DESIGN-SYSTEM.md)与[组件索引](modernization/docs/UI-COMPONENT-CATALOG.json)。保留单一 GameClient，复用已有场景、动效和对话组件。
- 生成物从相应脚本重建，不手改生成文件。避免引入与任务无关的格式或数据变动。状态形状变更需补迁移及旧档回归。
- 在 `web/` 运行有明确路径的 `pnpm.cmd run test:focused -- <文件>`、`pnpm.cmd run typecheck` 和相关校验。日常 CI 命令为 `pnpm.cmd run check:ci`。发布验证另跑四个全量分片。报告验证范围和实际失败项。
- 禁止把个人档案、真实凭据、原版工程、工具缓存和临时输出放入改动。未经许可勿把敏感数据发给外部模型。
