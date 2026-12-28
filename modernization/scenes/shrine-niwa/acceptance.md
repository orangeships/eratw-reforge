# P11 博丽神社·庭：两阶段制作与内部验收

## 2026-12-16 户外重绘

当前游戏使用 [共用画稿中的 garden()](../shrine/plates.mjs)，下文保留旧版制作记录。原 300×108 的 HTML 和草图仅存档。新版从庭外池岸向住宅取景，左前景为樱树，石径通往缘侧，木桥两端各有落脚石。保留地点介绍中的晾衣竿和两条白巾。无悬挂灯笼。纯黑底、200×72 个半角字符格，6×10 像素一格。动效为池水反光、布巾随风摆动和花瓣飘落。室外降水覆盖完整画面。减少动态效果时白巾保留在静态图中。

从仓库根目录运行 `node modernization/scripts/build-ascii-scene-art.mjs --only shrine-niwa`，附加 `--check` 可核对生成物。Web 玩家页固定状态复查 390、1024、1280、1440、1920 像素宽度下的晴雨和减少动效，未见横向溢出。未做 Tauri 实机验证。

## 第一阶段：空间草图

- 来源：现有 `scene.json` 的生活后院与白色晾巾、地点环境表的水桶与清扫用具；其余为美术补全，不改变 Runtime、出口或存档。
- 斜看住宅侧立面与缘侧。300×108 网格、参考地平线 43、消失点 (170,42)；左侧住宅，中间晾衣竿，右侧树木，石路由近处进入院内。
- `layout-sketch.svg` / `layout-sketch.md`；净构图可隐藏批注与辅助线。
- 参考[布局草图](layout-sketch.svg)。检查物件位置、剪影和前后遮挡，白巾与树冠保持分离。

## 第二阶段：技能制作与分段检查

使用 `gensokyo-ascii-scene`；读取构图、原语、材质指南，实际渲染技能中的博丽神社参道示例。参考其材质分层、可辨轮廓、近中远疏密、克制动效；庭院采用青蓝、暖木、灰绿与米白。

| 验收段 | 检查与修订 | 证据 |
| --- | --- | --- |
| 构图与示例对照 | 屋檐、障子、缘侧、白巾、水桶与树木沿用草图；不复制参道的鸟居机位 | `stage1-sketch.png`、`example-reference.png` |
| 静态第一轮 | 全景与 2×局部发现纸门、布巾与石板面偏空，随后补材质透光和低强度表面色 | `round1.png`、`round1-detail-2x.png` |
| 静态第二轮 | 全景与 2×局部复查；纸/布纤维稀疏、瓦与木纹沿物体方向，地面有石路、草丛与苔岩，边缘比内部更清楚 | `round2.png`、`round2-detail-2x.png` |
| 动态与最终游戏检查 | 129 个布巾/叶光字符与最多 12 个飘叶；动画有帧变化、关闭后稳定；游戏真实缩放与移动端检查 | `final.png`、`final-detail-2x.png`、`round3-game.png`、`game-mobile-rain.png`、`checks.json` |

以上是内部画面检查；风格是否达到用户期望，以实际预览反馈为准。

## 初版工程检查（下方结构修订已替代初版天气范围）

- 初版使用 221 段遮罩排除建筑；用户反馈指出这是全幅外景，现已改为全幅前景降水，见下方修订。静态图中不画死雨雪。
- 完整 GameClient 固定状态，在实际 dev `localhost:1420` 检查 1440 / 1024 / 390px × 正常 / 减少动态效果 × 晴 / 雨 / 雪 / 冰雹，共 24 组；降水均有像素，无页面异常或横向溢出。固定状态关闭时停、AI，不读写玩家存档。
- 纯 ASCII 可打印范围非法字符 0；重复构建的字符/颜色/标签/遮罩一致；独立预览 390px 无横向溢出。
- 聚焦 `ascii.test.tsx`、`scene-motion.test.tsx`、`SceneView.test.tsx`：3 files / 101 tests passed。
- `tsc --noEmit`、`build-ascii-scene-art --check --only shrine-niwa` 通过；隔离 Vite player 编译通过，806 modules，`publicDir=false`。
- 未运行完整发布构建、Tauri 实机或非 Windows 字体检查。

验收截图由本地留存。

## 编辑与生成

编辑[预览源](background.source.html)后，从仓库根目录运行以下命令。

```powershell
node modernization/scripts/build-ascii-scene-art.mjs --only shrine-niwa
node modernization/scripts/build-ascii-scene-art.mjs --check --only shrine-niwa
```

生成 SVG 与 motion JSON 不手改。游戏导入资源注册表、同源天气遮罩；场景地文和出口保持原记录，未重新生成无关场景包。

## 用户反馈后的结构修订与复查（2026-10-04）

- 修改前截图确认：左侧屋顶越出画幅、端墙不闭合；纸门下沿与缘侧面相交；立柱伸到地板前沿；前两块石板覆盖建筑。
- 修订：完整左山墙/端墙；门框、墙脚、地板、裙板与石基座分层；墙柱止于墙脚、檐柱落在地板前沿；三块石板移到庭中；晾衣竿左柱与檐柱分开。同步 SVG 草图和美术源。
- 坐标复查：全部建筑顶点在画幅内，石板左界 192、建筑右界 186，横向间隔 6 列；石板及其阴影均不与建筑相交。
- 全幅外景：同源天气范围改为 `[[0,0,299,107]]`。这是镜头前方的室外降水，房屋及缘侧前方也可见雨雪。
- 两轮完整截图、2×房屋与石路局部，以及实际 dev1420 游戏缩放截图已检查。1440 / 1024 / 390px × 正常 / 减少动态效果 × 晴 / 雨 / 雪 / 冰雹共 24 组，无页面异常或横向溢出；截图确认房屋前方可见雨。
- 纯 ASCII 非法字符 0，字符/颜色/标签/天气重复生成一致；聚焦 3 files / 101 tests passed，TypeScript 与生成一致性检查通过。
- 修订证据：`ascii-scenes/artifacts-niwa/structure/`：`before-house.png`、`round1.png`、`round1-house-2x.png`、`round2.png`、`round2-house-2x.png`、`round2-stones-2x.png`、`sketch-revised.png`、`game-final.png`、`game-1440-normal-rain.png`、`game-390-reduced-rain.png`、`checks.json`。

- 本轮隔离 Vite player 编译通过（806 modules，publicDir=false）；未进行 Tauri 实机或完整发布验收。
