# 永遠亭入口 ASCII 场景接入

2026-10-04：按用户要求，将之前展示的 `gensokyo-ascii-scene` 技能示例「永远亭 · 满月」接入 `永遠亭:永遠亭入口`（`tikurin-eientei-gate`）。源文件只取示例中的永远亭场景及通用引擎；200×72 格、1200×720px、5:3。满月、竹林、屋顶、暖色障子、人物剪影、池塘倒影和兔子保留原样。

创作源为本目录 `background.source.html`；执行 `node modernization/scripts/build-ascii-scene-art.mjs --only tikurin-eientei-gate` 生成静态／动态 SVG 及 motion JSON。`authored-scene-art.ts` 供 Browser/Tauri 共用；场景介绍、出口与地点元数据不变。

原生动效包含 857 个标记格：171 个灯光闪烁、72 个星光、55 个倒影变化、559 个水纹，以及 14 只萤火虫。萤火虫保留原活动边界 `[16,44,184,70]`、初始采样方式、闪烁阈值、颜色和步速；随机转向改为可重复、有界、无需回放历史的弯曲轨迹。这是展示适配，不消耗游戏 RNG 或修改 GameState。入口对应上游 `P401永遠亭入口`，没有室内标志；镜头使用全幅室外天气遮罩。原图为固定满月夜景，没有新增昼夜美术变体。

已验证：

- 导入与技能原图的字符网格、颜色、标签和光照逐值完全一致；非法 ASCII 0。纯底、灰度、正常显示诊断通过。
- 聚焦 ASCII、动效、SceneView：3 files / 109 tests passed。覆盖登记、萤火虫边界／闪烁／确定性、时停、卸载与天气状态不变。
- Quick 跨层冒烟：7 files / 406 tests passed。
- 全部 8 张字符美术生成一致性通过；定向场景生成前后 bundle 结构完全一致。
- `pnpm.cmd exec tsc --noEmit` 通过；隔离 Vite player 编译 812 modules 通过（跳过 public 复制，非完整发布包）。
- 实际 dev1420 的完整 GameClient 固定状态，1440×900、1024×768、390×844 × 正常／减少动态效果 × 晴／雨／雪／冰雹，共 24 组检查通过；无页面异常或横向溢出。原生动效变化、时停冻结、减少动态效果静态降水、待合室／入口切换均通过。

证据在 `web/.tmp-tools/eientei-20261004/`：`source-checks.json`、`checks.json`、`diagnostics/` 与实际组件截图。浏览器检查使用固定测试状态，没有修改玩家存档；未做 Tauri 实机验收。
