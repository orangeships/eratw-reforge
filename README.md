# GensoEra · eraTW Reforge

这里是以 eraTW 4.980 为行为基线的 Web / Tauri 协作开发版。`dev` 维护程序、创作工具、数据生成器和回归测试。`main` 保持精简玩家版的发布方式。两个分支的构建输入和分发范围不同，发布前单独核对文件清单。

## 第一次参与开发

推荐 Windows、Node.js 22、pnpm 9.12.3。仓库的包管理入口在 `web/`。以下命令适用于 PowerShell。

```powershell
Set-Location web
pnpm.cmd install --frozen-lockfile
pnpm.cmd run check:ci
```

这组检查适用于没有原版目录、模型密钥或个人存档的环境。它包含仓库文件检查、TypeScript、UI 目录、初始化脚本、核心冒烟测试和离线回归。日常只改一处时可用 `pnpm.cmd run test:focused -- app/game/player-static-kojo-wiring.test.ts`。

## 加载 4.980 并试玩

自备完整的 4.980 游戏目录。把示例路径换成本机目录，仍在 `web/` 运行。

```powershell
pnpm.cmd run setup:dev -- "D:\Games\eraTW 4.980"
pnpm.cmd run build:player
pnpm.cmd run preview
```

按终端显示的地址访问预览。`setup:dev` 首次会在仓库根目录建立一个 Git 忽略的目录链接，目标为你提供的原版。已有 `eratw-sub-modding-main` 目录时直接运行 `pnpm.cmd run setup:dev`。生成器只读取原版。完整口上、旧解释器测试数据、生成报告和 `web/dist/` 留在本机。

已配好 Tauri 2、Rust 和 Windows 编译环境时，可用 `pnpm.cmd run tauri dev` 调试桌面端。口上工作台的开发命令为 `pnpm.cmd run dev:kojo-studio`。完整步骤和常见错误见[环境搭建](docs/GETTING-STARTED.md)。

## 去哪里改

| 工作 | 代码入口 | 说明 |
| --- | --- | --- |
| 规则、结算、时间与移动 | [Runtime](modernization/runtime/) | [架构与调用关系](docs/ARCHITECTURE.md) |
| 数据导入、口上、4.980 对照 | [Importer](modernization/importer/) · [Oracle](modernization/oracle/) | [口上与扩展](docs/KOJO.md) |
| 游戏界面与反馈 | [GameClient](web/app/game/GameClient.tsx) | [设计规范](modernization/docs/UI-DESIGN-SYSTEM.md) · [组件索引](modernization/docs/UI-COMPONENT-CATALOG.json) |
| AI、对话与存档 | [AI](web/app/ai/) · [状态适配](web/app/state/) | [AI 与存档边界](docs/AI-AND-SAVES.md) |
| 选任务、提改动、跑测试 | [贡献指南](CONTRIBUTING.md) | [当前工作与验收范围](modernization/docs/DEBUG-BOARD.md) |

## 内容与分发

项目为非官方东方 Project 二次创作，含成人向游戏内容。原版参考来源为 [eraTW 画蛇又添足](https://gitgud.io/era-games-zh/touhou/eratw-sub-modding)。原创程序代码的许可见 [LICENSE](LICENSE)，原作、图片、字体、台词、样本和派生数据的来源说明见 [NOTICE.md](NOTICE.md)。

开发树保留可运行的素材、部分编译结果和测试样本。玩家构建还会生成完整口上分片。公开分享源码或构建产物前请核对素材和文本的分发范围。
