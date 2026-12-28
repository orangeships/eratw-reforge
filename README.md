# GensoEra · eraTW Reforge

GensoEra 以 [eraTW 4.980](https://gitgud.io/era-games-zh/touhou/eratw-sub-modding) 为行为基准，用 TypeScript 重构游戏规则。Web 客户端和 Windows 桌面端共用同一套运行时与界面代码。

## 代码结构

| 模块 | 职责 |
| --- | --- |
| `modernization/runtime/` | 管理游戏状态，处理指令判定、数值结算、世界调度、口上路由和存档迁移。 |
| `modernization/importer/` | 读取原版 CSV、ERB 和资源索引，提取结构化数据并解析口上脚本。 |
| `web/app/` | 使用 React 和 Zustand 实现界面、交互与状态同步。 |
| `web/src-tauri/` | 使用 Rust 和 Tauri 2 提供桌面端文件访问、存档读写和文件变更监听。 |

AI 模块可按需启用，提供对话、角色记忆和叙事功能。运行时负责校验模型输出、判定规则并更新游戏状态。

## 分支与验证

- [`main`](https://github.com/orangeships/eratw-reforge/tree/main) 维护玩家版发布源码。
- [`dev`](https://github.com/orangeships/eratw-reforge/tree/dev) 维护完整开发源码、数据生成工具、回归测试和技术文档。

本地原版工程仅供读取。项目通过回归测试核对已迁移的规则，并在选定场景下对比 Emuera 与新运行时的执行结果。当前迁移范围和已知限制见[验证记录](https://github.com/orangeships/eratw-reforge/blob/dev/modernization/docs/DEBUG-BOARD.md)。

[环境搭建](https://github.com/orangeships/eratw-reforge/blob/dev/docs/GETTING-STARTED.md) · [架构说明](https://github.com/orangeships/eratw-reforge/blob/dev/docs/ARCHITECTURE.md) · [口上机制](https://github.com/orangeships/eratw-reforge/blob/dev/docs/KOJO.md) · [AI 与存档](https://github.com/orangeships/eratw-reforge/blob/dev/docs/AI-AND-SAVES.md)

## 许可

本项目为非官方东方 Project 二次创作，含成人向内容。原创程序代码采用 [MIT 许可](LICENSE)。原版文本、数据及第三方素材的权利归属见 [NOTICE.md](NOTICE.md)。
