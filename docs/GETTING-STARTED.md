# 从干净目录开始

下面的命令都在 `web/` 目录执行。Windows PowerShell 用 `pnpm.cmd`，其他终端可改为 `pnpm`。开发检查使用 Node.js 22 和 pnpm 9.12.3，安装依赖时请保留锁文件。

## 只改程序或跑离线测试

```powershell
pnpm.cmd install --frozen-lockfile
pnpm.cmd run check:ci
```

首次安装需要能访问依赖源或已有完整的 pnpm 缓存。检查本身不需要私有模型、游戏存档、原版数据或桌面应用。仓库保留了可离线导入的角色表、口上索引、选版目录、特殊服装规则及固定测试样本。更完整的角色和地图对照测试需要下一节的数据。

## 准备本机原版

1. 准备完整的 eraTW 4.980 工程。应包含 `CSV/Chara`、`ERB/Headers`、个人口上、`resources`、`plugins` 等。初始化读取 `ERB/DIM.ERH` 的版本声明。少数来源校验还会核对原版可执行文件及脚本的摘要。
2. 在以下两种方式中任选一种。路径指向原版根目录，包含空格时保留双引号。
   - 原版放在其他位置时运行 `pnpm.cmd run setup:dev -- "D:\Games\eraTW 4.980"`。
   - 已在仓库根目录准备 `eratw-sub-modding-main` 时运行 `pnpm.cmd run setup:dev`。
3. 等待最后的成功消息。全部生成需要几分钟和额外磁盘空间。修正错误后可重复运行，不必清空目录。

指定外部路径会创建目录链接，Windows 使用 junction。它和原目录指向相同文件，手工改动链接内的文件也会影响原版。请将该路径视作只读。脚本拒绝覆盖已有的不同目标，换原版时先核对链接和目标。生成过程不启动 Emuera，不需要 AI 服务。

| 输出 | 用途 |
| --- | --- |
| `modernization/out/` 和 `modernization/glossary/*.jsonl` | 数据清单、词表、索引、完整口上以及兼容测试分片 |
| `web/app/game/kojo.bundle.json` | 本机完整浏览器口上，打包输入 |
| `modernization/docs/` 下的覆盖率和角色审计 | 本机验证报告，按文件名忽略 |
| 受版本管理的索引、目录、符号表、角色矩阵 | 原版和生成器内容一致时应保持不变。出现差异时先检查原版版本和本地修改 |

## 运行和构建

| 目标 | 命令 | 说明 |
| --- | --- | --- |
| Web 调试 | `pnpm.cmd run dev` | Vite 开发服务使用 1420 端口 |
| 桌面调试 | `pnpm.cmd run tauri dev` | 需 Tauri 2、Rust、Windows C++ 构建工具和 WebView2。开发模式可识别本地原版目录 |
| 口上工作台 | `pnpm.cmd run dev:kojo-studio` | 开启独立 Vite 开发服务，只在可信本机使用 |
| 口上工作台静态构建 | `pnpm.cmd run build:kojo-studio` | 输出 `dist-kojo-studio/`，本地文件接口依赖开发服务 |
| 玩家网页 | `pnpm.cmd run build:player` | 校验、构建并生成玩家初始档和口上分片。完成后运行 `pnpm.cmd run preview` |
| 开发网页 | `pnpm.cmd run build` | 输出完整开发包。与玩家网页共用 `dist/`，后构建的版本会替换前一个 |
| 桌面安装包 | `pnpm.cmd run tauri build` | 调用玩家版构建，再由 Tauri 打包 |

完整口上和安装包仅供本地验证。`preview` 默认仅监听本机。`preview:mobile` 会向局域网开放，请先核对内容。玩家版通过 HTTP 访问，直接打开 `index.html` 可能无法读取分片。

## 常见问题

- 缺少 `kojo.bundle.json` 或覆盖率报告时，先从 `web/` 完整执行 `setup:dev`，检查第一条失败记录。
- 无法找到 `tsx` 或 `fast-xml-parser` 时，确认依赖安装在 `web/`。安装项目根目录以外的全局工具无法替代这里的锁定依赖。
- 缺少本机素材来源时，先使用仓库内已有的生成输入。AI 角色资料重建、外部素材重新导入等专项任务还需各自的原始资料，日常检查无需运行这些脚本。
- 较大测试集合请用[分片命令](../CONTRIBUTING.md)，避免同时运行多个完整打包或测试进程。
