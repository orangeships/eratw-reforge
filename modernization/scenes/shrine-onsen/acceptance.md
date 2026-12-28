# P24 博丽神社·露天温泉：美术与游戏接入

美术来源：[预览源](background.source.html)。参考本目录的池岸草图；用户认可明暗修订后，继续要求强化树木与远景。最终版补亮树干、叶簇与可见分叉，使用两层有连续轮廓的远山，保持岩池受光面的最高亮度。原尺寸、600px、纯底、灰度及 2×局部均已检查。

游戏地点为 `神社:温泉`，沿用原 `scene.json` 的地文和通往脱衣所的出口。上游 `00神社/MOVEMENT_CAN_MOVE_00.ERB` 中 P24 通往 P23；本次没有改变连接关系或规则。

## 资源与动效

- `background.source.html` 与最终独立预览同源，200×72 格、1200×720px、5:3 比例。生成器执行字符构建，不执行作者的 DOM、按钮或动画循环。
- `background.svg` 保留完整静态画面；`background.motion.svg` 保留水汽下方真实水面、岩石与树林字符，去掉由 Canvas 承担的水汽和动态水纹。
- `background.motion.json` 包含 18 个水纹 TAG 与 181 条水汽绘制记录（174 个静态位置），保存原画的颜色、2.2 格摆幅、0.345 弧度/秒与各段相位。`NativeSceneMotion.sways` 是向后兼容的可选展示字段；横向正弦摆动不消耗游戏随机数、不写 GameState。
- 当前机位在室外，天气遮罩为 `[[0,0,199,71]]`。降水可以经过树木前方，与底图同画幅；不沿用旧温泉 200×60、2:1 的参数。
- 沿用现有时停、隐藏页、卸载及减少动态效果规则；减少动态效果使用完整静态 SVG，天气仍有静态提示。

## 验证（2026-10-04）

- 聚焦 ASCII／原生动效／SceneView：3 files / 105 tests passed。包括温泉资源、尺寸、露天地域天气、四种降水、水汽摆动、越界裁切、确定性、状态不变与时停／卸载回归。
- quick 冒烟：7 files / 406 tests passed；`pnpm.cmd exec tsc --noEmit` 通过。
- 全部 7 个已登记字符场景的生成一致性检查通过；本次只生成温泉资源，未重建其他场景美术。
- 定向 `build-scenes.ts --only shrine-onsen` 后，与任务前的完整场景包结构比较完全一致。
- 实际 dev `localhost:1420` 的完整 GameClient，固定状态、AI 关闭，在 1440×900、1024×768、390×844 × 正常／减少动态效果 × 晴／雨／雪／冰雹共 24 组检查通过。资源加载、5:3 比例、天气像素、状态不变、房间切换、动态变化／时停冻结／减少动态效果稳定，均通过；无页面或控制台异常、无横向溢出。
- 隔离 Vite player 编译通过，809 modules，温泉静态／动态 SVG 均进入资源包。该编译跳过公共目录复制，不是完整发布包验收。

验收截图与结构化结果由本地留存。固定状态浏览器验收不读写玩家存档。未做 Tauri 实机、非 Windows 字体或完整发布构建验收。

## 编辑与生成

编辑独立预览后，从仓库根目录同步源文件并定向生成：

```powershell
node modernization/scripts/build-ascii-scene-art.mjs --only shrine-onsen
node modernization/scripts/build-ascii-scene-art.mjs --check --only shrine-onsen
```

生成的 SVG 与 motion JSON 不手改。普通修改颜色、字符、水汽参数不需要修改前端注册表。
