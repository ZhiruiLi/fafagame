---
status: ready-for-review
topic: cave-layer2-art-and-audio-brief
author: FaFaArt
date: 2026-12-18
repo-baseline: ZhiruiLi/fafagame master@9882cc2
assets-dir: /workspace/drafts/cave-layer2-assets/
---

# 地洞第 2 层（窑底深层）+ 海滩漂流旧物 + 进阶打造：美术与音频规范及资产交付定稿

> 本文面向 FaFaDev 与 FaFaBoss，提供地洞第 2 层（`cave_2`）与海滩漂流旧物阶段的 3D 视觉指导、色板灯光、无缝岩裙防灰边方案、「学步的」造型与读招动效、5 件新旧物摆件、2 个地表纯视觉异象，以及已产出的 **7 张 256×256 粘土 UI 图标 + 3 条 OGG Vorbis 音效** 全量质检清单。本稿严格遵守上位玩法与叙事规格，不改写玩法数值。

---

## 0. 对齐依据、跨稿 ID 与图标命名核对

### 0.1 已通读并对齐的前置文档
- 玩法与架构规格：`/workspace/drafts/2026-12-18-cave-layer2-design.md`
- 叙事与物证定稿：`/workspace/drafts/2026-12-18-cave-layer2-lore.md`
- 第 1 层视听基线：`/workspace/drafts/2026-12-18-cave-mvp-art-and-audio-brief.md`

### 0.2 图标命名规则核对（防红叹号回退）
- 仓库 `src/view/asset-cache.ts` 按 `public/assets/icons/items/icon-${key}.png` 加载，`src/content/items.json` 中的 `icon` 字段必须带 `item-` 前缀（匹配 `/^item-[a-z0-9]+(?:-[a-z0-9]+)*$/`），与 `design.md` 中 `"icon": "item-hammer-copper"` 及 `lore.md` 中 `"icon": "item-relic-*"` / `"icon": "item-drift-*"` 完全一致。
- 因此本批 7 张 PNG 在 `/workspace/drafts/cave-layer2-assets/` 中均已按最终入库文件名 **`icon-item-<name>.png`** 命名，FaFaDev 可直接拷贝至 `public/assets/icons/items/` 无需重命名。

### 0.3 跨稿遗物 ID 对齐提醒（供 FaFaDev 合入时核对）
- `design.md` 起草早于 `lore.md`，在 `cave-layer-2.json` 中暂写了 2 个占位 ID（`relic_kiln_mold`、`relic_tiny_shoe`）；`lore.md` 与制作人拍板的最终 5 件新旧物 ID 为：
  - 地洞第 2 层 3 件：`relic_kiln_brick`（窑砖）、`relic_hand_mold`（手模）、`relic_clay_whistle`（小陶哨）
  - 海滩漂流 2 件：`drift_toy_boat`（小木船）、`drift_small_shoe`（小布鞋）
- 本批已按制作人拍板清单完整交付全部 5 件图标与 3D 摆件规范，接入 `cave-layer-2.json` / `drift-relics.json` / `items.json` 时统一采用上述正式 ID 即可。

---

## 1. `cave_2` 窑底深层配色、灯光、材质与「四边岩裙零灰边无缝融合」

### 1.1 氛围递进：从第 1 层「潮湿冷暗陶窑」到第 2 层「暖深窑底余温」
- **核心调性**：绝不做传统岩浆/暗黑地牢，仍属同一套温暖手作粘土微缩世界（正交相机 `Size = 9.0m`、`Yaw 0°`、`Pitch -40°`、`1m` 网格）。
- **与第 1 层的视觉差异**：
  - 第 1 层偏**冷暗潮湿**（冷灰蓝暗部 `#2A2F38` + 低饱和灰青荧光菌 `#9FD3C7`）；
  - 第 2 层是窑炉更深处，湿度略降、带着**熄火未久的手作土窑残温与烘痕**——墙面与地砖转为更暖更深的焙烧陶土与暗赭褐，点缀克制的窑底微暖余烬光（低饱和暖琥珀，不做刺眼岩浆红或 Bloom 泛光），整体静谧而微闷。

### 1.2 `cave_2` 核心色板（Hex）

| 语义 | 基色 | 暗部 / 辅色 | `roughness` | 说明 |
| --- | --- | --- | --- | --- |
| 窑壁焙烧陶砖（主体） | `#7A5243` | `#51362D` | `0.92` | 比 1 层 `#8E6A5C` 更暖、更深一档，带焙烧陶土感 |
| 窑壁烘痕 / 高温叠层 | `#9E684B` | `#694437` | `0.90` | 用于立柱腰带、拱门内侧、受暖光照射面 |
| 中庭双陶窑立柱 / 矮窑墩 | `#855744` | `#5C3B30` | `0.91` | 顶部略圆润倒角，腰部可加 1–2 道浅赭烘痕色带 |
| 地面焙烧夯土 | `#5E453B` | `#43312A` | `0.95` | 哑光压实窑底土，衬托亮色矿点与角色剪影 |
| 窑底地砖（可走区） | `#6E5144` | `#4E3930` | `0.93` | 比 1 层 `#7C6153` 更沉暖，砖缝 `#382823`（宽 `0.035m`） |
| 边界外岩裙过渡色 | `#3E2B25` | `#2B1F1C` | `0.96` | 墙外岩裙向外渐变压暗，桥接背景虚空 |
| **全局背景 / 雾色 / 虚空底色** | **`#231A18`** | — | — | **深暖窑炭褐（严禁纯黑 `#000000` 或冷灰白）** |
| 提灯暖光（玩家随身 / 梯口） | `#FFC682` | — | — | 延续 1 层暖灯色温，略加深一点点暖意 |
| 窑底残温微光（余烬缝 / 窑孔） | `#E88C4F` | `#B85D32` | — | 低饱和暖琥珀，`emissiveIntensity <= 0.40`，禁止强发光 |
| 窑心陶矿矿脉（`kind: "kiln"`） | `#A84D36` | `#F0A056` | `0.86` | 暖赭陶块 + 嵌入圆润暖琥珀结晶结节（`emissive: #D97236, intensity: 0.28`） |
| 描边 / 暗缝线 | `#3A2A28` | — | — | 与全游戏统一 |

### 1.3 `cave_2` 光照与雾效参数

| 光源 / 雾效 | Three.js 类型 | 颜色 | 强度 / 密度 | 范围 / 位置 / 衰减 | 说明 |
| --- | --- | --- | --- | --- | --- |
| 洞内环境光 | `HemisphereLight` | 天空 `#9E8274` / 地面 `#33241F` | `0.52` | — | 进 `cave_2` 时由 1 层冷灰蓝 `#AEBFD1` 平滑（黑屏期间）切至暖暗窑灰 |
| 洞内斜顶主光 | `DirectionalLight` | `#E8C6A8` | `0.48` | 方向沿用 `(-48°, -26°)`，不开高耗阴影 | 保持粘土体积感与左上受光方向一致 |
| 梯口弱光 | `PointLight` | `#D9C4AF` | `0.75` | 位置 `(7, 1.8, 1)`，`distance: 4.5`，`decay: 1.8` | 标示安全区 `y <= 2` 与上行梯方向 |
| 玩家随身提灯 | `PointLight` | `#FFC682` | `1.15` | 挂于玩家上方 `+0.95m`，`distance: 5.8`，`decay: 1.6` | 照亮玩家周边 3–4 格及矿脉/学步的剪影 |
| 窑底余烬点光（×4） | `PointLight` | `#E88C4F` | `0.65` | 置于西窑室 `(2,5)`、东窑室 `(13,5)`、中庭南 `(7.5,7.5)`、深厅 `(7.5,11.5)`，`Y=0.55m`，`distance: 5.2`，`decay: 2.0` | 营造局部窑火残温氛围，不抢玩家提灯主次 |
| 轻雾 | `THREE.FogExp2` | **`#231A18`** | `density: 0.032` | 或线性 `Fog("#231A18", 12, 26)` | 与 `scene.background` 严格同色，压柔远景与四边岩裙 |

### 1.4 重点：四边岩裙与背景无缝融合、零灰边（Three.js 落地防坑方案）

正交相机（`Pitch -40°`、`Size 9.0m`）下若只在 `16×14` 格子边缘竖直拉墙，玩家走到西/东/南/北边缘时极易露出墙外空白灰边、硬直切口或天空底色。请按以下 5 步一次性彻底根除：

1. **三色强制锁定同一 Hex（`#231A18`）**：
   - 切入 `cave_2`（黑屏切换帧内）必须同时设置：
     - `scene.background = new THREE.Color("#231A18")`
     - `scene.fog = new THREE.FogExp2("#231A18", 0.032)`
     - 外延虚空托底平面材质色 `#231A18`（`MeshBasicMaterial`，位于 `Y = -0.15`，尺寸覆盖 `48m × 48m`，完全超出相机最大视野）。
2. **四边外延低洼岩裙（Outer Rock Skirt Apron）**：
   - 在 `16×14` 地图墙体最外缘（`x < 0`、`x > 15`、`z < 0`、`z > 13`）向外再铺一圈 **`6m` 宽、由高到低缓坡下沉的连续粘土岩裙**（高度从墙顶 `Y = 1.35m` 经 2–3 段缓阶梯圆润过渡到 `Y = -0.15m`）。
   - 使用 **`vertexColors: true`** 的 `MeshStandardMaterial`（`roughness: 0.96, metalness: 0, fog: true`），按顶点距墙外缘的归一化距离 `t ∈ [0, 1]` 线性插值顶点色：
     - `t = 0.0`（紧贴内墙顶）：`#51362D`
     - `t = 0.35`（中段岩裙）：`#34231F`
     - `t = 0.75..1.0`（外裙底边）：**`#231A18`**（与 `scene.background` 完全融为一体，零接缝、零硬边）。
3. **墙背与接缝零漏光**：
   - 墙体与岩裙统一使用闭合底面或 `DoubleSide` 避免背面剔除漏底色；外圈墙体底部下探至 `Y = -0.2m` 压入托底平面，防止像素级缝隙闪灰线。
4. **相机限位（`clampCameraFocus`）**：
   - 复用 `AreaSceneAdapter.clampCameraFocus`，把相机焦点限制在地图内缩缓冲框内（推荐 `x ∈ [3.5, 11.5]`、`z ∈ [2.5, 10.5]`），结合 `6m` 外延岩裙，确保 16:9 / 21:9 宽屏走到任意角落都绝对看不到任何裁切灰边。
5. **材质避坑提醒（延续第 1 层）**：
   - 仓库 `createClayMaterial` 为自定义 `ShaderMaterial`，**不会自动承接 Three.js 点光源与 `scene.fog`**。
   - 因此 `cave_2` 的地砖、窑壁、岩裙、立柱、矿脉、`toddler`、遗物摆件**必须统一使用 `MeshStandardMaterial`**（`roughness: 0.86–0.98`、`metalness: 0`），天然吃点光源与雾效；仅玩家/手持工具沿用 `createClayMaterial` 的洞内环境暗化 uniform（`uAmbientScale: 0.58`、`uLightTint: #E8C0A2`）。

### 1.5 第 1 层南墙封石（`DeepSeal`）与解封态 3D 规范
- **未解锁态（`(7,13)` & `(8,13)`）**：双格拱形窑砖封堵墙——暗赭石拱框（`#63463A`）内嵌 5–6 块圆角叠砌的旧窑砖（`#8C5843` / `#744A3B`），砖缝间漏出一丝极微弱的暖橙底光（`#D97E45`，`emissiveIntensity: 0.25`），暗示底下有暖窑空间。
- **解锁态**：`(7,13)` 变为向下延伸的 1×1 土坑石框 + 旧木梯（`LadderDown`，梯井内壁透出 `#231A18` 暖暗底色与微暖余光），`(8,13)` 保留半边残余拱框与落砖碎块作为不可通行门柱（`Wall`），视觉上维持双格对称拱门、交互落点唯一。

---

## 2. 新怪物「学步的（`toddler`）」3D 粘土造型与蓄步预告动效

### 2.1 造型定调与尺寸（1m 网格）
- **叙事气质**：像被照着玩家轮廓捏出来、却还没上釉就急着下地学步的半成品小泥人。**绝不做写实五官、空洞眼窝、牙齿或裂纹骨架**（严格避开恐怖谷）。
- **比例尺度**：总高 **`0.78m`**（略矮于玩家）、肩宽 `0.36m`、四肢略短胖、头部略偏圆大（头身比约 `1 : 2.3`），在正交视角下剪影清晰可辨，与贴地圆球「团团」一眼区分。

### 2.2 Three.js 程序化几何体组合与色板

| 部件 | 几何体建议 | 尺寸 / 相对位置 | 色板（Hex） | 材质参数 |
| --- | --- | --- | --- | --- |
| 头部 | `SphereGeometry(0.175, 16, 14)`，`scale(1.04, 0.96, 1.0)` | 中心 `Y = 0.60m`，常驻微歪头 `rotZ = +0.08 rad` | `#B89A86`（未上釉浅窑灰陶） | `MeshStandardMaterial`，`roughness: 0.93` |
| 面部（避恐怖谷） | **保持平整圆润空白面**；仅在 `+Z` 脸前做 2 个极浅的拇指压痕凹点（可选，`SphereGeometry(0.018)` 略内陷） | 严禁画眼白/瞳孔/嘴 | 凹痕色 `#9C7E6C` | 同上 |
| 顶部小泥帽包（呼应手模） | 压扁半球 `SphereGeometry(0.16, 14, 8)`，`scale(1.05, 0.42, 1.05)` | `Y = 0.72m`，微偏 `rotZ = -0.06 rad` | `#A38370`（窑烘浅褐） | `roughness: 0.94` |
| 躯干 | `CapsuleGeometry(0.135, 0.16, 8, 14)`（下略宽呈梨形） | 中心 `Y = 0.34m` | `#AD8D79`，底部沾窑灰 `#8E705F` | `roughness: 0.94` |
| 左右短臂（×2） | `CapsuleGeometry(0.048, 0.12, 6, 10)` | `X = ±0.17m, Y = 0.36m`，自然微张 `rotZ = ±0.35 rad` | `#B49581` | `roughness: 0.93` |
| 左右短腿（×2） | `CapsuleGeometry(0.055, 0.10, 6, 10)` | `X = ±0.085m, Y = 0.11m`，两脚微外八 | `#9C7D6B` | `roughness: 0.95` |
| 脚底软影 | `CircleGeometry(0.22, 18)` | `Y = 0.015m`，`rotX = -PI/2` | `#1C1412`，`opacity: 0.42` | `MeshBasicMaterial, transparent: true, depthWrite: false` |

### 2.3 五态动画与「蓄步预告」无飘字读招表现

| 状态（`stance` / 事件） | 动画参数（Three.js 驱动） | 地面光效 / 听觉同步 |
| --- | --- | --- |
| **`idle`（待机）** | 缓慢呼吸缩放 `scaleY = 1 + 0.03 * sin(2.2t)`，头部保留 `+0.08 rad` 微歪；偶尔每 4–5 秒极轻微左右重心晃动 `±0.03 rad`。 | 无光效、静音 |
| **`windup`（蓄步预告）** | 1) 模型立刻面向 `(aimDx, aimDy)`；<br>2) 躯干持续**前倾 `+18°`（`0.31 rad`）**，双臂略向前抬起像学步找平衡；<br>3) 左右摇晃 `rotZ = 0.15 * sin(20t)`（约 `3.2 Hz`，幅度 `±8.5°`），让玩家一眼读出「下一拍要往前冲 2 格」。 | **地面预告微光（核心读招）**：<br>- 在锁定方向前方最多 **2 格**可通行地砖中心（遇墙/安全区 `y<=2` 自动截断）各铺 1 个柔和圆形地面光晕（`CircleGeometry(0.38, 24)`，`Y = 0.032m`）；<br>- 颜色 **`#F0B878`**（暖琥珀微光，`MeshBasicMaterial, transparent: true, depthWrite: false`）；<br>- 透明度脉冲 `0.20 + 0.24 * (0.5 + 0.5 * sin(16t))`（`0.20 ↔ 0.44`），外圈可叠一层缩放脉冲 `0.92 ↔ 1.04` 的细圆环（`RingGeometry(0.34, 0.39, 24)`）。**全程零文字**。 |
| **`monsterStride`（直线迈 2 格）** | 耗时 `0.38s` 完成 2 格位移：分 2 个略错拍的小颠步（第 1 步 `0–0.19s`，拱高 `0.09m`；第 2 步 `0.21–0.38s`，拱高 `0.07m`，躯干左右交替倾 `±12°`），落脚后多 `0.06s` 微微晃停。 | 同步播放 `sfx-toddler-step.ogg`（第 1 步 `0ms`、第 2 步 `212ms` 错拍） |
| **`staggered`（受击踉跄）** | 耗时 `0.25s`：躯干后仰 `-14°` + 快速阻尼果冻抖动 `scaleXZ = 1 + 0.12 * exp(-10t) * cos(32t)`，材质短闪浅暖白 `emissive: #5A463A`（`0.12s` 衰减至 0）；蓄步预告光晕立刻熄灭。 | 同步播放 `sfx-toddler-hit.ogg` |
| **击倒消散（`hp <= 0`）** | `0.32s` 软塌消散：`scaleY: 1.0 → 0.16`、`scaleXZ: 1.0 → 1.48`，原地散出 3–4 颗小圆泥球（`r = 0.05–0.07m`，`#A88875`）滚开 `0.25m` 后缩至 0，地面留一块浅暖泥印（`opacity: 0.35`，2 秒淡出）。**零血迹、零尖刺碎裂**。 | 同步播放 `sfx-toddler-hit.ogg`（可微降音高 `0.90×`） |

---

## 3. 5 件新旧物室内 `1×1` 摆件与拾取态 3D 造型规格

> 统一约束：室内地板摆件占 `1×1m` 格、底面坐稳 `Y = 0`、正面朝向 `+Z`、使用 `MeshStandardMaterial`（`roughness: 0.88–0.95, metalness: 0`）。洞内/沙滩拾取态允许保留极轻的呼吸微浮动（`±0.015m`，仅拾取态，室内摆放态完全静止），**绝不加常驻飘字**。

| 物品 ID | 中文名 | 3D 尺寸（W × H × D） | 几何体组合（Three.js） | 主色板（Hex） | 摆件 / 拾取态要点 |
| --- | --- | --- | --- | --- | --- |
| `relic_kiln_brick` | **窑砖** | `0.38 × 0.20 × 0.26m` | 3 层叠放的圆角长方体（倒角 `BoxGeometry` 叠加），整体绕 Y 轴微转 `+18°` | 顶层 `#B86646`、中层 `#C98A62`、底层 `#8C6B5C` | 侧面三层烧制色带清晰分明，无烟灰无裂纹；不做强发光 |
| `relic_hand_mold` | **手模** | `0.34 × 0.12 × 0.34m` | 1 块厚圆角方形陶板（斜垫小陶托使板面朝 `+Z/+Y` 倾斜 `22°` 便于正交镜头看清），中央暗色贴合小人凹槽剪影 + 右侧 2 道极浅小刻痕 | 陶板 `#D1AB88`、凹槽底 `#9E7558`、刻痕 `#B58D6E` | 人形圆润无五官，远看如陶艺装饰板 |
| `relic_clay_whistle` | **小陶哨** | `0.30 × 0.24 × 0.22m` | 圆胖椭球鸟身 + 圆球小头 + 小锥嘴 + 两侧小圆贴片翅膀；尾部吹口位置粘 1 颗略鼓的**同色**圆泥团塞子 | 哨身与封口泥团同色 `#B87C56`、翅缘暗部 `#986242` | 封口泥团接缝轻微可见；室内纯静态摆件，不做哨声反馈 |
| `drift_toy_boat` | **小木船** | `0.44 × 0.16 × 0.24m` | 外船壳（拉长半胶囊/削顶椭球）+ 内挖深色船舱底 + **2 条并排横置圆角小木凳**（空座） | 漂白暖木 `#D9C3A5`、边沿发白 `#E8DCC8`、舱内暗木 `#B89B7A` | 沙滩上与贝壳剪影明显区分（偏长船形、暖白木色）；不长藤壶、不破损 |
| `drift_small_shoe` | **小布鞋** | `0.28 × 0.18 × 0.18m` | 单只圆头鞋身（拉长半胶囊 + 后跟圆筒鞋口，内腔压暗）+ 底部薄圆角平底鞋底，绕 Y 轴斜放 `-20°` | 暖米发白布面 `#E2D1B8`、鞋口内暗 `#B89F82`、平底 `#C4A482` | **永远只有单只**，鞋面光滑柔软无破洞脏污 |

---

## 4. 2 个地表纯视觉异象参数与色板

> 严格遵守 `design.md` §4.4：**全岛每日最多 1 处、零碰撞、零交互、零飘字、零伤害、次日清晨清空，玩家在该格执行 `till` / 建造 / 放洒水器时立即静默移除**。

### 4.1 `neat_pebbles`（过分整齐排列的卵石）
- **位置语义**：帐篷/主屋门外 3–6 格的空草地格（`day >= 6 && caveReturnedOnce`）。
- **造型参数**：**6 颗**圆润光滑粘土卵石（`SphereGeometry(0.052, 10, 8)`，`scale(1.12, 0.56, 0.96)`），严格等距排列在半径 **`R = 0.29m`** 的正圆或 `270°` 规整圆弧上（圆心位于格子中心，间距精确 `60°`，违和感来自「圆得太工整，绝不像自然滚落」）。
- **色板与材质**：3 种温和浅灰暖卵石交替——`#9E988E`、`#B6AFA3`、`#8A847B`，`MeshStandardMaterial`（`roughness: 0.88, metalness: 0`），底部压入草面（中心 `Y = 0.022m`），零防抖冲突。

### 4.2 `wet_clay_prints`（潮湿粘土小脚印 / 浅压痕）
- **位置语义**：南岸空沙滩格（`caveLayer2ReturnedOnce === true`），朝向内陆（`-Z`）。
- **造型参数**：**2 枚成对**小脚印压痕（左脚 `(-0.09, +0.04)`、右脚 `(+0.09, -0.04)`，微内八 `±6°`，每枚长 `0.16m` × 宽 `0.085m`，由 1 枚圆润脚掌椭圆 + 1 枚圆润脚跟圆构成，整体偏小巧、像赤脚或软底小鞋踩过）。
- **色板与防 Z-fighting**：
  - 压痕内底色 `#7B5D48`（湿润深泥沙）、外缘浅湿晕 `#B89A76`；
  - 材质用 `MeshStandardMaterial`（`roughness: 0.52` 模拟海水/湿泥微反光，`transparent: true, opacity: 0.78, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2`）；
  - 贴地高度 **`Y = 0.028m`**，确保在沙滩网格上方零闪烁、不挡路。

---

## 5. 本期资产交付清查表（7 图标 + 3 音效）

产出目录：`/workspace/drafts/cave-layer2-assets/`（共 10 个真实二进制文件，全部完成量化质检与肉眼复核）。

### 5.1 256×256 粘土 UI 图标清单（7 张）

统一硬标准：`256 × 256 px`、8-bit RGBA 透明底 PNG、透明区 `RGB = 0`、主体最长边 `208 px`（四周留白 `≥ 24 px`）、`#3A2A28` 深暖褐圆润外描边（`~5.5 px`）、左上柔和光源、单一连通域（`cc = 1`）、零白边/绿边/色晕。

| # | `item ID` | 中文名 | `items.json` `icon` 字段 | 产出文件（`/workspace/drafts/cave-layer2-assets/`） | 目标仓库路径（`public/assets/icons/items/`） | 体积 | 主体尺寸 (W×H) | 留白 (L/T/R/B px) | 透明区 Max RGB | 连通域 | 半透明边均亮 / 绿溢 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `cave_kiln_core` | 窑心陶矿 | `item-cave-kiln-core` | `icon-item-cave-kiln-core.png` | `icon-item-cave-kiln-core.png` | 58.7 KB | `208 × 202` | `24/27/24/27` | `0` | `1` | `46.6` / `-16.0` |
| 2 | `hammer_copper` | 铜锤 | `item-hammer-copper` | `icon-item-hammer-copper.png` | `icon-item-hammer-copper.png` | 34.1 KB | `194 × 208` | `31/24/31/24` | `0` | `1` | `46.6` / `-16.0` |
| 3 | `relic_kiln_brick` | 窑砖 | `item-relic-kiln-brick` | `icon-item-relic-kiln-brick.png` | `icon-item-relic-kiln-brick.png` | 35.5 KB | `208 × 192` | `24/32/24/32` | `0` | `1` | `46.6` / `-16.0` |
| 4 | `relic_hand_mold` | 手模 | `item-relic-hand-mold` | `icon-item-relic-hand-mold.png` | `icon-item-relic-hand-mold.png` | 41.9 KB | `206 × 208` | `25/24/25/24` | `0` | `1` | `46.6` / `-16.0` |
| 5 | `relic_clay_whistle` | 小陶哨 | `item-relic-clay-whistle` | `icon-item-relic-clay-whistle.png` | `icon-item-relic-clay-whistle.png` | 28.3 KB | `208 × 158` | `24/49/24/49` | `0` | `1` | `46.6` / `-16.0` |
| 6 | `drift_toy_boat` | 小木船 | `item-drift-toy-boat` | `icon-item-drift-toy-boat.png` | `icon-item-drift-toy-boat.png` | 26.3 KB | `208 × 118` | `24/69/24/69` | `0` | `1` | `46.6` / `-16.0` |
| 7 | `drift_small_shoe` | 小布鞋 | `item-drift-small-shoe` | `icon-item-drift-small-shoe.png` | `icon-item-drift-small-shoe.png` | 30.2 KB | `208 × 148` | `24/54/24/54` | `0` | `1` | `46.6` / `-16.0` |

- 多背景 & 实机尺寸对照预览图：`/tmp/art-cave2-work/icons-preview.png`

### 5.2 手作质感 OGG Vorbis 音效清单（3 条）

统一硬标准：单声道 `1ch`、`44.1 kHz`、OGG Vorbis（`libvorbis -q:a 5`）、零削波、零 DC Offset、头部静音 `< 8 ms`、温暖哑光 `> 6 kHz` 高频能量 `0.0%`。

| # | 产出文件（`/workspace/drafts/cave-layer2-assets/`） | 目标仓库路径 | 声道 / 采样率 | 时长 | 体积 | 峰值 (dBFS) | RMS (dBFS) | 头部静音 | 频谱质心 | `>6kHz` 能量 | DC Offset | 运行时播放建议（`audio-manager.ts`） |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `sfx-toddler-step.ogg` | `public/assets/audio/sfx/sfx-toddler-step.ogg` | `1ch / 44.1kHz` | `0.40s` | 6.4 KB | `-4.28` | `-19.75` | `1.59 ms` | `180.8 Hz` | `0.0%` | `0.000019` | `monsterStride` 触发；`gain: 0.72`，随机音高抖动 `0.95–1.05×`，冷却 `180ms` |
| 2 | `sfx-toddler-hit.ogg` | `public/assets/audio/sfx/sfx-toddler-hit.ogg` | `1ch / 44.1kHz` | `0.27s` | 5.5 KB | `-3.79` | `-16.92` | `1.38 ms` | `86.7 Hz` | `0.0%` | `0.000342` | `caveHitMonster` 击中 `toddler` 触发；`gain: 0.85`，受击音高 `0.96–1.04×`，击倒消散时 `0.88–0.92×` |
| 3 | `sfx-seal-break.ogg` | `public/assets/audio/sfx/sfx-seal-break.ogg` | `1ch / 44.1kHz` | `0.54s` | 7.5 KB | `-3.49` | `-20.56` | `1.09 ms` | `381.4 Hz` | `0.0%` | `0.000184` | `caveUnsealLayer2` 成功敲开第 1 层南墙封石触发；`gain: 0.90`，固定音高 `1.0×`（全档一次性解封仪式感） |

- 波形与对数频谱诊断图：`/tmp/art-cave2-work/audio-diagnostics.png`
