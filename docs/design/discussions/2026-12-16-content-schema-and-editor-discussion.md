---
status: discussion
topic: content-schema-unified-storage-and-in-engine-editor
stage: 1-experience-brief
decisions: none
implementation: forbidden
approved-by: null
spec: null
plan: null
related:
  - docs/design/discussions/2026-12-16-seasons-and-crop-roster-discussion.md
  - docs/art/asset-manifest.md
  - docs/art/asset-specification.md
---

# 配置 Schema、统一存放与引擎内编辑器讨论稿

> STATUS: discussion — do not implement. 下面的问题都还没选定。本文件不授权修改 `game/Sim/`、`game/View/`、`game/Content/` 或新增编辑器插件。文中标「示例」的路径与字段名均用于讨论参考。

上位规格仍是开局节奏、对话黑板与第一圈。季节、作物、水壶、售货箱等玩法数值还在 `docs/design/discussions/2026-12-16-seasons-and-crop-roster-discussion.md`。那些字段一旦定稿，需要落进可校验的配置；本文件讨论怎么写 schema、配置放哪里、以及在 Godot 引擎里怎么改和怎么查错（尤其是引用 `game/Assets/` 时避免手打路径写错）。

## 要讨论的问题

1. 配置字段用什么形式描述（schema 写法），运行时与编辑器如何共用同一套校验。
2. 现有分散的 JSON 与即将增加的季节、作物、水壶、售货箱字段，如何统一存放与互相引用。
3. 「引擎内编辑器」落在 Godot 编辑器插件、运行时调试面板，还是两者都要；保存、校验、预览各做到哪一步。
4. 配置里引用图标、模型、立绘时，如何用选择器与校验避免写错路径或短名。

## 当前行为

- 内容目录是 `game/Content/`，目前四份手写 JSON：`items.json`、`balance.json`、`strings.zh.json`、`dialogues.json`。`AGENTS.md` 写明这里放物品、价格、生长天数和中文文案；同一轮不要有两个任务同时改同一个文件。
- 模拟从磁盘目录加载：`SimWorld` 调 `Balance.Load`、`GameText.Load`、`ItemCatalog.Load`，再 `DialogueBook.Load`（见 `game/Sim/SimWorld.cs`、`Balance.cs`、`Items.cs`、`DialogueFlow.cs`）。视图侧用 `ProjectSettings.GlobalizePath("res://Content")`（`game/View/IslandGame.cs`）。
- `items.json` 里物品有 `id`、`name`、`icon`（短名）、`maxStack`、`behaviors`；作物在同文件的 `crops` 数组，只有 `id`、`produce`、`growthDays`。种子行为用字符串引用作物 id（如 `"crop": "taro"`）。加载时解析行为类型，但**不**检查 `produce` / `crop` / `sources` 是否指向真实物品，也**不**检查 `icon` 短名是否在视图映射表里。
- 物品图标：配置写短名（`hoe`、`can`、`taro`），`ItemIcons.Resolve` 映射到 `IconKind`，再由 `UiIcon` 硬编码到 `res://Assets/Icons/...`（`game/View/UI/UiIcon.cs`）。正式 PNG / GLB 已在 `game/Assets/` 并走 LFS，清单见 `docs/art/asset-manifest.md`。配置本身几乎不写 `res://` 路径。
- 无 JSON Schema、无编辑器插件、无专门的内容编辑界面。运行时只有 `game/Debug/DebugBootstrap.cs` 的 ImGui 调试面板（发物品、跳日、改数值），不能编辑并写回 `Content/`。
- 仓库已有脱离 Godot 的静态检查入口：`npm run check`（`tools/scripts/check.mjs`）与 husky 触发的 `npm run precommit`（`tools/scripts/pre-commit.mjs`，见 `package.json`）。pre-commit 目前拦引擎二进制、过大文件、C# 格式与 `.uid` 旁路文件，**还不**校验 Content JSON 或资产引用。
- `balance.json` 仍有一份与 `items.json` 作物表重复意味的 `taroGrowthDays`；季节、跨季 n 天、水壶容量、售货箱规则、周一三五来船等尚未进任何 Content 文件。

## 证据与参考

- 加载与解析：`game/Sim/Items.cs`（`ItemCatalog.Load`、`ItemDef.Parse`、`ItemBehaviors`）、`game/Sim/Balance.cs`、`game/Sim/DialogueFlow.cs`（`DialogueBook.Load`）。
- 短名图标映射：`game/View/UI/UiIcon.cs` 的 `ItemIcons` 与 `IconKind`。
- 资产路径约定：`docs/art/asset-specification.md`、`docs/art/asset-manifest.md`（例如 `icon_item_*.png`、`held_*.glb`、`crop_taro_s*.glb`）。
- 即将需要配置的玩法字段方向：`docs/design/discussions/2026-12-16-seasons-and-crop-roster-discussion.md`（四季、跨季模式与 n、周一三五、售货箱、水壶档位）；那些结论未全部填完，本文件不替它们做决定。
- Godot 4 常见做法：EditorPlugin + Inspector / 自定义 Dock；或 `Resource` + `.tres`；或外部 JSON + JSON Schema。本仓库模拟层刻意不引用 Godot，因此 Content 若继续给 `Sim` 读，磁盘格式需要保持纯数据（JSON 或等价），不能变成只能在编辑器里反序列化的引擎 Resource，除非另做导出步骤。

## 备选方案

下面的数字与路径都是说明用的例子。

### Schema 写法

- **S1. 旁路 JSON Schema（`.schema.json`）+ C# 加载器双端校验。**  
  每个内容文件（或一族文件）有一份 JSON Schema，描述必填字段、枚举、`$ref` 到物品 id / 作物 id。编辑器保存前用同一套 schema 校验；`ItemCatalog.Load` 等在测试与启动时再跑一遍引用完整性（种子指向的作物存在、产物是物品、跨季 `n >= 0` 等）。代价：要维护 schema 与 C# 模型两处形状，改字段时两边都要动；好处：不绑 Godot，CI 与无头模式都能验。

- **S2. 以 C# 记录类型为唯一真源，由代码生成 JSON Schema 或编辑器表单。**  
  `CropDef`、`ItemDef` 等扩展字段（季节列表、`crossSeasonMode`、`crossSeasonDays` 等）写在 `game/Sim` 或新建的 `game/ContentModels`；schema / 编辑器 UI 从反射或源生成得到。代价：编辑器与生成管线更重；好处：字段只维护一处，和现有 `Parse` 风格接近。

- **S3. 改成 Godot `Resource`（`.tres` / `.res`）+ 原生 Inspector。**  
  字段用导出属性，资产引用用 `Texture2D` / `PackedScene` 插槽，引擎自带选资源。代价：`Sim` 不能直接读 `.tres`，需要导出 JSON 给模拟，或让模拟依赖 Godot——与「`game/Sim/` 纯 C#」冲突；双格式同步易漂。除非放弃纯模拟或接受导出步骤，否则与现状架构摩擦大。

已定方向：**磁盘保持 JSON 给 Sim**；S1 与 S2 都还可选，**不要**默认上 S3。校验必须能在无 Godot 进程下跑，并接到现有 npm check / pre-commit。

### 统一存放

- **L1. 仍在 `game/Content/`，按域拆文件，加总清单。**  
  示例（非规范）：`items/*.json` 或继续单文件；`crops.json`；`seasons.json`；`tools.json`（水壶档位）；`calendar.json`（开局星期、来船日）；`shipping.json`；`strings.zh.json`；`dialogues.json`；根上 `manifest.json` 列出要加载的文件。旧的 `items.json` 里作物段迁出。代价：加载器要改成读多文件并做跨文件引用检查；好处：季节讨论定稿后有明确落点，减少单文件合并冲突（呼应 `AGENTS.md`「不要同时改同一文件」）。

- **L2. `game/Content/` 只放玩法数据，文案与对话分目录。**  
  例如 `game/Content/data/` 与 `game/Content/locale/zh/`。代价：路径约定变多；好处：翻译与数值任务更少抢同一文件。

- **L3. 数据进 `game/Assets/Content/`，与美术同一 `res://` 树。**  
  编辑器选资源更统一。代价：Content 与 LFS 资产混放，Sim 测试要指向新路径；和现有 `res://Content` 习惯不一致。

推荐讨论偏向：**L1**（域拆分 + manifest），文案是否再拆（L2）可单列未决。

### 引擎内编辑器

- **E1. Godot EditorPlugin（Dock）。**  
  在编辑器里打开「内容」面板：列表物品/作物/季节，表单改字段，资产字段用文件系统或过滤后的 `res://Assets/...` 下拉。保存写回 `game/Content/*.json`，保存时跑 schema 与引用校验，错误列在面板上。代价：要写 C# EditorPlugin、只在编辑器程序集里引用 Godot 编辑器 API；要约定「从仓库打开 `game/` 工程」即可用。好处：真正在引擎内改数，改资产时能顺手改引用，和「避免写错资产路径」最贴。

- **E2. 运行时 ImGui「内容编辑」页（扩 `DebugBootstrap`）。**  
  游玩或 F1 里改表并写回磁盘。代价：游玩中改配置与热重载、权限、误保存纠缠；资产浏览比编辑器 FileSystem 弱。好处：实现快，和现有调试面板同栈。

- **E3. E1 + 只读的运行时检查。**  
  编辑只在 EditorPlugin；运行时 / 测试只校验并报错，不写回。代价：两处都要能跑同一套校验库（纯 C#，放在 Sim 或共享项目）。好处：职责清晰，符合「Sim 可无头测」。

推荐讨论偏向：**E3**（编辑器可写，运行时只验）。

### 资产引用如何避免写错

当前短名 `icon: "taro"` 与真实文件 `res://Assets/Icons/Items/icon_item_taro.png` 之间靠手写映射，新作物容易漏映射却只显示惊叹号图标。

- **A1. 配置改存 `res://` 路径；编辑器用资源选择器；校验文件存在。**  
  示例字段：`iconPath`、`heldModelPath`、`cropStagePaths[]`。Sim 可只存字符串，不加载纹理；View 按路径 `GD.Load`。代价：要迁现有短名，或短期双写。

- **A2. 配置仍存逻辑 id / 短名；另有一份 `asset_map.json`（或写在 manifest）把 id 映到路径；编辑器对「目标下拉」只列出 `Assets/Icons/Items` 等目录里的文件。**  
  校验：每个被引用的 id 在 map 里有条目，且路径存在。代价：多一张表；好处：Sim 继续面对稳定 id，路径变更只改 map。

- **A3. 命名约定生成：物品 id `taro` → 自动期望 `icon_item_taro.png`、`held_taro.glb`。**  
  编辑器与校验按约定查文件，缺了就报。代价：命名必须严格，例外（如 `watering_can` → `icon_item_watering_can`）要有 override 表。好处：少填字段。

可与季节稿中的作物阶段模型一起考虑：沙芋已有 `crop_taro_s0_sprout.glb` … `s4_mature.glb`（清单已列），新作物若跟同一约定，A3 很省事；例外再用 A2 覆盖。

### Schema 里和季节稿相关的字段形状（示例，非定稿）

仅说明「schema 要能表达什么」，数值仍以季节讨论稿结论为准：

```json
{
  "id": "taro",
  "produce": "taro",
  "growthDays": 4,
  "seasons": ["spring", "summer"],
  "crossSeason": { "mode": "withinDays", "days": 0 }
}
```

`mode` 示例枚举：`allowFinish`（允许跨季长完）、`withinDays`（新季节 n 天内；`days: 0` 即换季当天枯死）。水壶档位、来船星期、售货箱规则会是别的文件里的对象。字段名、枚举字符串、是否与 `balance.json` 合并，都还没定。

## 非目标

本文件不选定任何季节数值、作物价格、来船日或售货箱结算时点（那些仍在季节讨论稿）。不讨论玩家可见的「模组工坊」或给玩家的创意工坊编辑器。不把 `game/Sim/` 改成引用 Godot。不在本讨论授权迁移现有 JSON 或编写 EditorPlugin。不做自动从 Blender 导入管线。

## 未决问题

1. Schema 形状以 **S1**（旁路 JSON Schema）还是 **S2**（C# 真源生成 schema）为主？两者都服从「磁盘仍是 JSON、校验可脱离引擎」；不选 S3。
2. 存放采用 **L1**（`game/Content/` 按域拆分 + manifest）、**L2**（data / locale 再拆），还是 **L3**？现有四份 JSON 是否同一轮迁完，还是先加新文件、旧文件随后再拆？
3. 人性化 UI 落在 Godot EditorPlugin（E1/E3）已定方向。第一版要不要「保存后热重载正在跑的游戏」？运行时 ImGui（E2）是否明确不做内容写回？
4. 资产引用采用 **A1**、**A2**、**A3**，还是 A3 为主、A2 补例外？
5. `npm run check` 与 `precommit` 是暂存区里有 Content 才跑，还是每次提交都全量跑？校验失败已经定为：编辑器禁止保存，手改文件由 hook 拒绝提交。
6. 共享校验代码放在哪里：扩 `game/Sim`、新建无 Godot 依赖的类库（如 `game/ContentValidation` 或 `tools` 下的 `dotnet` 工具项目），好让 `dotnet run` / `npm run check` 直接调用？
7. 中文显示名继续 `items.json` 的 `name` 与 `strings.zh.json` 两处，还是统一进 locale？
8. 覆盖范围已经定为「能配置的都进配置」（见结论）。季节、作物价格、来船日等数值仍以季节讨论稿为准，本文件只要求 schema 和编辑器能装下它们。

## 结论（部分）

以下已选。其余问题还没选，本文件保持 `STATUS: discussion`。

- **磁盘格式是文本 JSON**（或同族纯文本数据）。人对着改的是人性化 UI；UI 读写的仍是这些 JSON，不是 Godot `.tres` 作为真源。否定 S3 作为主存放。
- **校验逻辑必须能脱离 Godot 单独执行**：同一套规则供（1）命令行静态检查、（2）git hook（接到现有 `npm run check` / `precommit` 链路）、（3）引擎内编辑器保存前拦截。不依赖启动游戏或打开编辑器才能验。
- **引擎内编辑器**提供易用表单与资产选择，写回 JSON；运行时调试面板不承担「正式改 Content 并提交」的职责（与 E3 一致：编辑器可写，运行时侧以校验/只读为主）。
- **两道门**：编辑器里校验失败（含写不出去的不合法形状）就**阻止保存**，磁盘上的 JSON 保持上一次合法内容。绕过 UI、直接改文件导致 JSON 格式不合法或校验失败的，由 git hook 拒绝这次提交。命令行静态检查用同一套规则。
- **能配置的都进配置**，不先做「只含物品和作物」的子集。包括：现有 `items.json`、`balance.json`、`strings.zh.json`、`dialogues.json` 里的字段；地图尺寸、地形区块、帐篷 / 船 / 钓鱼点 / 果丛这些现在写在 `SimWorld` 里的坐标（约 `game/Sim/SimWorld.cs` 的 `Width`、`TentCell`、`Build` 地形区间）；商人出现规律、斧头上架的天数和金币门槛（现在在 `DialogueFlow.AxeOffered` 与星期计算里）；物品图标、作物阶段、场景道具指向的资产（现在是 `UiIcon`、`Props`、`IslandGame` 里的 `res://Assets/...` 字符串）。季节、跨季 n、水壶、售货箱等一旦在季节讨论稿定稿，也走同一套 schema 和编辑器，而不是再写进 C# 常量。
- **仍是代码、不进这套配置**：浇水与生长怎么结算、晕倒、存档结构、相机角度、界面像素、配色。这些改的是规则或画面实现，不是策划填的表。
- 具体用 S1 还是 S2、目录怎么拆、资产引用 A1/A2/A3、hook 是仅在暂存了 Content 时跑还是每次全量跑，见未决问题。规格在这几条选定前不能写。
