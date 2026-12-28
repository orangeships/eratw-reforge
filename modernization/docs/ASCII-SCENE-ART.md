# 彩色 ASCII 场景资源

## 游戏内场景

游戏的 552 个地点共用 550 幅黑底字符画，每幅为 200 列 × 72 行。人间之里的三间空房使用同一幅画，映射见 [art-aliases.json](../scenes/village/art-aliases.json)。标题和宴会插画单独计数。

[生成器](../scripts/build-ascii-scene-art.mjs)按地点 ID 注册绘制函数。修改构图时从对应区域的 `plates.mjs` 进入。纯美术目录无需创建 `scene.json`，也不会增加地图出口。

| 本批接入范围 | 地点数 | 绘制入口 |
| --- | ---: | --- |
| 命莲寺、灵庙 | 40 | [reiten](../scenes/reiten/plates.mjs) |
| 冥界、彼岸等地及畜生界 | 52 | [meikai](../scenes/meikai/plates.mjs)、[chikushou](../scenes/chikushou/plates.mjs) |
| 月之世界、绵月亭、哆来咪宅、纯狐邸 | 55 | [moon](../scenes/moon/plates.mjs)、[lunar-home](../scenes/lunar-home/plates.mjs) |
| 自宅、旧地点 `lake` 和 `bamboo` | 3 | [home](../scenes/home/plates.mjs)、[fields](../scenes/fields/plates.mjs) |

这些场景共用 [studio.mjs](../scenes/studio.mjs) 控制水纹、流水和蒸汽的运动范围。静帧保留完整笔画。开启动效时，底图让出需要活动的字符，由画布在同一网格绘制。天气跟随运行时的区域判定。手动预览仅切换显示效果，同样遵守各场景的门窗和屋檐遮挡。

## 早期 HTML 源稿示例

| 游戏地点 | 场景 ID | 创作来源 |
| --- | --- | --- |
| 神社:居間 | shrine-ima | 本次认可的博丽神社居间字符画，底色进一步压黑 |
| 神社:参道 | shrine-sando | `sence/ascii-gensokyo-wide.html` 的博丽神社参道静态底图 |
| 神社:庫房 | shrine-storehouse | 认可的 P6 草图与 `ascii-scenes/hakurei-storehouse-hondou.html`；木架、箱笼与窄窗自然光 |
| 神社:庭 | shrine-niwa | P11 生活后院草图与 `ascii-scenes/hakurei-niwa.html`；缘侧、白色晾巾、水桶、石路与近树框景 |
| 神社:走廊 | shrine-roka | P10 草图的沿廊平视；`ascii-scenes/hakurei-roka.html`，左侧推拉门、右侧庭院与廊柱遮挡 |
| 神社:本堂 | shrine-hondou | 认可的 P4 草图与同一 HTML；暖木、朱褐供奉区、冷色纸屏、金色光晕与原生烛火闪烁 |
| 神社:温泉 | shrine-onsen | `ascii-scenes/hakurei-onsen-outdoor.html`；池岸视角外景，亮面岩石、可读树干叶簇、两层远山与三道薄水汽 |
| 神社:鎮守之森 | shrine-forest | `ascii-scenes/chinju-forest-200x72.html`；林间参道、树冠与萤火虫原生动效 |
| 神社:霊夢私室 | shrine-reimu-room | `ascii-scenes/p15-reimu-room-200x72.html`；障子采光、榻榻米、柜橱与叠放被褥，使用室内尘埃效果 |
| 永遠亭:永遠亭入口 | tikurin-eientei-gate | 技能示例「永远亭 · 满月」原图；月光竹林、暖障子、池塘倒影、兔子和萤火虫 |
| 神社:三妖精之家・大廳 | shrine-fairy-hall | P27 独立 200×72 字符场景（`background.source.html` 原创）；树洞内平视——楼梯与拱门、矮桌与三色坐垫、提灯、圆窗枝叶、地面活板门；无环境字形，仅圆窗玻璃显示降水 |
| 神社:桑尼私室 | shrine-sunny-room | P32 独立 200×72 字符场景（`background.source.html` 原创）；门口一点透视——床与床底木箱、书桌（橡果/亮石头/小瓶/风车）、窗与暖色窗帘、彩旗；无环境字形，仅窗玻璃显示降水 |
| 神社:厨房 | shrine-kitchen | 成品图 `ascii-scenes/hakurei-kitchen-200x75.html`（P8 厨房空间草图）；灶台与茶壶、碗架、备菜台、木柜、后墙小窗与竹影，200×75（1200×750px、8:5），使用室内浮尘与窗口天气 |

对仍以 `background.source.html` 为源的场景，生成器在隔离的 Node VM 中只执行场景构建，不启动原 HTML 的动画、天气或页面脚本。同一 ID 注册了绘制函数时以函数为准。

生成器同时支持多边形光区（输出 `<polygon>`）与带字重的字体声明（如 `bold 11px`，保留 `font-weight`）；既有场景的输出逐字节不变。

## 更新与校验

游戏地点使用 `background.svg`、`background.motion.svg` 和 `background.motion.json`。它们由生成器输出，勿手改。加载器不读取 `background.txt`。

仅修改美术时，从 `web/` 执行以下命令，按需替换地点 ID。

```powershell
node ../modernization/scripts/build-ascii-scene-art.mjs --only moon moon-1022-room
pnpm.cmd run validate-ascii-scene-art
```

`--only` 只重绘指定地点。修改地点定义、文本或出口后再按需运行 `build-scenes` 更新场景数据包。

`web/app/game/ascii/authored-scene-art.ts` 通过 Vite 的资源导入将 SVG 加入 Browser/Tauri 构建。ASCII 主屏直接显示该资源，按原比例完整适配背景容器。尚未制作新图的地点保持空白背景；SVG 加载失败同样留空，停用旧 TXT 与图片实时转字符回退，也不再运行 650ms 逐帧解码开场。静态 SVG 不驱动游戏时间、天气、角色或存档状态。

窗口天气现在按各窗口局部范围生成粒子，再逐字裁切至遮罩；小窗有最低可见密度，窗口内粒子透明度为 0.9，减少动态效果时首帧仍显示当前降水。完整 SceneView 在 1440／390px、雨／雪／冰雹与正常／减少动态效果模式下共 24 次检查均有窗口像素。另在实际开发服务器 `localhost:1420` 用完整 GameClient 固定状态检查两地点及未制作新图的境内：天气预览及时切换，旧背景无图像、TXT 或解码动画输出，无页面异常或横向溢出。该检查不修改玩家存档。

## 本次验证

### 窗口天气与博丽神社厨房接入（2026-12-07）

按用户要求给三处场景的窗户留出天气区域，并接入已完成的博丽神社厨房成品图 `ascii-scenes/hakurei-kitchen-200x75.html`（200×75、1200×750px、8:5）。厨房源文件 `modernization/scenes/shrine-kitchen/background.source.html` 由该成品图生成：把页面尾部的 DOM 与渲染代码包进 `mount()`，生成器在 Node VM 中跳过它，浏览器直接打开仍可预览。生成器新增两处兼容：多边形光区输出 `<polygon>`（厨房的光柱与窗光池），带字重的字体声明保留 `font-weight`（厨房 `bold 11px`）；既有 12 个场景输出逐字节不变。

`motionProfile` 三处均登记窗口遮罩：大廳圆窗按椭圆逐行取跨度（中心 158,26、半径 15,9），桑尼私室玻璃 `[148,15,170,37]`（避开被窗帘压住的两列），厨房玻璃 `[102,19,133,32]`；窗棂算在开口内，与其他窗口场景一致。两处妖精场景仍无环境字形（`ambient: "none"`），厨房用项目标准室内浮尘（`ambient: "dust"`）。`AsciiSceneMotion` 的 `idle` 判断改为「无原生动效 + 无环境字形 + 当前无降水」才不申请 rAF，所以晴天时两处妖精场景依旧完全静止。

聚焦 2 files / 75 tests passed；`tsc --noEmit` exit 0；全量 `--check` 13 个场景 verified。实际 dev1420 的完整 GameClient 固定状态：3 个尺寸 × 正常／减少动态 × 3 地点 × 11／6 种天气预览共 138 组，降水只出现在窗口遮罩内、干燥预览零字形、无横向溢出、运行时状态不变；18 组运动／静止证明（两处妖精场景晴天 rAF 0 且画面逐字节相同，降水时画面变化；厨房浮尘持续运动）；三处显示的 SVG 字节 SHA256 与批准值一致；永遠亭入口仍照常动效、`永遠亭:待合室` 无画作不外泄、页面无异常。证据 `web/.tmp-tools/window-weather-20261207/`。小雨与胖次雨这类低强度预览在小窗里可能粒子全部被玻璃边缘裁掉而看不到降水，这是既有窗口场景的通用行为，未改。未做 Tauri 实机或完整发布构建。

### 三妖精之家・大廳 / 桑尼私室接入（2026-12-07）

两处 200×72（1200×720px、5:3）静态场景接入 ASCII 主屏：`authored-scene-art.ts` 注册两处 `background.svg`；`motionProfile` 新增两条 `rainWindows: []` + `ambient: "none"`（联合类型新增 `none`）；`AsciiSceneMotion` 在「无原生动效、无环境字形、无降水遮罩」时不再申请 rAF。不注册任何 motion 层；`scenes.bundle.json` 与两处 `scene.json` 未改，其他场景行为不变。

聚焦 2 files / 73 tests passed；`tsc --noEmit` exit 0；全量 `--check` 12 个场景 verified。实际 dev1420 的完整 GameClient 固定状态：3 个尺寸 × 正常／减少动态效果 × 两地点 × 11／5 种天气预览共 84 组，效果字形 0、无横向溢出、运行时状态不变；12 组静止证明（间隔 600ms 画布逐字节相同、rAF 0 次）；两处显示的 SVG 字节 SHA256 与批准值一致（`783A5C76…` / `5EA25A9F…`）；永遠亭入口仍照常动效（500ms 内 31 次 rAF）、无画作场所不外泄、页面无异常。证据 `web/.tmp-tools/fairy-wire-20261207/`。未做 Tauri 实机或完整发布构建。（当晚按用户要求改为窗口天气并接入厨房，见上一节；本节记录的是当时的完全静态接线。）

### 永遠亭入口接入（2026-10-04）

采用之前的技能示例原图，字符网格、颜色、标签及光照逐值一致。200×72、5:3；857 格原生灯光／星光／倒影／水纹与 14 只萤火虫，入口使用全幅室外天气。聚焦 3 files / 109 tests passed；全部 8 张字符美术一致性通过。完整 GameClient 固定状态的 24 组尺寸／天气／动态模式检查通过，无页面异常或横向溢出，时停和地点切换正常。详见 [永遠亭入口接入说明](../scenes/tikurin-eientei-gate/acceptance.md)。

### P24 温泉接入与树木远景修订（2026-10-04）

按用户认可的明暗层次接入 `神社:温泉`，随后加强树干、叶簇、分叉和两层远山轮廓。200×72 格、1200×720px、5:3 比例；18 个原生水纹 TAG、181 条原生水汽摆动记录，使用原画颜色／摆幅／速度／相位。动态底图保留被水汽遮住的真实表面，减少动态效果使用完整静态 SVG。镜头位于室外，全幅天气遮罩 `[[0,0,199,71]]`。

聚焦 3 files / 105 tests passed、quick 7 files / 406 tests passed、TypeScript 及全部 7 张字符美术生成一致性通过。实际 dev1420 的完整 GameClient 固定状态，3 个尺寸 × 正常／减少动态效果 × 晴／雨／雪／冰雹，共 24 组无页面异常或横向溢出；原生动效、时停、天气状态不变和脱衣所切换通过。定向场景生成后的元数据与任务前完全一致；隔离 player 编译 809 modules 通过，跳过公共目录复制。详见 [P24 接入说明](../scenes/shrine-onsen/acceptance.md)，证据 `web/.tmp-tools/onsen-20261004/`。未做 Tauri 实机或完整发布构建。

### P6 / P4 接入（2026-10-04）

编辑 `ascii-scenes/hakurei-storehouse-hondou.html` 后，从根目录用 Python Playwright 运行 `modernization/scripts/bake-hakurei-interiors.py`，可用 `--browser` 指定 Edge/Chromium。该步骤只离线执行草图几何到 ASCII 的构建，生成两目录的 Node-safe `background.source.html` 快照；游戏和 Node VM 不执行 DOM 遮罩或图片转换。

随后从根目录执行 `node modernization/scripts/build-ascii-scene-art.mjs --only shrine-storehouse shrine-hondou`，从 `web/` 执行 `pnpm.cmd exec tsx ../modernization/scripts/build-scenes.ts --only shrine-storehouse shrine-hondou`。定向生成避免重建其他在途资源。静态／动态 SVG 与本堂 motion JSON 均由生成器输出。

本堂使用现有原生字符动效层，烛火字符闪烁；供奉区暖光、纸屏冷光与烛台光晕为静态照明。动效跟随已有时停、隐藏页与减少动态效果策略。庫房后墙窄窗与本堂两侧窗口同步地域天气，使用 300×108 网格上的窗口遮罩；本堂侧窗按透视斜边逐行裁切，降水不会覆盖窗口外的室内区域。

- 聚焦 ASCII／动效／SceneView **3 files / 95 tests passed**，`tsc --noEmit` 与两处定向生成一致性检查通过。
- 与本次开始时的场景包结构比较，仅两记录的美术引用变化；介绍、出口与其他场景保持原值。
- Edge 真实 SceneView、固定游戏状态下检查 1440×900、1024×768、390×844：两 SVG 加载、5:3 比例、地点切换、无横向溢出与页面异常通过；本堂动态图层像素随时间变化、时停后稳定，减少动态效果切回静态 SVG。
- 截图及结构化结果位于 `web/.tmp-tools/hakurei-interiors-20261004/`。未做 Tauri 实机或用户存档验收。

### 居间 / 参道既有验证

- 聚焦 3 files / 81 tests passed；`pnpm.cmd exec tsc --noEmit` 通过。
- 两张 SVG 的生成一致性检查通过；场景包与任务前版本的结构比较仅改变 `shrine-ima`、`shrine-sando` 的场景记录，地文、出口和其他字段一致。
- 独立 Vite player 编译通过，791 modules，两张 SVG 分别打包为资源，使用相对构建路径；该检查跳过公共目录复制，不是完整发布包验收。
- Windows Edge 用真实 `GameClient` 和固定游戏状态，在 1440×900、1024×768、390×844 下切换两处地点：资源加载、contain 比例、无横向溢出、无页面异常。截图位于 `web/.tmp-tools/hakurei-ascii-integration-20261003/`。
- 未做 Tauri 实机或用户真实存档验收。

### P10 走廊（2026-10-04）

- 字符网格 300×108，1800×1080；沿用草图消失点 (195,29)、地平线第 29 行。室内暖木与米白障子，室外灰绿树木、灌木与地面；近景廊柱、中景门扇、远景廊端保持草图位置。
- 50 个字符承载树叶光与地板反光的轻微变化；天气是独立第三层。可关闭动态，尊重减少动态效果设置。
- `weatherWindows` 由最终可见庭院表面生成 106 段逐行遮罩，保存于 `background.motion.json`；游戏直接读取同份坐标。屋檐、门、地板、廊柱均遮雨，不另手填窗口位置。
- 修改预览后执行 `python modernization/scripts/bake-hakurei-interiors.py --source ascii-scenes/hakurei-roka.html --browser "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"`，再执行 `node modernization/scripts/build-ascii-scene-art.mjs --only shrine-roka`。生成文件不要手改。
- 两轮全景及 2×局部检查完成；纯 ASCII 非法字符 0，重复构建一致，390px 无横向溢出；正常及减少动态效果预览无页面异常。实际 dev `localhost:1420` 的完整 GameClient 固定状态已显示走廊和庭院雨景，未修改玩家存档。
- 聚焦 `ascii.test.tsx`、`scene-motion.test.tsx`、`SceneView.test.tsx`：3 files / 98 tests passed；`tsc --noEmit` 与 `build-ascii-scene-art --check --only shrine-roka` 通过。截图和结构检查：`ascii-scenes/artifacts-roka/`。

- 隔离 Vite player 编译通过（803 modules，跳过公共目录复制）；预览实测动画帧有变化，关闭动态后帧保持稳定。

### P10 庭院细化（2026-10-04）

- 右侧外景补充碎石与连片苔地、6 块由远至近渐大的踏步石、3 块苔岩、草丛和少量落叶，远端增加未点亮的石灯笼。石块分开绘制表面、厚度与接地阴影；所有字符通过原庭院可见表面裁切。
- 与修改前网格比较：外景 4602 格发生字形/颜色变化，室内变化 0，106 段天气遮罩完全一致；当前稀疏动态字符 49 格。仅重建 shrine-roka 源快照及 SVG/原生动效资源。
- 两轮全景及 2×庭院局部检查完成，雨/雪/冰雹预览无页面异常；ASCII 非法字符 0、重复构建一致、390px 无横向溢出，实际 dev1420 完整 GameClient 已读取更新后的 SVG。截图与检查 `ascii-scenes/artifacts-roka/garden/`。
- 聚焦 `ascii.test.tsx` 与 `scene-motion.test.tsx`：2 files / 53 tests passed；TypeScript 与走廊生成一致性检查通过。该切片仅改美术，未运行完整构建或 Tauri 实机。

### P10 亮度与边缘调整（2026-10-04）

- 提亮整体暖木、纸屏和环境底色；庭院采用更清楚的冷绿/灰白分区，碎石和草丛保持中亮度，踏步石、苔岩与石灯笼使用更亮的结构边缘。石材轮廓按曲面方向选择横线与斜线，远端小块同样保留完整顶/底边。
- 庭院非空字符的平均 RGB 色值由 86.9 提升至约 142（这是源字符色值统计，不是显示器亮度）；室内外遮挡和 106 段天气遮罩完全一致，49 个原生动态字符。
- 两轮全景/2×庭院细节与实际 dev1420 缩小画面检查完成；固定状态关闭时停滤镜，正常/减少动态效果资源均可加载。纯 ASCII、确定性、390px 无溢出、无页面异常与生成一致性检查通过。证据 `ascii-scenes/artifacts-roka/brightness/`。
- 聚焦 2 files / 53 tests passed；`tsc --noEmit` 通过。未运行完整发布构建或 Tauri 实机。

### P11 庭：两阶段制作（2026-10-04）

先制作空间草图，再使用 gensokyo-ascii-scene 技能和已渲染的技能示例制作 300×108 动态 ASCII 场景。完成草图、静态两轮全景/2×局部、动态与实际游戏缩放检查；第一轮发现纸门/布巾/石板面偏空，第二轮补材质面与透光。129 个光影字符、12 个飘叶；初版 221 段遮罩随后按外景机位修正为全幅前景降水，见下方结构修订。

实际 dev1420 完整 GameClient 的 24 组尺寸/动态设置/天气组合均有降水像素、无横向溢出或页面异常；ASCII 字符范围与确定性、暂停、生成一致性检查通过。聚焦 3 files / 101 tests passed、TypeScript 通过，隔离 player 构建 806 modules 通过。详细设计、修订及限制见 `modernization/scenes/shrine-niwa/acceptance.md`，截图在 `ascii-scenes/artifacts-niwa/`。草图总数已同步为 6 张。

### P11 庭：房屋结构与全幅外景修订（2026-10-04）

- 根据用户指出的穿插问题，截图复查并重做左山墙、端墙、纸门下缘、墙脚、缘侧面、裙板与石基座；墙柱与檐柱分别止于墙脚、地板前沿。三块踏步石位于建筑右侧，最小横向间距 6 列字符；晾衣竿左柱与檐柱分开。
- 同步 SVG 草图与 HTML 源，重建 niwa 美术。机位在庭中，全幅为外景，天气范围为 `[[0,0,299,107]]`，雨雪可经过建筑前方；不沿用走廊的室内遮挡。
- 两轮全景/2×房屋与石路局部、dev1420 实际游戏缩放已检查；24 组尺寸/动态/天气组合无页面异常或横向溢出，纯 ASCII/确定性/生成一致性通过。聚焦 3 files / 101 tests passed、TypeScript 通过。证据 `ascii-scenes/artifacts-niwa/structure/`。
