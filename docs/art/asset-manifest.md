# fafagame 资产需求总清单（当前闭环与近期开发计划）

本清单与 [`asset-specification.md`](./asset-specification.md) 配套使用。P1、P2 仍是讨论中的计划，先不要按已定规则生产。鸡舍、牛棚、温室按 P4 交付，P3 里对应的三行尺寸作废。出货箱以 P3 为准。

## 交付状态（2026-12-17）

P3、P4 本批新增 **263 个 GLB、78 张 PNG**。季节作物、升级工具、洒水器、池塘、出货箱、帐篷内外、物品图标，以及鸡舍、牛棚、温室的外观、室内、木牌围绳、施工架和摆放虚影已接入。作物按地块所需阶段加载；同一阶段共享资源。再生期间显示最后一个未熟阶段。

开局地图只有帐篷和出货箱。鸡舍、牛棚、温室按建筑实例摆放，占地分别是 3×2、4×2、4×3，门朝南。虚影、木牌围绳和施工架按目标占地从 4×2 样板拉伸。不要把整栋建筑缩成一格，也不要盖住户外耕地。

木屋外壳、木屋室内，以及木椅、木桌、壁灯、挂画还没有模型。画面先用粘土块占位，商店图标暂时共用干草图标。不要把这些写成已经入库。

P0 已随 [PR #8](https://github.com/ZhiruiLi/fafagame/pull/8) 入库，并接到 `src/view`。实收 **29 个 `.glb`、29 张 `.png`**，全部走 Git LFS。初稿按 27 / 25 估算，少算了地面贴图和主按钮的悬停、按下、禁用三态；这四张图也在库里，见下方「P0 实收补充」。

抽样量过的包围盒与清单一致：农夫 `0.65×1.25×0.60m`，商人 `0.68×1.28×0.62m`，商船 `1.85×1.55×1.05m`。农夫动画是 `idle`、`walk`、`swing`、`fish_cast`、`fish_wait`、`fish_pull`，挂点是 `Socket_HandR`、`Socket_Back`；商人动画是 `idle`、`talk`。

接入位置：`src/view/asset-cache.ts` 与 `src/view/props.ts`（`PropFactory`、`FarmerView`）读模型，`src/view/ui/ui-icon.ts` 读物品和 HUD 图标，`src/view/ui/ui-theme.ts`（`UiSkinCache`）读九宫格，`src/view/island-game.ts`（`IslandGame.buildGround`）读地面贴图。

---

## 统计总览

| 优先级 | 阶段定位                                                                 | 3D 模型（`.glb`） | 2D 图标/立绘/UI（`.png`） | 音频（`.ogg`，可选增强） | 状态                                   |
| ------ | ------------------------------------------------------------------------ | ----------------- | ------------------------- | ------------------------ | -------------------------------------- |
| **P0** | 当前第一圈种田/采集/钓鱼/商船/背包闭环                                   | 29 项             | 29 项                     | —                        | 已入库并接入                           |
| **P1** | 近期计划：对话演出、黑板任务系统、斧头商品与砍树开图                     | 8 项              | 11 项                     | 10 项（核心交互音效）    | 待生产，玩法未定                       |
| **P2** | 中期路线图：地洞采矿与防身武器（第 1 层 MVP 已锁定，见下方 Cave MVP 节） | 见下方 P2 表      | 见下方 P2 / Cave MVP 表   | 见下方 P2 / Cave MVP 表  | 部分锁定（MVP 图标与音效已产出待入库） |
| **P3** | 已定规格：季节作物、洒水器、工具升级和养殖                               | 252 项            | 74 项                     | —                        | 已交付，部分接入                       |
| **P4** | 已批准规格：建筑门洞、商人下单建造、工地与独立室内                       | 11 项             | 4 项                      | —                        | 已交付，已接入                         |

---

## P0：当前第一圈核心资产（已入库并接入）

### P0-A. 3D 角色与 NPC（`public/assets/models/characters/`）

| 资产路径                                           | 对应逻辑/代码                                                          | 尺寸与面数规格                                                                                                                                       | 画面效果与造型细节描述                                                                                                                                                                                                                                                     |
| -------------------------------------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `public/assets/models/characters/char-farmer.glb`  | 主角农夫（`FarmerView`）                                               | 包围盒 `0.65×1.25×0.60m`；`2,000–3,800 tris`；含 `Socket_HandR`、`Socket_Back`；动作：`idle`, `walk`, `swing`, `fish_cast`, `fish_wait`, `fish_pull` | 2.5 头身圆润手作粘土风岛屿农夫。头戴宽檐编织草帽（帽檐微翘，系一圈陶土橙 `#D4845A` 布带），圆脸暖肤色（`#F2D2B6`）配豆豆眼与淡珊瑚红脸颊；身穿叶绿（`#6FA86A`）短袖工装衬衣与卡其棕背带短裤，脚穿圆头泥棕短靴。整体轮廓敦实可爱，从 `40°` 斜上方俯视时草帽与肩部层次分明。 |
| `public/assets/models/characters/npc-merchant.glb` | 远航商人（原嵌在 `PropFactory.boat` 内，建议独立以便站船头或码头对话） | 包围盒 `0.68×1.28×0.62m`；`1,800–3,500 tris`；动作：`idle`, `talk`                                                                                   | 圆润粘土风海岛行商。头戴深海蓝（`#2E6C8A`）船长软帽（帽徽点缀暖金小锚），留小撮整洁白胡须或爽朗笑脸；身穿蔚蓝（`#4C8DAB`）航海短披肩与米白内衬，腰挂小算盘与黄铜钱袋。站在船头时色彩与木船形成鲜明对比，一眼能认出是可交易 NPC。                                           |

### P0-B. 3D 手持物与背负装备（`public/assets/models/held/`）

> 所有 `held_*` 原点位于握柄中心 `(0,0,0)`；`equip_*` 原点位于贴背中心 `(0,0,0)`。

| 资产路径                                          | 对应物品 ID（`items.json`）             | 尺寸与面数规格                           | 画面效果与造型细节描述                                                                                                                       |
| ------------------------------------------------- | --------------------------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `public/assets/models/held/held-hoe.glb`          | `hoe`（锄头）                           | 长 `0.62m`，刃宽 `0.20m`；`220–450 tris` | Q 版加粗圆角木柄锄头。温润原木手柄（`#8A5A3A`）略带自然弧度，前端套深暖铁灰色（`#3A2A28`）宽扁钝角锄刃，刃口微带浅灰磨砂高光边，厚实易辨认。 |
| `public/assets/models/held/held-watering-can.glb` | `watering_can`（水壶）                  | `0.30×0.28×0.22m`；`300–550 tris`        | 圆肚海蓝色（`#4C8DAB`）园艺浇水壶，带弧形深蓝提手（`#2E6C8A`）与向前上方扬起的圆莲蓬喷头（喷头面点缀浅水蓝 `#8EC9D4`）。造型饱满像小胖鸟。   |
| `public/assets/models/held/held-fishing-rod.glb`  | `fishing_rod`（钓竿）                   | 长 `0.82m`；`250–500 tris`               | 暖棕竹节木钓竿，竿柄裹米白棉绳防滑握把，侧面带一个小巧黄铜绕线轮，竿尖微微弯曲并垂下一小段钓线连接红白小浮漂。                               |
| `public/assets/models/held/held-taro-seed.glb`    | `taro_seed`（沙芋种子）                 | `0.20×0.24×0.16m`；`180–350 tris`        | 扎口的粗麻布小种子袋（暖沙棕 `#C89B68`），袋口麻绳系结，露出两片嫩绿小芽尖（`#8FBF78`），袋身正面印简化绿芽图案。                            |
| `public/assets/models/held/held-fruit.glb`        | `fruit`（果子）                         | `0.18×0.20×0.18m`；`160–320 tris`        | 一颗饱满圆润的热带珊瑚红野果（`#E06A4A`），顶部带两片翠绿圆叶（`#6FA86A`）与短短果蒂，果皮有一抹暖橙柔和过渡。                               |
| `public/assets/models/held/held-fish.glb`         | `fish`（鱼）                            | `0.16×0.26×0.10m`；`200–380 tris`        | 肥嘟嘟的海岛青蓝色小海鱼（背部 `#2E6C8A`、腹部暖白、侧鳍 `#4C8DAB`），尾巴呈圆扇形微翘，圆眼睛呆萌清晰。                                     |
| `public/assets/models/held/held-taro.glb`         | `taro`（沙芋）                          | `0.22×0.26×0.22m`；`220–400 tris`        | 丰收的饱满沙芋块茎：下半部是陶土暖橙偏紫褐（`#D4845A`）的圆胖块根，带两三道环状浅纹；顶部簇生两片宽大心形绿叶（`#6FA86A`）。                 |
| `public/assets/models/held/held-satchel.glb`      | `satchel`（行囊手持态）                 | `0.24×0.24×0.16m`；`250–450 tris`        | 手提展示态的软皮帆布行囊，暖棕皮面配陶土橙翻盖与一枚圆润黄铜搭扣。                                                                           |
| `public/assets/models/held/equip-satchel.glb`     | `satchel`（行囊背负态，`EquippedPack`） | `0.36×0.38×0.22m`；`320–600 tris`        | 背在农夫背后的旅行行囊。圆鼓鼓的暖棕皮革包身，上方捆着一卷米白小睡垫（`#F4E2C4`），翻盖配陶土橙包边与黄铜方扣，侧面有一个小侧袋。            |

### P0-C. 3D 作物多阶段模型（`public/assets/models/crops/`）

> 沙芋共 5 个生长阶段（`growth = 0..4`）。**关键验收点**：不依赖地面数字，玩家仅凭轮廓和色彩就能一眼区分每一步长势与可收获态。

| 资产路径                                               | 对应阶段             | 尺寸与面数规格                    | 画面效果与造型细节描述                                                                                                                                                          |
| ------------------------------------------------------ | -------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `public/assets/models/crops/crop-taro-s0-sprout.glb`   | 阶段 0（刚种下）     | `0.32×0.16×0.32m`；`120–240 tris` | 土垄中央微微隆起两粒浅米色种芽壳，冒出一对小巧嫩黄绿（`#C4D39A`）卷曲初生小芽，贴近地面，体量最小。                                                                             |
| `public/assets/models/crops/crop-taro-s1-seedling.glb` | 阶段 1（幼苗）       | `0.42×0.26×0.42m`；`160–300 tris` | 长出两片舒展的圆润小心形叶片（亮叶绿 `#8FBF78`），叶柄纤细挺立，呈对称「Y」字微张轮廓。                                                                                         |
| `public/assets/models/crops/crop-taro-s2-leafy.glb`    | 阶段 2（成株展叶）   | `0.56×0.38×0.56m`；`240–420 tris` | 4 片厚实宽大的芋叶向外呈莲座状散开（主叶 `#6FA86A`、内层新叶 `#8FBF78`），叶片带明显中央浅色叶脉凹槽，覆盖大半格耕地。                                                          |
| `public/assets/models/crops/crop-taro-s3-budding.glb`  | 阶段 3（临近成熟）   | `0.66×0.48×0.66m`；`300–520 tris` | 5–6 片茂盛深绿大芋叶（`#4E7A4C` 与 `#6FA86A` 交错），根部泥土明显被顶裂鼓起，株丛中心抽出一支米黄色（`#F4E2C4`）圆锥小花苞，预示次日成熟。                                      |
| `public/assets/models/crops/crop-taro-s4-mature.glb`   | 阶段 4（成熟可收获） | `0.72×0.56×0.72m`；`350–600 tris` | **高辨识度丰收态**：饱满圆胖的陶土橙褐色沙芋块茎（`#D4845A`）大半截破土而出，表皮带柔和环纹；上方宽大芋叶向外低垂让出视觉中心，叶尖泛暖金色泽，顶端盛开一朵暖奶油色小佛焰苞花。 |

### P0-D. 3D 地块、建筑与岛屿环境（`public/assets/models/props/` & `Environment/`）

| 资产路径                                                    | 对应场景元素                                     | 尺寸与面数规格                        | 画面效果与造型细节描述                                                                                                                                                             |
| ----------------------------------------------------------- | ------------------------------------------------ | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `public/assets/models/environment/tile-soil-untilled.glb`   | 未翻耕可耕地（`PropFactory.plot(false, false)`） | `0.92×0.04×0.92m`；`100–220 tris`     | 一块略软的浅褐沙壤方块（`#AE8E63`），四角做圆润过渡，边缘点缀两三颗圆润小沙砾与极淡野草芽，提示玩家「这块地可以锄」。                                                              |
| `public/assets/models/environment/tile-soil-tilled-dry.glb` | 已耕干土（`PropFactory.plot(true, false)`）      | `0.90×0.10×0.90m`；`220–450 tris`     | 翻耕整齐的三道圆润泥土垄（暖干土棕 `#8C5A3C`，垄沟稍深 `#774A30`），外缘像手工捏出的软陶土盘，表面哑光干燥。                                                                       |
| `public/assets/models/environment/tile-soil-tilled-wet.glb` | 已浇水湿土（`PropFactory.plot(true, true)`）     | `0.90×0.10×0.90m`；`220–450 tris`     | 与干土同轮廓但色泽明显深沉湿润（深巧克力褐 `#5E4638`，沟底 `#49352A`），粗糙度降低略带微弱水润反光，垄间点缀两滴浅蓝晶莹水珠造型。                                                 |
| `public/assets/models/props/prop-berry-bush-empty.glb`      | 已采摘野果丛（`PropFactory.bush(false)`）        | `0.78×0.58×0.78m`；`300–600 tris`     | 三四团圆润饱满的粘土球状灌木叶簇叠合（深浅叶绿 `#4E7A4C` / `#6FA86A` / `#8FBF78`），底部露出短粗暖棕枝干，叶间干净无果。                                                           |
| `public/assets/models/props/prop-berry-bush-full.glb`       | 结果态野果丛（`PropFactory.bush(true)`）         | `0.78×0.60×0.78m`；`400–750 tris`     | 在同款绿叶灌木朝向镜头的正前上方表面，均匀点缀 5–6 颗圆滚滚的珊瑚红与暖橙浆果（`#E06A4A` / `#D4845A`），红绿对比强烈，远看即知可采摘。                                             |
| `public/assets/models/props/prop-tent.glb`                  | 露营帐篷（`propTent`）                           | `1.15×1.05×1.15m`；`800–1,800 tris`   | 温馨的海岛露营三角帆布帐篷。米白厚帆布主体（`#F4E2C4`），两侧用圆木桩与麻绳拉紧；正面（`+Z`）卷起陶土橙（`#D4845A`）门帘，露出里面松软的拼布睡垫，门口木杆上挂一盏暖黄小露营马灯。 |
| `public/assets/models/props/prop-merchant-boat.glb`         | 海边商船（`PropFactory.boat` 船体）              | `1.85×1.55×1.05m`；`1,400–2,800 tris` | 圆润厚木板拼成的单桅小帆船（船身暖棕 `#8A5A3A`，船舷陶土橙与米白漆条装饰）。竖立原木桅杆挂微鼓的米白横帆（`#F4E2C4`），甲板上整齐堆放两只小木货箱、麻布种子袋与盘好的缆绳。        |
| `public/assets/models/props/prop-fishing-pier.glb`          | 海边木栈桥（`propFishingPier`）                  | `0.85×0.45×1.20m`；`500–1,100 tris`   | 由 5–6 块圆角厚木板横向铺成的海边短栈桥，两侧四根原木桩立于水中，桥头右侧立一根缠着麻绳的系船木桩并靠着一只小木水桶。                                                              |
| `public/assets/models/props/fx-bobber.glb`                  | 钓鱼浮漂（`this.bobber`）                        | `0.14×0.20×0.14m`；`120–240 tris`     | 经典上白下珊瑚红（`#FFF8EC` + `#E06A4A`）水滴形圆润浮漂，顶端带一小截深褐细标杆，在海面上清晰醒目。                                                                                |
| `public/assets/models/environment/env-island-tree-a.glb`    | 边界树墙变体 A（阔叶圆冠树）                     | `1.10×1.75×1.10m`；`500–1,000 tris`   | 微弯暖棕树干（`#8A5A3A`），树冠由三团大小错落的圆润粘土绿叶团组成（顶部受光亮绿 `#8FBF78`，中部 `#6FA86A`，底部背光 `#4E7A4C`）。                                                  |
| `public/assets/models/environment/env-island-tree-b.glb`    | 边界树墙变体 B（海岛椰林风圆树）                 | `1.15×1.90×1.15m`；`550–1,100 tris`   | 略高挑微倾的环纹棕木树干，顶部五片厚实圆润如香蕉叶/椰叶的宽叶呈星形垂落，树心藏两颗小棕果，丰富海岛海岸气氛。                                                                      |
| `public/assets/models/environment/env-island-tree-c.glb`    | 边界树墙变体 C（双层松软林木）                   | `1.00×1.55×1.00m`；`450–900 tris`     | 较矮胖的双层圆锥叠球树冠（偏翠绿与暖黄绿点缀），用于与 A/B 混排消除边界树墙的机械阵列感。                                                                                          |
| `public/assets/models/environment/env-beach-deco.glb`       | 沙滩贝壳与海星组（替换沙滩扁球）                 | `0.55×0.08×0.55m`；`150–350 tris`     | 平铺于沙面的一组微缩海岸点缀：一枚暖白扇贝壳（`#F4E2C4`）、一只陶土粉小海星（`#D4845A`）与两颗圆润浅灰鹅卵石。                                                                     |

### P0-E. 2D 物品图标与 HUD 图标（`public/assets/icons/`）

> 全部为 **`256 × 256 px` 透明背景 RGBA PNG**，四周留 `22 px` 安全边距，左上 `45°` 暖光，深暖褐 `#3A2A28` 圆润描边。

| 资产路径                                               | 对应 `IconKind` / `items.json`           | 画面效果与构图描述                                                                                     |
| ------------------------------------------------------ | ---------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `public/assets/icons/items/icon-item-hoe.png`          | `IconKind.Hoe` / `icon: "hoe"`           | `45°` 对角放置的圆润木柄锄头：左下暖棕木柄带木纹高光，右上厚实深铁灰弯锄头刃，刃口一抹浅亮边。         |
| `public/assets/icons/items/icon-item-watering-can.png` | `IconKind.Can` / `icon: "can"`           | 朝右上方倾斜的海蓝色圆肚浇水壶，上方弯梁提手，右侧圆喷头带两小点晶莹水珠点缀。                         |
| `public/assets/icons/items/icon-item-fishing-rod.png`  | `IconKind.Rod` / `icon: "rod"`           | `45°` 对角竹木钓竿，带小巧黄铜线轮，右上竿尖垂下一根细线悬着醒目的红白圆浮漂。                         |
| `public/assets/icons/items/icon-item-taro-seed.png`    | `IconKind.Seed` / `icon: "seed"`         | 鼓鼓的浅棕粗麻布种子袋，麻绳束口，袋口探出两片鲜亮嫩绿芽叶，袋面画有一枚浅色小芋头印记。               |
| `public/assets/icons/items/icon-item-fruit.png`        | `IconKind.Fruit` / `icon: "fruit"`       | 圆润饱满的珊瑚红热带浆果，果面左上带柔和暖粉高光斑，顶端两片舒展绿叶。                                 |
| `public/assets/icons/items/icon-item-fish.png`         | `IconKind.Fish` / `icon: "fish"`         | 略呈弧形跃起姿态的蔚蓝胖海鱼，银白圆肚、深蓝尾鳍与背鳍，大眼睛神采奕奕。                               |
| `public/assets/icons/items/icon-item-taro.png`         | `IconKind.Taro` / `icon: "taro"`         | 下圆上尖的饱满陶土橙褐沙芋块根，表面两道自然浅横纹，顶部簇生三片鲜绿心形芋叶。                         |
| `public/assets/icons/items/icon-item-satchel.png`      | `IconKind.Bag` / `icon: "bag"`           | 斜侧视角的暖棕皮革斜挎行囊，陶土橙翻盖配闪亮黄铜圆扣与肩带，饱满立体。                                 |
| `public/assets/icons/ui/icon-ui-empty-hand.png`        | `IconKind.Hand`（手持槽空态剪影）        | 圆润温和的五指微张小手套/手掌剪影（单色暖棕 `#8A5A3A` 偏柔和色调，便于 UI 叠半透明作为空手占位底纹）。 |
| `public/assets/icons/ui/icon-ui-lock.png`              | `IconKind.Lock`（未解锁行囊槽）          | 圆滚滚的复古黄铜/暗木挂锁图标，半圆锁梁配带钥匙孔的圆角方形锁体。                                      |
| `public/assets/icons/ui/icon-ui-coin.png`              | `IconKind.Coin`（金币）                  | 暖金色（`#E3A93B` / `#F7CA65`）厚圆金币，内圈压印简洁海浪或小芽纹章，左上边缘有清脆高光点。            |
| `public/assets/icons/ui/icon-ui-stamina.png`           | `IconKind.Stamina`（体力活力标）         | 两片交叠舒展的饱满翠绿活力嫩叶（`#6FA86A` / `#86C278`），带清晨露珠高光，象征充沛体力。                |
| `public/assets/icons/ui/icon-ui-sun.png`               | `IconKind.Sun`（白昼状态）               | 暖金圆润小太阳，周围环绕 8 枚圆角水滴状暖橙光芒（`#E2A24B`），温暖柔和不刺眼。                         |
| `public/assets/icons/ui/icon-ui-moon.png`              | `IconKind.Moon`（夜晚状态）              | 奶油金弯弯新月（`#F2C96B`），弯月怀中点缀一颗小巧四角暖白星点。                                        |
| `public/assets/icons/ui/icon-ui-merchant.png`          | `IconKind.Merchant`（商船/商人标）       | 戴深蓝海员帽的商人笑脸小徽章（或带白帆的小木船徽章），用于商店标题与靠近商船的世界提示。               |
| `public/assets/icons/ui/icon-ui-tent.png`              | `IconKind.Tent`（帐篷休息标）            | 米白三角露营帐篷配陶土橙敞开门帘，右上角带一小枚安睡月亮符号。                                         |
| `public/assets/icons/ui/icon-ui-alert.png`             | `IconKind.Alert`（初见引导/咬钩提示）    | 珊瑚红圆章底配饱满奶白色圆头感叹号，醒目亲切。                                                         |
| `public/assets/icons/ui/icon-app-logo.png`             | 窗口/工程图标（网页 favicon / 应用图标） | `512 × 512 px`：海蓝色圆角底板上是一座微缩粘土沙洲小岛，岛上长着一株饱满沙芋与一顶小帐篷。             |

### P0-F. 2D 对话立绘与 UI 皮肤底图（`public/assets/ui/`）

| 资产路径                                                   | 用途                           | 规格参数                              | 画面效果描述                                                                                                                              |
| ---------------------------------------------------------- | ------------------------------ | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `public/assets/ui/portraits/portrait-merchant-default.png` | 商船对话弹窗左侧半身立绘       | `512 × 512 px` RGBA PNG               | 远航商人胸部以上 `3/4` 朝右半身像，头戴深蓝船长帽、披蔚蓝航海披肩，神情温和友善、一手轻抚胡须或托着种子袋，手作粘土厚涂质感。             |
| `public/assets/ui/panels/ui-panel-wood-paper.png`          | 背包/商店/对话通用大窗底板     | `256 × 256 px` 九宫格（边距 `32 px`） | 外圈是温润圆角浅橡木边框（`#C7AA84` 带深木底沿 `#4B362C`），内部是柔和米白手工羊皮纸面（`#FFF8EC`），无杂乱污渍以确保深褐文字极高可读性。 |
| `public/assets/ui/panels/ui-slot-empty.png`                | 物品栏/背包空槽底框            | `128 × 128 px` 九宫格（边距 `20 px`） | 内凹感暖米色方格（`#EDE0C8`），上沿带极轻内阴影，边缘圆润木色细框，呈现「等待放入物品的凹槽」。                                           |
| `public/assets/ui/panels/ui-slot-filled.png`               | 物品栏/背包有物品槽底框        | `128 × 128 px` 九宫格（边距 `20 px`） | 微凸亮面奶油纸方格（`#FFF8EC`），带清晰暖棕边框与底部轻微立体厚度，托起彩色物品图标。                                                     |
| `public/assets/ui/panels/ui-slot-selected.png`             | 当前选中槽高亮外框             | `128 × 128 px` 九宫格（边距 `24 px`） | 醒目的朱红陶土色（`#D44F33`）圆角加粗选框，四角略做木艺卡扣切角，内部暖亮底（`#FFFDF6`），一眼锁定当前手持格。                            |
| `public/assets/ui/panels/ui-btn-primary.png`               | 主操作按钮（继续、可买、全卖） | `128 × 64 px` 九宫格（左右 `24 px`）  | 饱满陶土暖橙按钮（`#D4845A`），底部带 `5 px` 深陶土立体厚边（`#B5653E`），顶部柔和亮边，像一枚温润陶土按键。                              |
| `public/assets/ui/panels/ui-stamina-frame.png`             | 右下角竖向体力柱外框           | `64 × 192 px` RGBA PNG                | 圆角胶囊形透明玻璃/木托体力管外框，上下两端为温润木质封帽，管壁带 4 道浅色刻度横线，内部留透明通道供绿色/橙色/红色体力液柱动态填充。      |

### P0 实收补充（初稿未单列）

| 资产路径                                                   | 用途                                                                | 规格参数                             | 画面效果描述                                               |
| ---------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------ | ---------------------------------------------------------- |
| `public/assets/textures/environment/tex-island-ground.png` | 岛面地面，`IslandGame.buildGround` 按每米 96 纹素铺在耕地和沙滩之间 | `2048 × 1536 px`                     | 浅沙与浅草相接的岛面，让林缘、草地和沙滩在斜俯视下能分开。 |
| `public/assets/ui/panels/ui-btn-primary-hover.png`         | 主按钮悬停态                                                        | `128 × 64 px` 九宫格（左右 `24 px`） | 与默认陶土按钮同形，表面更亮。                             |
| `public/assets/ui/panels/ui-btn-primary-pressed.png`       | 主按钮按下态                                                        | `128 × 64 px` 九宫格（左右 `24 px`） | 与默认陶土按钮同形，厚边被压平。                           |
| `public/assets/ui/panels/ui-btn-primary-disabled.png`      | 主按钮禁用态                                                        | `128 × 64 px` 九宫格（左右 `24 px`） | 与默认陶土按钮同形，颜色发灰，表示现在不能点。             |

---

## P1：近期开发计划资产（对话剧情、黑板任务系统、斧头商品与区域开拓）

> 对应文档：`docs/design/discussions/2026-12-16-dialogue-quest-blackboard-discussion.md`、`docs/design/discussions/2026-12-16-farming-experience-discussion.md` 以及第一圈规格路线图首项「区域开拓」。

### P1-A. 3D 工具、交互物与开拓场景（`public/assets/models/`）

| 资产路径                                             | 计划用途                                      | 尺寸与面数规格                           | 画面效果与造型细节描述                                                                                                             |
| ---------------------------------------------------- | --------------------------------------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `public/assets/models/held/held-axe.glb`             | 黑板条件触发商店新上架的「伐木斧头」手持模型  | 长 `0.58m`，斧宽 `0.22m`；`240–480 tris` | 结实的暖棕硬木斧柄，前端嵌扇形深铁灰斧头，弧形斧刃打磨出银白亮边，斧背圆润厚重，与锄头的横扁刃形成明显区分。                       |
| `public/assets/models/props/prop-choppable-tree.glb` | 可砍伐树木（区别于不可跨越的外圈边界树墙）    | `1.00×1.65×1.00m`；`550–1,100 tris`      | 树干比边界树更显眼且带两处小树节与浅色树皮纹理，树冠呈双球偏黄绿松软造型，让玩家能直觉分辨「这棵树能用斧头砍」。                   |
| `public/assets/models/props/prop-tree-stump.glb`     | 树木砍倒后留下的树桩                          | `0.62×0.28×0.62m`；`200–400 tris`        | 圆润木树桩，切面呈温暖浅木色（`#E6C99A`）并绘有两圈清晰年轮，桩边冒出一小株嫩绿侧芽或小蘑菇。                                      |
| `public/assets/models/held/held-wood.glb`            | 砍树产出的「木材/原木」手持与掉落模型         | `0.28×0.20×0.22m`；`180–340 tris`        | 两截用麻绳简单捆在一起的圆润短原木，两端露出浅色年轮切面，树皮暖棕。                                                               |
| `public/assets/models/props/prop-shipping-bin.glb`   | 海边/农田旁「出货箱」（非商人日寄存作物备货） | `0.92×0.72×0.72m`；`500–1,000 tris`      | 结实的橡木条板收纳木箱，四角包深褐铁皮圆角，斜坡木盖上漆有金色小船锚/金币徽记；支持盖子独立子节点 `Lid` 以便投入作物时做开合动画。 |
| `public/assets/models/props/prop-notice-board.glb`   | 营地任务/手记木牌（配合任务系统）             | `0.85×0.98×0.35m`；`400–800 tris`        | 双木柱支撑的小巧斜顶木告示牌，木板上用红头图钉钉着两张微卷的米白羊皮纸便签。                                                       |
| `public/assets/models/props/prop-gift-bundle.glb`    | 开局商人赠予农具/种子的包裹表现物             | `0.42×0.36×0.42m`；`240–450 tris`        | 米白粗布打成的四角系结大包袱皮，系陶土橙丝带，边角微微探出一截木工具柄头。                                                         |
| `public/assets/models/props/prop-clearing-rock.glb`  | 开拓地块上的可清理圆石路障                    | `0.76×0.52×0.72m`；`220–420 tris`        | 两三块大小相依的暖灰褐色圆润海岛鹅卵巨石，石缝间长着一撮浅绿青苔。                                                                 |

### P1-B. 2D 图标与表情扩展（`public/assets/icons/` & `Portraits/`）

| 资产路径                                                 | 计划用途                               | 规格参数              | 画面效果描述                                                                              |
| -------------------------------------------------------- | -------------------------------------- | --------------------- | ----------------------------------------------------------------------------------------- |
| `public/assets/icons/items/icon-item-axe.png`            | 商店解锁与背包中的「斧头」图标         | `256 × 256 px` PNG    | `45°` 对角放置的暖棕木柄伐木斧，银白宽弧刃配深灰斧身，与锄头图标一眼区分。                |
| `public/assets/icons/items/icon-item-wood.png`           | 「木材」物品图标                       | `256 × 256 px` PNG    | 三根堆叠的圆润短原木段，前端露出温暖浅木色年轮横截面，点缀一片小绿叶。                    |
| `public/assets/icons/items/icon-item-stone.png`          | 「石材」物品图标（清理路障产出预留）   | `256 × 256 px` PNG    | 两块叠放的圆角暖灰岩石块，块面干净立体，左上亮面柔和。                                    |
| `public/assets/icons/ui/icon-ui-quest-scroll.png`        | 任务追踪卡片标题图标                   | `256 × 256 px` PNG    | 半展开的米白羊皮纸小卷轴，系红色细绳，纸面画两条简洁棕墨横线。                            |
| `public/assets/icons/ui/icon-ui-quest-check.png`         | 任务子目标已完成标记                   | `256 × 256 px` PNG    | 叶绿色圆润底章上的饱满奶白色对勾（`✓`）。                                                 |
| `public/assets/icons/ui/icon-ui-quest-dot.png`           | 任务子目标进行中标记                   | `256 × 256 px` PNG    | 暖木色空心圆环配浅米内芯，用于未完成步骤前缀。                                            |
| `public/assets/icons/ui/icon-ui-shop-new.png`            | 黑板触发商店新货上架（如斧头解锁）角标 | `256 × 256 px` PNG    | 暖金四角闪烁星芒徽章（`✦`），贴在刚解锁的新商品卡片右上角提示玩家。                       |
| `public/assets/icons/ui/icon-ui-gift.png`                | 对话赠予道具提示图标                   | `256 × 256 px` PNG    | 系着陶土红蝴蝶结的米白小礼盒/包裹图标。                                                   |
| `public/assets/ui/portraits/portrait-merchant-smile.png` | 商人赠礼/成交时的开心表情立绘          | `512 × 512 px` PNG    | 与默认商人立绘同构图，眉眼弯起爽朗大笑，双手微抬呈递出赠礼姿态。                          |
| `public/assets/ui/portraits/portrait-farmer-default.png` | 主角农夫对话回应/内心独白立绘（可选）  | `512 × 512 px` PNG    | 戴草帽的主角农夫胸部以上半身像，朝向右侧，眼神好奇明亮。                                  |
| `public/assets/ui/panels/ui-quest-tracker-bg.png`        | 右上角任务追踪半透明底板               | `256 × 128 px` 九宫格 | 轻薄通透的暖羊皮纸便签条（约 `90%` 不透明度），左侧带装订木夹边，既清晰又不压迫海岛视野。 |

### P1-C. 核心交互音效包（`public/assets/audio/sfx/`，消除无声感）

| 资产路径                                         | 触发动作                    | 时长参考 | 音色描述                                                         |
| ------------------------------------------------ | --------------------------- | -------- | ---------------------------------------------------------------- |
| `public/assets/audio/sfx/sfx-till.ogg`           | 锄头松土                    | `0.25s`  | 闷实轻快的「噗嚓」翻动松软沙壤声，不刺耳。                       |
| `public/assets/audio/sfx/sfx-plant.ogg`          | 播撒种子                    | `0.20s`  | 细碎种子落土加轻拍泥土的柔和沙沙声。                             |
| `public/assets/audio/sfx/sfx-water.ogg`          | 水壶浇水                    | `0.45s`  | 清澈温润的花洒水流淋湿土壤声。                                   |
| `public/assets/audio/sfx/sfx-harvest.ogg`        | 收获沙芋 / 采摘野果         | `0.30s`  | 饱满清脆的「啵！」拔出果实声叠一点轻快木琴上扬泛音。             |
| `public/assets/audio/sfx/sfx-fish-cast.ogg`      | 抛竿入水                    | `0.40s`  | 轻巧挥竿风声接「扑通」水花声。                                   |
| `public/assets/audio/sfx/sfx-fish-bite.ogg`      | 鱼咬钩窗口提示              | `0.35s`  | 急促清脆的双声水花加短促木铃提醒声，辅助视觉抓准 0.8s 提竿时机。 |
| `public/assets/audio/sfx/sfx-coin.ogg`           | 商店买卖结算金币            | `0.30s`  | 两枚温润黄铜金币轻碰叮当声。                                     |
| `public/assets/audio/sfx/sfx-eat.ogg`            | 吃果子 / 吃鱼回体力         | `0.35s`  | 两下轻快咬合声接柔和恢复微光音效。                               |
| `public/assets/audio/sfx/sfx-ui-click.ogg`       | 切换手持槽 / 拿起放下物品   | `0.10s`  | 短促圆润的木块轻叩声（Wood Tap）。                               |
| `public/assets/audio/sfx/sfx-quest-complete.ogg` | 任务阶段完成 / 商店新货解锁 | `0.80s`  | 温暖三音阶尤克里里/马林巴琴琶音和弦。                            |

---

## P2：中期路线图预留资产（地洞与武器）

> 灌溉、洒水器和畜舍已经改到下面的 P3。这里只留还没写进规格的地洞和武器。

| 资产路径                                             | 路线图阶段               | 类别与规格                                       | 画面效果简述                                                                                                                                                                              |
| ---------------------------------------------------- | ------------------------ | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `public/assets/models/props/prop-cave-entrance.glb`  | 地洞（第 1 层 MVP 锁定） | 3D 地面入口（`0.96×0.55×0.96m`，占位 `1×1m` 格） | 砸开 `(15, 18)` 指定石块后露出的地面土坑石框 + 旧木梯：深暗坑底、圆润粘土石框与坑沿土唇、微倾旧木梯露出梯顶，外侧可配一盏暖黄小风灯。MVP 阶段先用程序化粘土模型，不采用旧的岩壁圆拱方案。 |
| `public/assets/models/props/prop-ore-copper.glb`     | 地洞                     | 3D 单格矿石（`0.72×0.58×0.72m`，`300–550 tris`） | 深灰圆角岩块中嵌着几簇暖橙铜矿结晶块。                                                                                                                                                    |
| `public/assets/models/held/held-pickaxe.glb`         | 地洞                     | 3D 手持工具（长 `0.60m`，`250–450 tris`）        | 原木手柄配双头微弯深铁十字矿镐。                                                                                                                                                          |
| `public/assets/icons/items/icon-item-pickaxe.png`    | 地洞                     | `256 × 256 px` PNG                               | `45°` 对角木柄十字矿镐图标。                                                                                                                                                              |
| `public/assets/icons/items/icon-item-copper-ore.png` | 地洞                     | `256 × 256 px` PNG                               | 带暖橙金属光泽切面的原矿石图标。                                                                                                                                                          |
| `public/assets/models/held/held-short-sword.glb`     | 地洞 / `WeaponBehavior`  | 3D 手持武器（长 `0.65m`，`260–480 tris`）        | 圆钝不血腥的冒险短剑：暖棕缠绳剑柄、黄铜圆护手、宽厚银灰剑身（对应现有 `IconKind.Sword`）。                                                                                               |
| `public/assets/icons/items/icon-item-sword.png`      | 地洞 / `WeaponBehavior`  | `256 × 256 px` PNG                               | `45°` 对角放置的圆角冒险短剑，黄铜护手配明亮宽剑刃（替换 `src/view/ui/ui-icon.ts` 的 `IconKind.Sword`）。                                                                                 |
| `public/assets/audio/bgm/bgm-island-day.ogg`         | 氛围音乐                 | `60–90s` 循环立体声 OGG                          | 阳光海风下的轻快原声吉他与马林巴琴旋律，舒缓不抢戏。                                                                                                                                      |
| `public/assets/audio/bgm/amb-sea-waves.ogg`          | 环境底噪                 | `30–45s` 循环立体声 OGG                          | 柔和规律的沙滩浅浪拍岸与偶发海鸥远鸣环境音。                                                                                                                                              |

---

## P3：季节种植、洒水器、工具升级与养殖（已交付）

> 规则见 `docs/design/specs/2026-12-16-stardew-farm-and-livestock-design.md`。沙芋沿用 P0。其余 25 种作物从 `s0` 到 `s<growthDays>` 共 234 个模型，每阶段 180–400 面。文件名将物品或作物 ID 的下划线改为连字符，例如 `crop-green-bean-s10.glb`。仙人掌的作物 ID 是 `cactus`，收获物是 `cactus_fruit`。

补充文件：地块标牌 `models/props/prop-farm-sign.glb`（544 面）。新增图标均在 `public/assets/icons/items/`，为 `icon-item-<物品 ID>.png`：25 对种子和收获物、8 件升级工具、3 档洒水器、4 种动物、干草和 8 种动物产物。普通与大份、牛奶与羊奶均独立出图。`items.json` 的 `icon` 取去掉 `icon-` 前缀和 `.png` 后缀的名称。

| 资产路径                                                  | 对应逻辑                                                    | 尺寸与面数                          | 画面                                             |
| --------------------------------------------------------- | ----------------------------------------------------------- | ----------------------------------- | ------------------------------------------------ |
| `public/assets/models/held/held-watering-can-copper.glb`  | `watering_can_copper`                                       | 长 `0.55m`；`240–420 tris`          | 和现有水壶同轮廓，壶身一圈暖铜。                 |
| `public/assets/models/held/held-watering-can-steel.glb`   | `watering_can_steel`                                        | 长 `0.55m`；`240–420 tris`          | 壶身冷灰钢，壶嘴略长。                           |
| `public/assets/models/held/held-watering-can-gold.glb`    | `watering_can_gold`                                         | 长 `0.58m`；`260–460 tris`          | 暖金壶身，木柄仍是 `#8A5A3A`。                   |
| `public/assets/models/held/held-watering-can-iridium.glb` | `watering_can_iridium`                                      | 长 `0.60m`；`280–480 tris`          | 深灰带紫辉的宽壶，能看出比金壶更大一圈。         |
| `public/assets/models/held/held-hoe-copper.glb`           | `hoe_copper`                                                | 长 `0.62m`；`220–450 tris`          | 现有锄头，刃口换成暖铜。                         |
| `public/assets/models/held/held-hoe-steel.glb`            | `hoe_steel`                                                 | 长 `0.66m`；`240–480 tris`          | 刃更宽，冷灰钢。                                 |
| `public/assets/models/held/held-hoe-gold.glb`             | `hoe_gold`                                                  | 长 `0.66m`；`240–480 tris`          | 暖金宽刃。                                       |
| `public/assets/models/held/held-hoe-iridium.glb`          | `hoe_iridium`                                               | 长 `0.70m`；`260–500 tris`          | 深灰紫辉的最宽刃。                               |
| `public/assets/models/props/prop-sprinkler-basic.glb`     | `sprinkler_basic`，上下左右 4 格                            | `0.45×0.42×0.45m`；`350 tris`       | 竹筒底座，黄铜十字喷头。                         |
| `public/assets/models/props/prop-sprinkler-quality.glb`   | `sprinkler_quality`，8 格                                   | `0.48×0.46×0.48m`；`420 tris`       | 铜座，三向喷头。                                 |
| `public/assets/models/props/prop-sprinkler-iridium.glb`   | `sprinkler_iridium`，24 格                                  | `0.52×0.50×0.52m`；`520 tris`       | 深紫灰金属座，四向细喷头。                       |
| `public/assets/icons/items/icon-item-sprinkler.png`       | 三档洒水器图标，文件名再加 `-basic`、`-quality`、`-iridium` | `256×256` PNG                       | 俯视小喷头，颜色分别是铜、金、紫灰，带浅蓝水花。 |
| `public/assets/models/props/prop-greenhouse.glb`          | 作废。改做 P4 的 `prop-greenhouse-tall`                     | —                                   | 不再做固定在户外 3×3 上、四面留门的矮温室。      |
| `public/assets/models/props/prop-pond.glb`                | 池塘 2×2                                                    | `2.0×0.2×2.0m`；`400–700 tris`      | 圆角浅水塘，水色 `#4C8DAB`，边缘一圈湿石。       |
| `public/assets/models/props/prop-coop.glb`                | 作废。改做 P4 的 `prop-coop-tall`                           | —                                   | 不再做比人矮的一格鸡舍。                         |
| `public/assets/models/props/prop-barn.glb`                | 作废。改做 P4 的 `prop-barn-tall`                           | —                                   | 不再做比人矮的一格牛棚。                         |
| `public/assets/models/props/prop-shipping-bin.glb`        | 出货箱 `(5,6)`                                              | `0.6×0.5×0.5m`；`300–500 tris`      | 深木箱，盖子掀开一条缝，箱侧一块暖金小牌。       |
| `public/assets/models/characters/animal-chicken.glb`      | `chicken`                                                   | `0.45×0.48×0.50m`；`800–1,400 tris` | 暖白圆鸡，珊瑚红鸡冠，动作 `idle`、`peck`。      |
| `public/assets/models/characters/animal-duck.glb`         | `duck`                                                      | `0.48×0.42×0.55m`；`800–1,400 tris` | 浅青圆鸭，扁橘喙。                               |
| `public/assets/models/characters/animal-cow.glb`          | `cow`                                                       | `0.8×0.7×1.1m`；`1,200–2,000 tris`  | 米白圆牛，浅褐斑，短角。                         |
| `public/assets/models/characters/animal-goat.glb`         | `goat`                                                      | `0.7×0.7×1.0m`；`1,200–2,000 tris`  | 浅灰圆山羊，一对小弯角。                         |
| `public/assets/icons/items/icon-item-egg.png`             | `egg` / `large_egg`                                         | `256×256` PNG                       | 米褐圆蛋；大蛋再加一圈浅金边。                   |
| `public/assets/icons/items/icon-item-duck-egg.png`        | `duck_egg`                                                  | `256×256` PNG                       | 略青的椭圆蛋。                                   |
| `public/assets/icons/items/icon-item-duck-feather.png`    | `duck_feather`                                              | `256×256` PNG                       | 一根浅青弯羽。                                   |
| `public/assets/icons/items/icon-item-milk.png`            | `milk` / `large_milk` / `goat_milk` / `large_goat_milk`     | `256×256` PNG                       | 陶罐牛奶；羊奶罐改浅灰盖。大瓶加高一截。         |
| `public/assets/icons/items/icon-item-hay.png`             | `hay`                                                       | `256×256` PNG                       | 一捆浅金干草，草绳勒紧。                         |
| `public/assets/models/crops/crop-<id>-s0.glb`             | 沙芋以外的 25 个作物 ID                                     | 单格；`180–400 tris`                | 从种子到成熟逐日变化，成熟色跟产物图标一致。     |

---

## P4：建筑门洞与商人建造（已交付）

模型原点在底面中心，朝南为 +Z。外壳根节点的 `extras` 记录占地、门宽、门高和门心横坐标 `doorX`。帐篷和鸡舍门心为 0，牛棚和温室为 −0.5 米。帐篷占地一格，檐口两侧略挑出。室内 `Exit` 是门洞，`Bed`、`Trough`、`Beds` 分别是床、饲槽和 3×3 耕地，温室中间格位于本地坐标 (0, 0.20, −0.38)。

围绳、工地和虚影以 4×2 格为基准，根节点按 (宽/4, 1, 深/2) 缩放。`Sign` 和 `DoorMarker` 的横向缩放要抵消父节点缩放，再将原门心 −0.5 移到 `doorOffset + 0.5 - 宽/2`。虚影仅对 `Blueprint` 材质的实例副本换色，保留白色门格。

> 规则见 `docs/design/specs/2026-12-17-building-door-and-construction-design.md`。建筑改为向商人下单、自选位置、第二天变工地、按工期建成。P3 里的矮鸡舍、矮牛棚和户外温室作废。农夫高 `0.65×1.25×0.60m`。所有正门宽 1 格（`1.0m`）、门框顶部不低于 `1.35m`，门面朝南（`+Z`），门洞向内凹并以近黑的深褐表现黑暗，人走进门洞时下半身先被门洞遮住。出货箱仍用 P3 的 `prop-shipping-bin.glb`，贴在帐篷东侧，不另做建筑。动物和产物图标仍用 P3。

| 资产路径                                                  | 对应逻辑                             | 尺寸与面数                                         | 画面                                                                                                                    |
| --------------------------------------------------------- | ------------------------------------ | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `public/assets/models/props/prop-tent-tall.glb`           | 唯一住宅帐篷，旁边固定出货箱         | 占地 1×1 格；总高不低于 `1.5m`；`1,000–2,000 tris` | 替换现帐篷外形：帆布顶加高，南面留 1 格宽、与人同高的凹入门洞，洞内深褐近黑；门边仍挂暖黄小灯。东侧留出贴出货箱的空位。 |
| `public/assets/models/props/prop-interior-tent.glb`       | 帐篷室内：床、墙、朝外的黑门洞       | 室内约 `4.4×1.7×3.6m`；`800–1,600 tris`            | 米白帆布墙，南墙正中是往外的黑门洞，北侧一张陶土色床。进出不靠按键，床仍是睡觉点。                                      |
| `public/assets/models/props/prop-coop-tall.glb`           | 鸡舍（可多栋、每栋一间室内）         | 占地 3×2 格，约 `3.0×1.9×2.0m`；`1,800–3,000 tris` | 米白木墙、陶土斜顶，南面从西数中间一格是凹进的黑门洞；墙体高于门框，带一扇小草窝窗。动画不需要，门不开关。              |
| `public/assets/models/props/prop-barn-tall.glb`           | 牛棚（可多栋、每栋一间室内）         | 占地 4×2 格，约 `4.0×2.1×2.0m`；`2,000–3,400 tris` | 陶土色大木棚，南面从西数第 2 格是凹进的黑门洞，比鸡舍更敦实高大；侧墙带横木加固。                                       |
| `public/assets/models/props/prop-greenhouse-tall.glb`     | 温室（可多栋，室内 3×3 耕地）        | 占地 4×3 格，约 `4.0×2.2×3.0m`；`2,600–4,200 tris` | 浅木框加浅青玻璃，南面从西数第 2 格是凹进的黑门洞；玻璃半透明，能隐约看见室内绿意但看不清作物细节。                     |
| `public/assets/models/props/prop-build-sign-rope.glb`     | 已下单阶段：木牌与绳子围满占地       | 按占地拼装，单块高 `0.55m`；`300–700 tris`         | 四角小木桩拉麻绳，入口处一块手写感木牌；围法与占地严丝合缝，人不能跨入。需要能按 3×2、4×2、4×3 拉伸的组合件。           |
| `public/assets/models/props/prop-build-site.glb`          | 施工阶段（下单次日到完工前）         | 按占地拼装，高 `1.2–1.8m`；`800–1,600 tris`        | 半成墙体、脚手架木架与帆布，顶部未封；同样需要能按三种占地拉伸的组合件，工地期间没有能进入的门。                        |
| `public/assets/models/props/prop-ghost-blueprint.glb`     | 摆放虚影（商人下单、改位与调试共用） | 按占地缩放的半透明轮廓；`200–500 tris`             | 半透明浅蓝建筑轮廓加同色地面框与白色门格标记；合法与非法只靠材质变色（合法浅蓝、非法珊瑚红），不另做模型。              |
| `public/assets/models/props/prop-interior-coop.glb`       | 鸡舍室内（每栋一间）                 | 室内一间，含饲槽 1 格；`1,200–2,200 tris`          | 木地板、草垫与一格长条饲槽；南墙内侧是往外的黑门洞；留出能站 4 只鸡鸭与地面产物的空地。                                 |
| `public/assets/models/props/prop-interior-barn.glb`       | 牛棚室内（每栋一间）                 | 室内一间，含饲槽 1 格；`1,400–2,400 tris`          | 木地板、干草垫与更大一格饲槽；南墙内侧是往外的黑门洞；空地能站 4 只牛羊。                                               |
| `public/assets/models/props/prop-interior-greenhouse.glb` | 温室室内（每栋一间）                 | 室内一间，含 3×3 耕地；`1,400–2,600 tris`          | 玻璃顶透光，中央 3×3 深褐耕地格，南墙内侧是往外的黑门洞；耕地阶段仍用作物模型表现。                                     |
| `public/assets/icons/ui/icon-ui-build.png`                | 商人对话里的建造入口                 | `256×256` PNG                                      | 小木锤与木牌绳子组合，陶土橙描边。                                                                                      |
| `public/assets/icons/ui/icon-ui-building-coop.png`        | 建造菜单鸡舍行                       | `256×256` PNG                                      | 米白鸡舍小图，带中间黑门洞。                                                                                            |
| `public/assets/icons/ui/icon-ui-building-barn.png`        | 建造菜单牛棚行                       | `256×256` PNG                                      | 陶土色牛棚小图，带黑门洞。                                                                                              |
| `public/assets/icons/ui/icon-ui-building-greenhouse.png`  | 建造菜单温室行                       | `256×256` PNG                                      | 浅青玻璃温室小图，带黑门洞。                                                                                            |

---

## 石块、锤子与可捡贝壳

户外石块和三种可捡贝壳的正式模型还没有入库，画面用粘土网格：石块是 2–3 块暖灰圆石（约 `0.72–0.80m`），扇贝、螺贝、珠母贝宽约 `0.42–0.50m`，和压低、偏沙色的沙滩摆设分开。下面四张图标已正式入库，走 `item-*` 管线：

| 资产路径                                                | 用途   | 规格                     |
| ------------------------------------------------------- | ------ | ------------------------ |
| `public/assets/icons/items/icon-item-hammer.png`        | 锤子   | `256×256` 8-bit RGBA PNG |
| `public/assets/icons/items/icon-item-shell-scallop.png` | 扇贝   | `256×256` 8-bit RGBA PNG |
| `public/assets/icons/items/icon-item-shell-spiral.png`  | 螺贝   | `256×256` 8-bit RGBA PNG |
| `public/assets/icons/items/icon-item-shell-pearl.png`   | 珠母贝 | `256×256` 8-bit RGBA PNG |

斧头图标 `public/assets/icons/items/icon-item-axe.png` 仍未入库，物品栏继续用粘土占位，不回退成红感叹号。

---

## 地洞第 1 层（Cave MVP）图标与增量音频（已产出，待实现阶段走 Git LFS 入库）

> 对应规格：`docs/design/specs/2026-12-18-cave-mvp-design.md`、`docs/design/specs/2026-12-18-cave-mvp-art-and-audio-brief.md`。本版采矿与敲击「团团」沿用已有锤子（`hammer`），不新增矿镐或短剑资产；洞口、矿石、团团与 3 件碎片在 3D 场景中使用程序化粘土模型（`MeshStandardMaterial`）。

### Cave MVP-A. 256×256 粘土 UI 图标（5 张，Git LFS）

统一规格：`256 × 256 px` 8-bit RGBA 直通透明 PNG（透明区 `RGB = 0`）、主体最长边 `208 px`（四周留白 `≥ 24 px`）、`#3A2A28` 深暖褐圆润外描边、单一连通主体、零白边/色晕。`items.json` 中的 `icon` 字段必须带 `item-` 前缀以匹配 `src/view/asset-cache.ts` 的 `isItemImageKey`。

| 资产路径（Git LFS）                                        | 对应物品 ID        | `items.json` `icon` 字段 | 体积 / 实测主体 (W×H)   | 用途与画面要点                                                               |
| ---------------------------------------------------------- | ------------------ | ------------------------ | ----------------------- | ---------------------------------------------------------------------------- |
| `public/assets/icons/items/icon-item-cave-ore.png`         | `cave_ore`         | `item-cave-ore`          | `65.9 KB` / `208 × 197` | 旧铜矿：深暖灰圆润粘土岩块嵌氧化旧铜矿脉与极轻铜绿点缀                       |
| `public/assets/icons/items/icon-item-cave-crystal.png`     | `cave_crystal`     | `item-cave-crystal`      | `46.7 KB` / `175 × 208` | 微光陶晶：暖陶土底座上长出 4 根圆润切面浅青白 `#9FD3C7` 晶簇，温润不刺眼     |
| `public/assets/icons/items/icon-item-relic-clay-ball.png`  | `relic_clay_ball`  | `item-relic-clay-ball`   | `43.4 KB` / `208 × 205` | 泥团子（E1 碎片）：圆滚滚、过分光滑的温暖泥土色粘土团，带 3 处柔和浅手指压痕 |
| `public/assets/icons/items/icon-item-relic-small-tent.png` | `relic_small_tent` | `item-relic-small-tent`  | `39.4 KB` / `208 × 183` | 小帐篷（E1 碎片）：3/4 视角迷你手作粘土帐篷，底部略带叠压感                  |
| `public/assets/icons/items/icon-item-relic-pair-bowls.png` | `relic_pair_bowls` | `item-relic-pair-bowls`  | `26.4 KB` / `208 × 94`  | 一对碗（E1 碎片）：两只并排紧凑放置、干净规整的温暖手作小陶碗                |

### Cave MVP-B. 地洞增量 OGG Vorbis 音频（4 条，Git LFS）

统一规格：`44.1 kHz` OGG Vorbis（`libvorbis -q:a 5`）、零削波、零 DC offset、`> 6 kHz` 能量 `0.0%`、SFX 头部静音 `< 1 ms`。

| 资产路径（Git LFS）                               | 声道 / 时长 / 体积            | 峰值 / RMS (dBFS)  | 触发用途与播放建议（对齐 `src/view/audio-manager.ts`）                                                                             |
| ------------------------------------------------- | ----------------------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `public/assets/audio/bgm/amb-cave-kiln.ogg`       | `2ch` / `15.00s` / `165.7 KB` | `-8.11` / `-22.05` | 洞内常驻陶窑环境底噪（无缝循环）；`loop: true`，增益 `0.40–0.50`，进出洞 `0.5s` 与 `amb-sea-waves.ogg` 交叉淡入淡出                |
| `public/assets/audio/sfx/sfx-tuantuan-hit.ogg`    | `1ch` / `0.18s` / `5.1 KB`    | `-3.91` / `-17.09` | 锤子敲击「团团」命中闷墩粘土声；`pitchJitter: 0.06`，`gain: 0.85`，`cooldownMs: 90`                                                |
| `public/assets/audio/sfx/sfx-fragment-pickup.ogg` | `1ch` / `0.44s` / `5.7 KB`    | `-4.44` / `-17.72` | 拾取 3 件 E1 叙事碎片轻碰陶铃微鸣；`pitchJitter: 0.02`，`gain: 0.78`，`cooldownMs: 200`，`singleInstance: true`                    |
| `public/assets/audio/sfx/sfx-ladder-step.ogg`     | `1ch` / `0.16s` / `5.3 KB`    | `-4.42` / `-19.55` | 进出地洞旧木梯踩踏轻响（黑屏期可连播 2–3 步）；`pitchJitter: 0.04`，`gain: 0.75`，`cooldownMs: 110`，上梯可设 `playbackRate: 1.06` |

---

## 地洞第 2 层（窑底深层）+ 海滩漂流旧物图标与增量音频（已走 Git LFS 入库）

> 对应规格：`docs/design/specs/2026-12-18-cave-layer2-design.md`、`docs/design/specs/2026-12-18-cave-layer2-lore.md`、`docs/design/specs/2026-12-18-cave-layer2-art-and-audio-brief.md`。3D 场景中的窑底深层、窑心陶矿、「学步的」、5 件新旧物摆件与 2 种地表异象使用程序化粘土模型（`MeshStandardMaterial`）。

### Cave Layer 2-A. 256×256 粘土 UI 图标（7 张，Git LFS）

统一规格：`256 × 256 px` 8-bit RGBA 透明底 PNG（透明区 `RGB = 0`）、主体最长边 `208 px`（四周留白 `≥ 24 px`）、`#3A2A28` 深暖褐圆润外描边、单一连通主体、零白边/色晕。

| 资产路径（Git LFS）                                          | 对应物品 ID          | `items.json` `icon` 字段  | 体积 / 实测主体 (W×H)   | 用途与画面要点                                                     |
| ------------------------------------------------------------ | -------------------- | ------------------------- | ----------------------- | ------------------------------------------------------------------ |
| `public/assets/icons/items/icon-item-cave-kiln-core.png`     | `cave_kiln_core`     | `item-cave-kiln-core`     | `58.7 KB` / `208 × 202` | 窑心陶矿：暖赭焙烧陶块嵌入圆润暖琥珀结晶结节                       |
| `public/assets/icons/items/icon-item-hammer-copper.png`      | `hammer_copper`      | `item-hammer-copper`      | `34.1 KB` / `194 × 208` | 铜锤：圆润原木柄配暖铜锻造锤头，与普通锤清晰区分                   |
| `public/assets/icons/items/icon-item-relic-kiln-brick.png`   | `relic_kiln_brick`   | `item-relic-kiln-brick`   | `35.5 KB` / `208 × 192` | 窑砖（第 2 层遗物）：斜 45° 圆角小砖，侧面三层由浅到深暖赭焙烧叠层 |
| `public/assets/icons/items/icon-item-relic-hand-mold.png`    | `relic_hand_mold`    | `item-relic-hand-mold`    | `41.9 KB` / `206 × 208` | 手模（第 2 层遗物）：浅陶方板中央圆润小人凹槽，旁列由歪到正小刻痕  |
| `public/assets/icons/items/icon-item-relic-clay-whistle.png` | `relic_clay_whistle` | `item-relic-clay-whistle` | `28.3 KB` / `208 × 158` | 小陶哨（第 2 层遗物）：圆胖小鸟形暖赭陶哨，尾部吹口被同色泥团封住  |
| `public/assets/icons/items/icon-item-drift-toy-boat.png`     | `drift_toy_boat`     | `item-drift-toy-boat`     | `26.3 KB` / `208 × 118` | 小木船（海滩漂流旧物）：被海水泡得发白的圆润小木船，内有两个空座位 |
| `public/assets/icons/items/icon-item-drift-small-shoe.png`   | `drift_small_shoe`   | `item-drift-small-shoe`   | `30.2 KB` / `208 × 148` | 小布鞋（海滩漂流旧物）：单只圆头软底暖米色小布鞋，鞋底平整磨痕     |

### Cave Layer 2-B. 地洞第 2 层增量 OGG Vorbis 音效（3 条，Git LFS）

统一规格：`1ch` 单声道、`44.1 kHz` OGG Vorbis（`libvorbis -q:a 5`）、零削波、零 DC offset、`> 6 kHz` 能量 `0.0%`、头部静音 `< 2 ms`。

| 资产路径（Git LFS）                            | 声道 / 时长 / 体积         | 峰值 / RMS (dBFS)  | 触发用途与播放建议（对齐 `src/view/audio-manager.ts`）                                       |
| ---------------------------------------------- | -------------------------- | ------------------ | -------------------------------------------------------------------------------------------- |
| `public/assets/audio/sfx/sfx-seal-break.ogg`   | `1ch` / `0.54s` / `7.5 KB` | `-3.49` / `-20.56` | `caveUnsealLayer2` 成功敲开第 1 层南墙封石；`gain: 0.90`，固定音高 `1.0×`                    |
| `public/assets/audio/sfx/sfx-toddler-hit.ogg`  | `1ch` / `0.27s` / `5.5 KB` | `-3.79` / `-16.92` | `caveHitMonster` 击中「学步的」；`gain: 0.85`，受击 `pitchJitter: 0.04`，击倒音高偏移 `-0.1` |
| `public/assets/audio/sfx/sfx-toddler-step.ogg` | `1ch` / `0.40s` / `6.4 KB` | `-4.28` / `-19.75` | 「学步的」`monsterStride` 直线迈 2 格；`gain: 0.72`，`pitchJitter: 0.05`，`cooldownMs: 180`  |

---

## 地洞东扩 24×14 + 首批新怪 + 崂山白泥画门 + 鬼打墙资产（已走 Git LFS 入库）

> 对应规格：`docs/design/specs/2026-12-19-next-milestone-design.md`、`docs/design/specs/2026-12-19-next-milestone-art-and-audio-brief.md`。三只新怪与地上小泥球在 3D 场景中使用程序化粘土模型；概念参考图与小泥球平面贴花不入库。

### Next Milestone-A. 墙面贴花与选点小图（10 张 PNG，Git LFS）

| 资产路径（Git LFS）                                                   | 规格                     | 用途                                              |
| --------------------------------------------------------------------- | ------------------------ | ------------------------------------------------- |
| `public/assets/textures/cave/decal-painted-door-c1-hidden.png`        | `256×344` 8-bit RGBA PNG | 第 1 层画门未发现态（北墙朝南立面贴花，原样接入） |
| `public/assets/textures/cave/decal-painted-door-c1-discovered.png`    | `256×344` 8-bit RGBA PNG | 第 1 层画门已发现态（北墙朝南立面贴花）           |
| `public/assets/textures/cave/decal-painted-door-c2-hidden.png`        | `256×344` 8-bit RGBA PNG | 第 2 层画门未发现态（北墙朝南立面贴花，原样接入） |
| `public/assets/textures/cave/decal-painted-door-c2-discovered.png`    | `256×344` 8-bit RGBA PNG | 第 2 层画门已发现态（北墙朝南立面贴花）           |
| `public/assets/textures/cave/decal-ghost-wall-fingerprints-faint.png` | `256×256` 8-bit RGBA PNG | 第 1 层鬼打墙指痕（很浅常驻态，原样接入）         |
| `public/assets/textures/cave/decal-ghost-wall-fingerprints-clear.png` | `256×256` 8-bit RGBA PNG | 第 1 层鬼打墙指痕（生效更清楚态）                 |
| `public/assets/ui/painted-doors/ui-painted-door-thumb-c1-entry.png`   | `256×256` 8-bit RGBA PNG | 画门选点无字小图：第 1 层入口门                   |
| `public/assets/ui/painted-doors/ui-painted-door-thumb-c1-east.png`    | `256×256` 8-bit RGBA PNG | 画门选点无字小图：第 1 层东扩门                   |
| `public/assets/ui/painted-doors/ui-painted-door-thumb-c2-entry.png`   | `256×256` 8-bit RGBA PNG | 画门选点无字小图：第 2 层入口门                   |
| `public/assets/ui/painted-doors/ui-painted-door-thumb-c2-east.png`    | `256×256` 8-bit RGBA PNG | 画门选点无字小图：第 2 层东扩门                   |

### Next Milestone-B. 增量 OGG Vorbis 音效（7 条，Git LFS）

| 资产路径（Git LFS）                                   | 规格                     | 触发用途与 `SfxId`                                                |
| ----------------------------------------------------- | ------------------------ | ----------------------------------------------------------------- |
| `public/assets/audio/sfx/sfx-painted-door-reveal.ogg` | `1ch` 44.1kHz OGG Vorbis | 画门首次到达发现过渡（`paintedDoorReveal`，`gain: 0.55`）         |
| `public/assets/audio/sfx/sfx-painted-door-pass.ogg`   | `1ch` 44.1kHz OGG Vorbis | 穿过画门传送（`paintedDoorPass`，`gain: 0.70`）                   |
| `public/assets/audio/sfx/sfx-unrounded-absorb.ogg`    | `1ch` 44.1kHz OGG Vorbis | 团不拢的吸收小泥球（`unroundedAbsorb`，`gain: 0.70`）             |
| `public/assets/audio/sfx/sfx-unrounded-drop.ogg`      | `1ch` 44.1kHz OGG Vorbis | 团不拢的受击掉泥球（`unroundedDrop`，`gain: 0.75`）               |
| `public/assets/audio/sfx/sfx-wall-patcher-smear.ogg`  | `1ch` 44.1kHz OGG Vorbis | 补墙的抹墙（`wallPatcherSmear`，`gain: 0.50`，`cooldownMs: 600`） |
| `public/assets/audio/sfx/sfx-wall-patcher-push.ogg`   | `1ch` 44.1kHz OGG Vorbis | 补墙的推开玩家（`wallPatcherPush`，`gain: 0.75`）                 |
| `public/assets/audio/sfx/sfx-queuer-step.ogg`         | `1ch` 44.1kHz OGG Vorbis | 排队的整组同步迈步（`queuerStep`，`gain: 0.65`，整组仅播一次）    |

---

## 地洞手作粘土风视觉重做（第一刀）无缝纹理资产（已走 Git LFS 入库）

> 对应规格：`docs/design/specs/2026-12-19-cave-visual-hp-slice1-art-spec.md`。全部 10 张为 `512 × 512` 8-bit RGB 无缝 PNG，地面 3 变体采用共享连续基底无缝工艺，按确定性 `hash(x, y) % 3` 分配且不做 90° 旋转。预览图 `preview-cave-clay-textures.png` 不入库。

| 资产路径（Git LFS）                                     | 规格                    | 用途                                             |
| ------------------------------------------------------- | ----------------------- | ------------------------------------------------ |
| `public/assets/textures/cave/tex-cave-l1-floor.png`     | `512×512` 8-bit RGB PNG | 第 1 层湿润暖褐陶土地面变体 1（均色 `#A07A64`）  |
| `public/assets/textures/cave/tex-cave-l1-floor-v2.png`  | `512×512` 8-bit RGB PNG | 第 1 层湿润暖褐陶土地面变体 2（均色 `#A07A64`）  |
| `public/assets/textures/cave/tex-cave-l1-floor-v3.png`  | `512×512` 8-bit RGB PNG | 第 1 层湿润暖褐陶土地面变体 3（均色 `#A07A64`）  |
| `public/assets/textures/cave/tex-cave-l1-wall-side.png` | `512×512` 8-bit RGB PNG | 第 1 层墙体侧面（含底部暖褐 AO，均色 `#926F5D`） |
| `public/assets/textures/cave/tex-cave-l1-wall-top.png`  | `512×512` 8-bit RGB PNG | 第 1 层墙体顶面（均色 `#8B6958`）                |
| `public/assets/textures/cave/tex-cave-l2-floor.png`     | `512×512` 8-bit RGB PNG | 第 2 层深暖红陶窑底地面变体 1（均色 `#8C5E4A`）  |
| `public/assets/textures/cave/tex-cave-l2-floor-v2.png`  | `512×512` 8-bit RGB PNG | 第 2 层深暖红陶窑底地面变体 2（均色 `#8C5E4A`）  |
| `public/assets/textures/cave/tex-cave-l2-floor-v3.png`  | `512×512` 8-bit RGB PNG | 第 2 层深暖红陶窑底地面变体 3（均色 `#8C5E4A`）  |
| `public/assets/textures/cave/tex-cave-l2-wall-side.png` | `512×512` 8-bit RGB PNG | 第 2 层墙体侧面（含底部深 AO，均色 `#7F5443`）   |
| `public/assets/textures/cave/tex-cave-l2-wall-top.png`  | `512×512` 8-bit RGB PNG | 第 2 层墙体顶面（均色 `#774E3F`）                |

## 单项资产交付自检清单（供生成 AI 逐项核对）

每产出一批资产，请在交付前完成以下 6 条核验：

1. **文件路径与命名**：是否完全匹配上表路径，且全小写 `kebab-case`？
2. **3D 尺度与原点**：导入 `1 单位 = 1 米` 环境后，高度是否与上表包围盒吻合？底部是否贴齐 `Y = 0`（手持物握点是否在 `(0,0,0)`），正面是否朝向 `+Z`？
3. **面数与贴图**：`.glb` 三角面是否在预算上限之内？单文件大小是否远小于 `10 MB`（通常单个 `.glb` 应在 `50 KB – 2 MB` 之间）？
4. **40° 斜俯视辨识度**：在正交 `Pitch = -40°` 视角下缩放到实机屏幕大小（约占屏幕高度 `6%–14%`），轮廓是否依然一眼可辨、阶段区分明显？
5. **2D 图标净空与描边**：`256×256` PNG 是否有干净透明背景、`22 px` 四周留白，缩小到 `32×32` 预览时是否不糊成一团？
6. **Git LFS 跟踪验证**：放入 `public/assets/` 并 `git add` 后，执行 `git check-attr filter <file>` 是否返回 `filter: lfs`？
