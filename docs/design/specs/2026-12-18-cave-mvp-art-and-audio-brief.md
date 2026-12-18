# 地洞第 1 层可玩闭环（Cave MVP）美术与音频指导定稿

日期：2026-12-18。状态：已批准锁定（配套 `docs/design/specs/2026-12-18-cave-mvp-design.md`）。

- **对齐代码基准**：`ZhiruiLi/fafagame` `master`（commit `531a8b6`）
- **资产清单同步**：`docs/art/asset-manifest.md`

---

## 0. 已锁定结论总览

1. **地洞入口**：砸开 `(22, 19)` 指定石块露出 `1×1m` 地面土坑石框 + 旧木梯（替代旧 `docs/art/asset-manifest.md` P2 的「北侧树林岩壁圆拱」预留描述）。
2. **本版新增物品与图标（共 5 项）**：
   - 矿石 2 种：`cave_ore` **「旧铜矿」**、`cave_crystal` **「微光陶晶」**
   - E1 叙事碎片 3 件：`relic_clay_ball` **「泥团子」**、`relic_small_tent` **「小帐篷」**、`relic_pair_bowls` **「一对碗」**
   - **本版不新增矿镐 / 短剑**：采矿与敲击「团团」均直接沿用已有锤子（`hammer`）。
3. **光照与材质方案**：洞内程序化物件统一使用 `MeshStandardMaterial` 承接点光源与内置雾效；角色与手持等 `createClayMaterial` 自定义 `ShaderMaterial` 物件补齐冷暗 uniform（详见第 2.3 节避坑方案）。
4. **地洞增量音效（共 4 条）**：`amb-cave-kiln.ogg`、`sfx-tuantuan-hit.ogg`、`sfx-fragment-pickup.ogg`、`sfx-ladder-step.ogg`。

---

## 1. 视觉与氛围总调性

- **定位**：「手作陶窑内部 / 潮湿微缩陶土空腔」。**不是传统暗黑地牢**：没有砖石哥特拱、火把骷髅、血迹、锈铁、尖刺。
- **同一世界**：仍是温暖手作粘土微缩世界。正交相机 `Size = 9.0m`、`Yaw 0°`、`Pitch -40°`、`1 格 = 1m`、`+Y` 向上、`+Z` 为正面朝向镜头。圆润倒角、哑光软陶、大剪影优先。
- **差异只来自光与静**：比地面**偏冷、偏暗、偏湿**，对比**柔和**（暗部不死黑，最暗处不低于 `#2A2F38` 附近的冷灰蓝），空间更安静。
- **克制的静谧违和感**：来自「过分规整」——洞壁上过于均匀的指压窝、地砖过于等距的排布、遗物摆得太整齐。**不恐怖、不血腥、无廉价 Neon 荧光**：荧光菌用低饱和灰青，亮度只比周围高一点，不做 bloom 泛光、不做脉冲闪烁。
- **零飘字**：洞内不放任何常驻文字标牌、名称、层数牌、引导箭头；可交互物只用现有的「靠近/悬停高亮框 + 2 字动词」。碎片的「提示感」只用极弱的视觉呼吸（见 3.3），不加图标气泡文字。

---

## 2. 地洞第 1 层色板、光照与材质

### 2.1 色板（Hex）

| 语义 | 基色 | 暗部 / 辅助 | 说明 |
| --- | --- | --- | --- |
| 洞壁陶土（主体） | `#8E6A5C` | `#5E463F` | 偏冷的陶土棕，比地面陶土橙 `#D4845A` 灰、暗一档，仍是陶土家族 |
| 洞壁亮部 / 窑壁烘痕 | `#A8806B` | — | 只用于受提灯照射的壁面，不单独铺大面积 |
| 洞壁指压窝（违和细节） | `#7E5D51` | — | 比基色暗约 8%，远看几乎不见 |
| 地面夯土 | `#6F5648` | `#4E3C33` | 哑光夯土 |
| 地砖（踩实的陶土板） | `#7C6153` | `#57443B` | 与夯土同族，略亮 |
| 地砖缝隙 | `#453530` | — | 缝宽 0.03–0.04m |
| 阴影 / 深坑 / 边界外虚空 | `#2A2F38` | `#1F232B` | 冷灰蓝，**不用纯黑** |
| 潮湿微反光点缀 | `#8FA3A6` | `#6E848A` | 低饱和灰青，roughness 降低模拟湿润，不做镜面 |
| 提灯暖光 | `#FFC98A` | — | 玩家随身 / 入口风灯 |
| 入口天光 | `#DCE8F2` | — | 梯子顶端从地面漏下的冷白天光 |
| 荧光菌冷青 | `#9FD3C7` | `#6FA89E` | 低饱和，emissive 强度 ≤ 0.35 |
| 团团身体 | `#8C5A3C` | `#6E4630` | 与岛上泥土 `PALETTE.dirt` 同色 |
| 描边 / 眼睛 | `#3A2A28` | — | 沿用深暖墨褐 |

### 2.2 光照配置

现状（`src/view/world-scene.ts`）：场景全局 `AmbientLight("#E2EBFF", 1.35)` + `DirectionalLight("#FFF3DA", 2.35)`（方向 `(-48°, -26°)`），`ACESFilmicToneMapping`，`toneMappingExposure = 0.72`，无雾效与点光源。

| 光源 | 类型 | 颜色 | 强度 | 其他参数 | 说明 |
| --- | --- | --- | --- | --- | --- |
| 洞内环境光 | `AmbientLight` / `HemisphereLight` | `#AEBFD1`（冷灰蓝） | `0.55` | Hemisphere 时地面色 `#3B3430` | 进洞时把全局环境光从 1.35 降到 0.55 并转冷；出洞恢复 |
| 洞内斜顶主光 | `DirectionalLight` | `#C9D3DE`（冷） | `0.45` | 方向沿用 `(-48°, -26°)`，可关闭实时阴影 | 进洞时把太阳 2.35 降到 0.45、转冷，保留粘土体积感 |
| 入口天光 | `SpotLight` 或 `PointLight` | `#DCE8F2` | Spot `1.2` / Point `0.8` | Point：`distance 4.0`，`decay 2`；Spot：角度 `35°`，`penumbra 0.6` | 从梯子上方 `Y ≈ 2.2m` 向下照，落在梯脚 1–2 格的冷白光斑，提示「上面是地面」 |
| 玩家随身提灯 | `PointLight`（挂在玩家节点，偏移 `(0.18, 0.75, 0.10)`） | `#FFC98A` | `1.6` | `distance 4.5`，`decay 1.8` | 暖光半径约 3–4 格，是洞内主要暖色来源；可加极轻呼吸 `intensity × (1 + 0.04·sin(2πt/3.2s))` |
| 入口坑口风灯（地表） | `PointLight`（可选） | `#FFC98A` | `0.6` | `distance 2.0`，`decay 2` | 延续暖黄风灯意象；地表白天可不加灯只放灯模型 |
| 荧光菌 | `PointLight` × 3–5 | `#9FD3C7` | `0.35` | `distance 2.2`，`decay 2` | 贴洞壁/角落，彼此间距 ≥ 4 格；亮度缓慢起伏 ±8%，周期 5–7s，**不闪烁** |

> Three.js r155+ 默认物理光照，`PointLight` 强度单位为坎德拉，以上数值为起点，真机按曝光 `0.72` 微调。目标观感：**玩家周围 2 格内看得清、4 格外沉入冷暗但不死黑，洞壁轮廓始终可辨**。

### 2.3 工程避坑方案（`createClayMaterial` 自定义着色器与雾效）

1. **`createClayMaterial` 不受 Three.js 场景灯光影响**：
   - `src/view/shaders.ts` 的 `createClayMaterial` 返回自定义 `ShaderMaterial`，其光照完全由写死 uniform `uLightDir` / `uLightColor` / `uAmbientColor` 驱动，**不读取 `AmbientLight`、`DirectionalLight`，也不响应 `PointLight` / `SpotLight`，默认也不参与 `scene.fog`**。
   - 角色（若使用自定义材质）、GLB 道具与 `clay-kit.ts` / `props.ts` 中物件若直接进入地洞，会保持「白天亮度」并与冷暗洞壁脱节。
   - **已锁定组合方案（方案 B + 方案 A）**：
     - **洞内所有程序化物件**（地块、洞壁、指压窝、梯子、暗门、矿石、团团、3 件碎片、荧光菌）**统一使用 `MeshStandardMaterial`**（与 `rock-shell-mesh.ts` 的 `clayPart()`、`building-scene.ts` 室内一致，`roughness 0.85–1.0`、`metalness 0`），天然响应 `PointLight`、`SpotLight` 与 `scene.fog`。
     - **使用 `createClayMaterial` 的角色/手持/道具物件**：给 `createClayMaterial` 增补可选冷暗控制 uniform（如 `uAmbientScale`、`uLightScale`、`uLightTint`），进出洞时在黑屏期间统一切换/恢复，避免与洞内亮度脱节。
     - **光照切换时机**：进洞与出洞的全局灯光、`scene.background`、`scene.fog` 与 `createClayMaterial` uniform 切换全部放在 `shadeThen` 黑屏期间完成，杜绝画面突变。
2. **雾效**：`scene.fog = new Fog(...)` 对内置 `MeshStandardMaterial` 自动生效；若自定义 `ShaderMaterial` 也需受雾影响，需设置 `material.fog = true` 并引入 `#include <fog_pars_*>` / `#include <fog_*>` 片段。洞内物件全部用 `MeshStandardMaterial` 后雾效自动生效。
3. **阴影**：洞内主光较弱，进洞时关闭太阳 `castShadow`（出洞恢复），靠暗缝与点光源衰减塑造体积并节省性能。
4. **场景位置**：室内房间在 `x ≈ 80+`、`z ≈ 40–48`。地洞使用不重叠的远处原点（如 `(-80, 0, 40)`），通过 `AreaDirector.registerArea` / `AreaSceneAdapter` 接入。
5. **相机限位与背景色**：洞外一圈铺 2–3 格厚洞壁与 `#1F232B` 外底板，`clampCameraFocus` 限制焦点；进洞时将 `scene.background` 切为 `#1F232B`，出洞恢复室外天空色 `#B7D4E4`。

### 2.4 轻雾参数

| 项 | 值 |
| --- | --- |
| 类型 | `THREE.Fog`（线性），或 `FogExp2` |
| 颜色 | `#4A5560`（冷灰，略带青） |
| `Fog` near / far | `near 9m`，`far 22m`（按正交相机距焦点实测微调；目标：玩家周围清晰，屏幕边缘洞壁外缘轻柔发灰） |
| `FogExp2` density（备选） | `0.035–0.045` |
| 低洼潮湿微雾（可选） | 2–3 片 `PlaneGeometry` 水平贴片，`Y = 0.10–0.18m`，`MeshBasicMaterial` `#B9C6C9`，`opacity 0.10–0.16`，`transparent`、`depthWrite: false`，缓慢平移 `0.03 m/s`；只放洞边缘与低洼角落，**不覆盖玩家、团团、矿石、碎片所在格** |
| 约束 | 不糊主体：玩家所在格对比度下降不超过约 10% |

---

## 3. 关键 3D 程序化粘土模型规格

通用约束：原点在底部中心地面接触点；单格物件收在 `1.0 × 1.0m` 内；`MeshStandardMaterial`，`metalness 0`；不烘焙方向投影。

### 3.1 地洞入口（地表，`(22, 19)` 石块砸开后出现）

- **占位**：`1×1m` 格，整体包围盒约 `0.96 × 0.55 × 0.96m`（含露出地面的梯顶）。
- **几何组合**：
  1. **坑口深暗底**：`CircleGeometry(0.36, 24)` 或 `CylinderGeometry(0.36, 0.30, 0.30)`，`Y = -0.28 ~ -0.02`，由上 `#3A3330` 渐变到下 `#1F232B`，`roughness 1.0`。
  2. **圆润粘土石框**：8–10 颗 `DodecahedronGeometry(0.10–0.14, 1)` 压扁（`scale.y ≈ 0.6`）沿半径 `0.38m` 椭圆环错落排布，颜色 `#A39A8C` / `#8E867A` / `#9A9386`，`roughness 0.85`，相邻石块大小 ±15% 随机（格子哈希），外缘不超过 `0.48m`。
  3. **坑沿土唇**：`TorusGeometry(0.40, 0.05, 10, 28)` 压扁，`#6F5648`，衔接草地与石框。
  4. **旧木梯**：两根 `CylinderGeometry(0.022, 0.022, 0.85)` 侧梁，间距 `0.26m`，向 `+Z` 微倾 `8°`；4 根横档 `CylinderGeometry(0.016, 0.016, 0.26)` 绕 Z 转 `90°`，间距 `0.16m`；顶端露出坑口 `0.18–0.22m`，下端没入深暗底。颜色 `#8A5A3A`，暗部 `#774A30`，`roughness 0.75`。
  5. **小风灯（可选）**：坑口石框外侧一角，`0.10 × 0.16 × 0.10m`，框 `#774A30`，灯芯 `#FFC98A`，`emissive #FFC98A`，`emissiveIntensity 0.5`。

### 3.2 洞内可采矿石（`cave_ore` 旧铜矿 + `cave_crystal` 微光陶晶）

通用占位：单格阻挡物，碰撞盒 `0.92 × 0.92m`，视觉包围盒约 `0.72 × 0.58 × 0.72m`。

**A. 旧铜矿脉（`ore_clay_node` / `cave_ore`）**

| 状态 | 造型 | 颜色 / 材质 |
| --- | --- | --- |
| 未采 | 1 颗主岩 `DodecahedronGeometry(0.28, 1)` 压扁 `scale (1.15, 0.80, 1.0)`，`Y 0.22`；侧面 1–2 颗小岩；顶部与正面嵌 3–4 块圆角铜矿块 `DodecahedronGeometry(0.07–0.10, 0)` + 极轻 2 处铜绿点缀 | 岩 `#6E6A66` / `#57534F`（`roughness 0.85`）；旧铜矿脉 `#C8793E` / 亮部 `#D9925B`（`roughness 0.55`，`metalness 0.15`）；铜绿点缀 `#78A699`（面积 ≤ 8%） |
| 受击 | 整体 `scale (1.06, 0.90, 1.06)` 挤压 80ms 后回弹 140ms；掉 2–3 粒 `SphereGeometry(0.025)` 铜岩碎粒弹开 0.2m 后 300ms 缩小消失 | 受击瞬间颜色向 `#FFF1E0` 混 25%，持续 90ms |
| 采空 | 采完移除阻挡（或留低矮不可阻挡碎岩座 `#5E5A56`） | — |

**B. 微光晶簇（`ore_crystal_node` / `cave_crystal`）**

| 状态 | 造型 | 颜色 / 材质 |
| --- | --- | --- |
| 未采 | 暖陶土岩座 `DodecahedronGeometry(0.26, 1)` 压扁 `scale (1.15, 0.55, 1.05)`；其上 4–5 根圆头短切面晶柱 `CapsuleGeometry(0.038–0.055, 0.10–0.18)`，向外倾 `10–25°`，顶端圆润（**不用尖锐棱锥**） | 陶土底座 `#8E6A5C` / `#6E5449`（`roughness 0.85`）；晶柱 `#9FD3C7` / 亮部 `#C9ECE4`，`emissive #9FD3C7`、`emissiveIntensity 0.26`，`roughness 0.52` |
| 受击 | 同 A，另加晶柱 `emissiveIntensity` 短暂升至 `0.45` 后 200ms 回落 | — |
| 采空 | 采完移除阻挡 | — |

### 3.3 3 件 E1 叙事碎片（洞内拾取态 & 室内地板摆放态）

| # | 中文名 | 物品 ID | 程序化粘土造型（Three.js 几何体组合） | 违和细节（克制） | Hex 色板与材质 |
| --- | --- | --- | --- | --- | --- |
| 1 | 泥团子 | `relic_clay_ball` | 圆滚滚软泥球 `SphereGeometry(0.145, 24, 18)`，`scale (1.04, 0.90, 1.0)` 底部微压平（整体约 `0.30 × 0.26 × 0.29m`）；上半球正面偏斜嵌 3 个浅指压窝（`SphereGeometry(0.038)` 压入 `0.008m`） | 颜色与岛上泥土及「团团」一致，更光滑，3 处指印深浅几乎一样 | 主体 `#8C5A3C`，亮部 `#B07B56`，暗部/指印窝 `#6E4630`；`MeshStandardMaterial`，`roughness 0.65` |
| 2 | 小帐篷 | `relic_small_tent` | 微缩 A 字形手作粘土帐篷：屋脊篷身 `0.34 × 0.22 × 0.30m`，两根圆头木脊杆端头 `CylinderGeometry(0.014, 0.014, 0.34)`，四根压短角桩，正面 `+Z` 三角暗色门洞；**底部裙边横向外扩并压扁 `scale.y 0.85`** | 像把整座岛上的帐篷缩成掌心泥模并被手指从上方轻轻压过底部 | 篷布 `#E6D3B3`，橙陶饰边 `#C9784F`，木杆 `#8A5A3A`，门洞暗部 `#5E463F`；`roughness 0.82` |
| 3 | 一对碗 | `relic_pair_bowls` | 两只完全相同的干净小陶碗并排紧贴（间距 `0.018m`，整体 `0.34 × 0.10 × 0.16m`）；每只由 `LatheGeometry` 外径 `0.155m`、高 `0.095m` + 圆润碗沿 `TorusGeometry(0.072, 0.012)` 组成 | 两只碗大小、朝向、干净程度完全对称齐整，碗内一尘不染 | 碗身暖米釉 `#E4CDB0`，碗沿亮部 `#F2E2CC`，碗内阴影 `#C9AE8E`；`roughness 0.68` |

- **洞内拾取态**：`1.0×` 尺寸居格中心，`Y = 0.01`，朝 `+Z`；底部极淡暖色椭圆 `CircleGeometry(0.24)`，`#FFE2B0`，`opacity 0.10–0.16`，`depthWrite: false`；缓慢上下浮动 `±0.015m`（周期 `2.8s`）；玩家靠近 1 格内浮动停止、椭圆 `opacity` 升至 `0.22`。
- **室内地板摆放态（`plane: "floor"`）**：最长边 `0.30–0.34m`，高度 `≤ 0.26m`，放于室内地板顶面（`Y = 0.08`），朝 `+Z`；**不发光、不浮动**。

### 3.4 第 1 层主打怪「团团」

**造型**

- 主体：`SphereGeometry(0.30, 32, 24)`（多只同屏可用 `24×16`），`scale (1.0, 0.92, 1.0)`，约 `0.60 × 0.55 × 0.60m`，底部略压平贴地。
- 颜色：`#8C5A3C`（与 `PALETTE.dirt` 同色），暗部 `#6E4630`，`roughness 0.62`，`metalness 0`。
- 眼睛：两颗扁圆 `SphereGeometry(0.028)`，`#3A2A28`，位于 `+Z` 偏上；一只比另一只高 `0.008m` 且略偏外。
- 违和细节：
  1. 表面 5 个浅凹 `SphereGeometry(0.05)` 压入 `0.008–0.012m`，等角 `72°` 分布在上半球，`#835435`。
  2. 一侧 3 段细长压扁胶囊拼成的细裂纹（宽 `0.006m`），每 `9–14s` 随机一次 `emissive #C98A62` 从 `0 → 0.18 → 0`（总时长 `0.8s`）。

**程序化动画参数**

| 状态 | 参数 |
| --- | --- |
| 待机·微呼吸 | `scale.y = 0.92 × (1 + 0.025·sin(2πt/2.4s))`，`scale.x = scale.z = 1.0 × (1 − 0.015·sin(2πt/2.4s))` |
| 待机·微滚颤 | 绕随机水平轴轻摆 `±2.5°`（周期 `3.6s`）；每 `6–10s` 随机位移 `0.03m` 后回弹（`0.35s`） |
| 受击·挤压 | 受击轴 `scale 0.78`、垂直两轴 `1.12`（`70ms`）→ 回弹过冲 `1.06 / 0.96`（`120ms`）→ 回正（`140ms`） |
| 受击·发白 | 颜色向 `#FFF4E6` 混 `45%`（`60ms` 到达，`160ms` 退回） |
| 受击·震颤 | 沿垂直受击方向抖动 `±0.015m`，`28Hz`，持续 `0.18s` 线性衰减 |
| 消散·塌软 | `0–220ms`：`scale.y → 0.35`，`scale.x/z → 1.35`，颜色向 `#6F5648` 过渡 |
| 消散·弹散渐隐 | `180ms` 起 6–8 颗 `SphereGeometry(0.03–0.05)` `#8C5A3C` 水平弹出 `0.18–0.32m`（最高 `0.12m`）；`220–650ms` 粒子与主体同步 `scale → 0`；原地留 `0.30m` 浅色泥印 `#7C6153`，`1.5s` 淡出 |

---

## 4. UI 图标与地洞增量音效参数

### 4.1 256×256 粘土 UI 图标（5 张）

加载规则（`src/view/asset-cache.ts`）：`items.json` 的 `icon` 字段必须匹配 `/^item-[a-z0-9]+(?:-[a-z0-9]+)*$/`，文件按 `assets/icons/items/icon-${key}.png` 加载。

| # | 物品 ID | 中文名 | 目标仓库路径（Git LFS） | `items.json` `icon` 字段 |
| --- | --- | --- | --- | --- |
| 1 | `cave_ore` | 旧铜矿 | `public/assets/icons/items/icon-item-cave-ore.png` | `item-cave-ore` |
| 2 | `cave_crystal` | 微光陶晶 | `public/assets/icons/items/icon-item-cave-crystal.png` | `item-cave-crystal` |
| 3 | `relic_clay_ball` | 泥团子 | `public/assets/icons/items/icon-item-relic-clay-ball.png` | `item-relic-clay-ball` |
| 4 | `relic_small_tent` | 小帐篷 | `public/assets/icons/items/icon-item-relic-small-tent.png` | `item-relic-small-tent` |
| 5 | `relic_pair_bowls` | 一对碗 | `public/assets/icons/items/icon-item-relic-pair-bowls.png` | `item-relic-pair-bowls` |

### 4.2 地洞增量音效（4 条 OGG Vorbis，44.1kHz）

| # | 目标仓库路径（Git LFS） | 声道 / 时长 | 峰值 / RMS | 触发时机 | 播放参数建议 |
| --- | --- | --- | --- | --- | --- |
| 1 | `public/assets/audio/bgm/amb-cave-kiln.ogg` | 2ch / `15.00s` 无缝循环 | `-8.11` / `-22.05 dBFS` | 洞内常驻环境底噪 | `loop: true`，总线增益 `0.40–0.50`，进出洞 `0.5s` 与 `amb-sea-waves.ogg` 淡入淡出切换 |
| 2 | `public/assets/audio/sfx/sfx-tuantuan-hit.ogg` | 1ch / `0.18s` | `-3.91` / `-17.09 dBFS` | 锤子敲击「团团」命中 | `pitchJitter: 0.06`，`gain: 0.85`，`cooldownMs: 90` |
| 3 | `public/assets/audio/sfx/sfx-fragment-pickup.ogg` | 1ch / `0.44s` | `-4.44` / `-17.72 dBFS` | 拾取 3 件 E1 叙事碎片 | `pitchJitter: 0.02`，`gain: 0.78`，`cooldownMs: 200`，`singleInstance: true` |
| 4 | `public/assets/audio/sfx/sfx-ladder-step.ogg` | 1ch / `0.16s` | `-4.42` / `-19.55 dBFS` | 进出地洞踩木梯（黑屏可连播 2–3 步） | `pitchJitter: 0.04`，`gain: 0.75`，`cooldownMs: 110`；上梯可选 `playbackRate: 1.06` |
