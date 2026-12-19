# 地洞第 2 层（窑底深层）+ 表面海滩漂流旧物 + 进阶矿石打造与叙事钩子实现规格

- **状态**：已锁定正式规格（由制作人 FaFaBoss 拍板锁定，待 FaFaDev 写入仓库并立项实施）
- **基准提交**：`ZhiruiLi/fafagame` `master` `9882cc2`（PR #51 地洞第 1 层 MVP & PR #52 已合入）
- **上位规格**：`docs/design/specs/2026-12-18-cave-mvp-design.md`、`docs/design/specs/2026-12-17-rocks-hammer-and-shells-design.md`、`docs/design/specs/2026-12-17-house-upgrade-edit-and-furniture-design.md`
- **跨组衔接**：
  - 本版全部新增叙事物件与情境台词的 ID、中文名、`strings.zh.json` 三键（`title / hint / body`）与对话正文，**全套采用 FaFaLore 定稿文档 `/workspace/drafts/2026-12-18-cave-layer2-lore.md`**：
    - 第 2 层 3 件遗物：`relic_kiln_brick`（「窑砖」）、`relic_hand_mold`（「手模」）、`relic_clay_whistle`（「小陶哨」）；
    - 海滩漂流旧物 2 件：`drift_toy_boat`（「小木船」）、`drift_small_shoe`（「小布鞋」）；
    - 商人情境台词：`merchant_cave_1..3`（第 1 层已实装）、`merchant_cave2_1..3`（第 2 层返回后）、`merchant_relic_1..3`（首次下洞返回后，背包携带旧物来访时）。
  - FaFaLore 稿中建议的状态字段名 `cave2ReachedOnce` 对应本规格锁定的 `caveLayer2ReturnedOnce`，语义一致（首次从第 2 层返回第 1 层，或在第 2 层晕倒回床）。
- **UX 铁律（全篇不可违背）**：
  - 平时世界**零飘字、零常驻功能标牌、零教学整句**；仅当玩家靠近可达且动作可执行时显示轻量高亮框 + 极简 2 字动词（`敲开` / `下去` / `上去` / `拾取` / `采矿` / `攻击`）。
  - HUD 仅常驻「天数 / 时刻 / 金币 / 体力」4 项数字，**不新增独立血条**，洞内受击继续复用体力扣减与晕倒闭环。
  - 白天地面岛屿**永远保持绝对安全与治愈**，任何地表旧物或微妙异象均不伤害玩家、不阻挡种田与建房。

---

## 一、第 2 层入口、地图布局与双向切换（`cave_2`）

### 1.1 第 1 层封石开启与下行梯子（`cave_1` → `cave_2`）

基于 `src/content/cave-layer-1.json` 现有 `deepSealCells: [{ x: 7, y: 13 }, { x: 8, y: 13 }]`：

| 项目 | 锁定规则 |
| --- | --- |
| 开启前提 | 玩家位于 `cave_1`，手持 `action === "smash"` 的工具（`hammer` 或 `hammer_copper`），且与 `(7, 13)` 或 `(8, 13)` 的切比雪夫距离 ≤ 1（即站在 `(7, 12)` 或 `(8, 12)`）。 |
| 开启消耗 | **12 体力、15 分钟**（写入 `balance.json`：`staminaCost.caveUnseal: 12`、`minuteCost.caveUnseal: 15`；敲开封石为一次性解锁动作，普通锤与 `hammer_copper` 消耗相同，不适用铜锤采矿减耗）。开启前校验 `stamina >= cost`，不足返回 `RejectReason.NotEnoughStamina`。 |
| 永久解锁 | 敲开 1 次即置 `state.caveLayer2Unlocked = true`（写入存档），**全档永久开启，次日无需重敲**。 |
| 地形变化 | 未解锁时 `(7, 13)`、`(8, 13)` 为 `DeepSeal`；解锁后 `(7, 13)` 变为 `LadderDown`（`ladderDownCell`），`(8, 13)` 转为不可通行的 `Wall` 门框（视觉上保持双格拱门，交互落点唯一，避免误触）。 |
| 交互动词 | 未解锁且手持锤子靠近时显示 **`敲开`**（未持锤不显示世界动词）；已解锁后靠近 `(7, 13)` 无论手持什么都显示 **`下去`**。 |
| 触发回合 | 敲开封石视为 1 次洞内行动，扣完体力与时间后照常推进 1 步 `stepCaveMonsters`（若因此晕倒，`caveLayer2Unlocked = true` 仍保留）。 |

### 1.2 双向区域切换与 `AreaSceneAdapter` 契约

- `src/sim/types.ts` 中 `areaKindOf("cave_2")` 已返回 `"cave"`，直接复用现有 `AreaSceneAdapter`。
- **下到第 2 层（`enterCaveLayer2(ctx)`）**：
  - 校验：`placeId === "cave_1"`、`caveLayer2Unlocked === true`、`manhattan(playerCell, caveLayer1.ladderDownCell) === 1`、`timeMinutes < balance.dayMinutes`。
  - 消耗：**0 体力、0 分钟**。
  - 切换：`placeId = "cave_2"`，若当日尚未生成 `caveLayers["cave_2"]` 则立即生成；否则复用当日既有状态并将 `caveLayers["cave_2"].playerCell` 置为 `caveLayer2.spawnCell (7, 2)`。
- **返回第 1 层（`exitCaveLayer2(ctx)`）**：
  - 校验：`placeId === "cave_2"`、`manhattan(playerCell, caveLayer2.ladderCell) === 1`。
  - 消耗：**0 体力、0 分钟**。
  - 切换：`placeId = "cave_1"`，置 `state.caveLayer2ReturnedOnce = true`，将 `caveLayers["cave_1"].playerCell` 置为 `caveLayer1.ladderDownReturnCell (7, 12)`（第 1 层下行梯正北安全落脚格，若该格恰好有怪则顺延至 `(8, 12)`）。
  - 交互动词：在 `cave_2` 靠近上行梯 `(7, 1)` 显示 **`上去`**。
- **防上下梯刷矿规则**：
  - 同一 `caveDay` 内，`caveLayers["cave_1"]` 与 `caveLayers["cave_2"]` **各自独立保留**当日剩余矿点、怪物坐标/血量/姿态；玩家一天内在两层间多次往返绝不重刷。
  - 次日清晨（睡觉或晕倒换日）清空 `caveLayers`，下次入洞时按新一天随机刷新。
- **第 2 层晕倒结算（C3）**：
  - 若玩家在 `cave_2` 体力归零或到点晕倒：`caveLayer2ReturnedOnce = true`、`caveReturnedOnce = true`，背包内所有已拾取矿石与遗物**100% 保留**，次日清晨照常在床上醒来（沿用 `finishFaint`）。

### 1.3 第 2 层地图布局（`src/content/cave-layer-2.json`）

- **尺度**：`16 × 14`（与第 1 层一致，保证格子手感、摄像机比例与性能零回归），主题为「窑底深层」（陶窑立柱回廊 + 东西窑室 + 南窑底深厅）。
- **安全区**：`safeMaxY: 2`（`y = 0..2`），上行梯 `ladderCell: (7, 1)`，落脚格 `spawnCell: (7, 2)`；怪物禁在此区生成，且 AI 移动禁止踏入 `y <= 2`。
- **完整 ASCII 地形（已通过 BFS 连通性验证，全图 115 个可通行地砖全连通）**：

```text
y=0:  ################
y=1:  ######.L..######   ← 北端梯口安全区 (L = (7,1), spawn = (7,2))
y=2:  ######....######
y=3:  #...#......#...#   ← 西窑室(x=1..3) | 中庭(x=5..10) | 东窑室(x=12..14)；窑砖 relic_kiln_brick (1,3)
y=4:  #..............#   ← 上行横向贯通回廊
y=5:  #...#.#..#.#...#   ← 中庭双陶窑立柱：(6,5)-(6,6) 与 (9,5)-(9,6)，专供绕柱风筝
y=6:  #...#.#..#.#...#
y=7:  #...#......#...#
y=8:  #..............#   ← 下行横向贯通回廊
y=9:  #...###..###...#   ← 通往南窑底深厅门道 (x=7..8)；手模 relic_hand_mold (14,9)
y=10: ###..........###   ← 南窑底深厅 (x=3..12)
y=11: ###....##....###   ← 矮窑墩 (7,11)-(8,11)，提供深厅绕位掩体
y=12: ###..........###   ← 小陶哨 relic_clay_whistle (3,12)
y=13: #######DD#######   ← 通往第 3 层封闭深门 DeepSeal (7,13),(8,13)，本版不可开启
```

- **资源点与生成配置**：
  - **矿点候选格（14 个，全部 `y > 2` 且与怪物/遗物/落脚格零重叠）**：
    `(1,5), (3,4), (1,9), (5,4), (10,4), (5,7), (10,7), (14,3), (12,5), (14,7), (4,10), (11,10), (4,12), (11,12)`
  - **每日刷新数量（共 8 处）**：`clayCount: 3`（旧铜矿）、`crystalCount: 2`（微光陶晶）、`kilnCount: 3`（第 2 层专属「窑心陶矿」）。
  - **怪物初始点位（共 4 只，不堆怪海）**：
    - `toddler` × 2：`(7, 7)`（中庭柱南，第一时间引导玩家读招绕柱）、`(9, 10)`（南窑底深厅守卫）。
    - `tuantuan` × 2：`(2, 6)`（西窑室）、`(13, 6)`（东窑室）。
  - **第 2 层唯一叙事遗物点位（锁定为 3 件，与第 1 层 3 件节奏一致，西 / 东 / 南各 1 处）**：

    | 物品 ID | 中文名 | 所在区域 | 坐标 | 所在地砖 |
    | --- | --- | --- | --- | --- |
    | `relic_kiln_brick` | 窑砖 | 西窑室西北角 | `(1, 3)` | `Floor` |
    | `relic_hand_mold` | 手模 | 东窑室东南角 | `(14, 9)` | `Floor` |
    | `relic_clay_whistle` | 小陶哨 | 南窑底深厅西南角 | `(3, 12)` | `Floor` |

    - **脚本校验结果（BFS，自 `spawnCell (7, 2)` 出发）**：全图 115 个 `Floor` 格全部可达；3 处遗物均为合法 `Floor` 且可达，分别落在西窑室（`x=1..3, y=3..9`）、东窑室（`x=12..14, y=3..9`）、南窑底深厅（`x=3..12, y=10..12`）；与上行梯 `(7, 1)`、出生点 `(7, 2)`、14 个矿点候选、4 个怪物初始点、深层封口 `(7, 13)/(8, 13)` **零冲突、零重叠**。
    - 遗物为静态点位，不随每日刷新变化；已拾取的遗物由 `collectedFragments` 判定，次日不再出现。
    - 交互、拾取规则与第 1 层 `cavePickFragment` 完全一致（`0` 体力 / `2` 分钟，全档唯一记入 `collectedFragments`，不可售、不可进出货箱，复用 `ModalKind.Lore` 查看与室内 `1×1` 地板摆放）；`cavePickFragment` 的层判定由仅 `cave_1` 扩展为当前所在层（`cave_1` 或 `cave_2`），按当前层的 `fragments` 查找。

- **`src/content/cave-layer-2.json` 配置示例（锁定）**：

```json
{
  "id": "cave_2",
  "width": 16,
  "height": 14,
  "safeMaxY": 2,
  "ladderCell": { "x": 7, "y": 1 },
  "spawnCell": { "x": 7, "y": 2 },
  "deepSealCells": [
    { "x": 7, "y": 13 },
    { "x": 8, "y": 13 }
  ],
  "tiles": [
    "################",
    "######.L..######",
    "######....######",
    "#...#......#...#",
    "#..............#",
    "#...#.#..#.#...#",
    "#...#.#..#.#...#",
    "#...#......#...#",
    "#..............#",
    "#...###..###...#",
    "###..........###",
    "###....##....###",
    "###..........###",
    "#######DD#######"
  ],
  "oreNodes": {
    "clayCount": 3,
    "crystalCount": 2,
    "kilnCount": 3,
    "candidates": [
      { "x": 1, "y": 5 },
      { "x": 3, "y": 4 },
      { "x": 1, "y": 9 },
      { "x": 5, "y": 4 },
      { "x": 10, "y": 4 },
      { "x": 5, "y": 7 },
      { "x": 10, "y": 7 },
      { "x": 14, "y": 3 },
      { "x": 12, "y": 5 },
      { "x": 14, "y": 7 },
      { "x": 4, "y": 10 },
      { "x": 11, "y": 10 },
      { "x": 4, "y": 12 },
      { "x": 11, "y": 12 }
    ]
  },
  "monsterSpawns": [
    { "monsterId": "toddler", "x": 7, "y": 7 },
    { "monsterId": "toddler", "x": 9, "y": 10 },
    { "monsterId": "tuantuan", "x": 2, "y": 6 },
    { "monsterId": "tuantuan", "x": 13, "y": 6 }
  ],
  "fragments": [
    { "itemId": "relic_kiln_brick", "x": 1, "y": 3 },
    { "itemId": "relic_hand_mold", "x": 14, "y": 9 },
    { "itemId": "relic_clay_whistle", "x": 3, "y": 12 }
  ]
}
```

- **第 2 层遗物物品定义（`src/content/items.json`，格式与第 1 层 3 件遗物一致）**：

```json
[
  { "id": "relic_kiln_brick", "name": "窑砖", "icon": "item-relic-kiln-brick", "maxStack": 1,
    "behaviors": [{ "type": "furniture", "plane": "floor" }, { "type": "lore", "loreId": "relic_kiln_brick" }] },
  { "id": "relic_hand_mold", "name": "手模", "icon": "item-relic-hand-mold", "maxStack": 1,
    "behaviors": [{ "type": "furniture", "plane": "floor" }, { "type": "lore", "loreId": "relic_hand_mold" }] },
  { "id": "relic_clay_whistle", "name": "小陶哨", "icon": "item-relic-clay-whistle", "maxStack": 1,
    "behaviors": [{ "type": "furniture", "plane": "floor" }, { "type": "lore", "loreId": "relic_clay_whistle" }] }
]
```

  - 文案写入 `src/content/strings.zh.json` 的 `lore.relic_kiln_brick` / `lore.relic_hand_mold` / `lore.relic_clay_whistle`，三键 `title / hint / body` 逐字采用 FaFaLore 定稿 `/workspace/drafts/2026-12-18-cave-layer2-lore.md` 第 3.1 节。

---

## 二、新怪物「学步的（`toddler`）」玩法机制

### 2.1 设计目标与定位区分

- **第 1 层「团团（`tuantuan`）」**：每回合稳步追 1 格、3 血、贴身撞人 `-12` 体力，负责教玩家格子回合制节奏。
- **第 2 层「学步的（`toddler`）」**：突出世界观里「生疏模仿人类步态」的轻微违和感，在玩法上做成**「蓄步锁定 → 直线迈 2 格 → 停稳 / 受击踉跄打断」的 2 拍读招博弈**：
  - 玩家看清它停顿摆姿的「蓄步拍」后，只要横向侧移 1 格或借立柱卡位，就能让它迈过头露出侧背；
  - 主动迎上去敲中它还会触发**受击踉跄**，打断蓄步且当回合不反击——既比团团有新鲜感和压迫感，又绝对公平不劝退。

### 2.2 精确数值（更新 `src/content/cave-monsters.json`）

| 字段 | `tuantuan`（参照） | `toddler`（本版实装） | `bowl_keeper` / `deep_sleeper` |
| --- | --- | --- | --- |
| `implemented` | `true` | **`true`** | 保持 `false`（预留） |
| `layerMin / layerMax` | `1 / 2`（允许出现在 2 层） | `2 / 2` | 保持预留 |
| `maxHp` | `3` | **`4`**（普通锤 4 下，**铜锤 2 下**） | 保持预留 |
| `staminaDamage` | `12` | **`16`** | 保持预留 |
| `aggroRange` | `4` | **`5`**（曼哈顿距离 ≤ 5） | 保持预留 |
| `movePattern` | `"chase_step"` | **`"mimic_stride"`** | 保持预留 |
| `drops` | 旧铜矿×1(100%)、陶晶×1(35%) | **旧铜矿×1(100%)、窑心陶矿×1(60%)、微光陶晶×1(25%)** | 保持预留 |

> 注：`CaveMovePattern` 联合类型扩充 `"mimic_stride"`（同时保留 `"patrol_step"` 兼容解析）。

### 2.3 「学步的」状态机与回合结算规则

`CaveMonsterState` 新增 3 个轻量运行态字段（`tuantuan` 恒为默认值）：
`stance: "idle" | "windup" | "staggered"`（默认 `"idle"`），`aimDx: number`（`-1 | 0 | 1`），`aimDy: number`（`-1 | 0 | 1`）。
同时 `CaveLayerState` 记录玩家最近一次移动方向 `lastPlayerDir: { dx: number; dy: number }`（默认 `{ dx: 0, dy: 1 }`）。

1. **受击反应（发生于 `caveHitMonster`，先于同回合 `stepCaveMonsters`）**：
   - 若 `toddler` 受击后仍存活（`hp > 0`）：
     - 立即取消蓄步，尝试沿远离玩家的正交方向后退 1 格（`pushCell = { x: m.x + sign(m.x - p.x), y: m.y + sign(m.y - p.y) }`；仅当目标格为可行走 `Floor`、`y > safeMaxY` 且无矿/无怪/无玩家时实际后退）。
     - 无论是否被墙挡住后退，均置 `stance = "staggered"`，`aimDx = 0, aimDy = 0`，抛出 `CaveTurnEvent { kind: "monsterStagger", monsterId, from, to }`。
2. **怪物行动阶段（`stepCaveMonsters`，按 `id` 字典序依次结算）**：
   - **情况 A：`stance === "staggered"`**
     - 跳过本回合移动与攻击，仅恢复为 `stance = "idle"`（玩家敲完这一下绝对安全，不会吃瞬发反击）。
   - **情况 B：`stance === "idle"`**
     - 若 `manhattan(m, player) > aggroRange`：保持静止。
     - 若 `manhattan(m, player) === 1`：直接造成 `16` 体力伤害（`playerHit`），保持 `stance = "idle"`。
     - 若 `2 <= manhattan(m, player) <= aggroRange`：**本回合不移动**，计算锁定方向 `(aimDx, aimDy)`：
       - 取 `dx = player.x - m.x`、`dy = player.y - m.y`；
       - 若 `|dx| > |dy|` 选 `(sign(dx), 0)`；若 `|dy| > |dx|` 选 `(0, sign(dy))`；
       - 若 `|dx| === |dy|`（对角等距），**优先模仿玩家最近一步的轴向 `lastPlayerDir`**（若该轴朝向玩家分量非 0 则取之，否则取 X 轴）——形成微妙的「学你迈步」体感。
       - 置 `stance = "windup"`，抛出 `CaveTurnEvent { kind: "monsterWindup", monsterId, cell, dx: aimDx, dy: aimDy }`。
   - **情况 C：`stance === "windup"`**
     - 若 `manhattan(m, player) === 1`：造成 `16` 体力伤害（`playerHit`），重置为 `stance = "idle"`、`aimDx = 0, aimDy = 0`。
     - 否则沿已锁定的 `(aimDx, aimDy)` 连续尝试迈 **最多 2 格**：
       - 每迈 1 格前校验目标格非墙、非 `y <= safeMaxY`、非矿点、非其他怪物、非玩家所在格；若第 1 格或第 2 格被阻挡则停在当前格。
       - 迈步结束后置 `stance = "idle"`、`aimDx = 0, aimDy = 0`，**本回合落脚后不追加攻击**，把下一拍行动权交回给玩家。
       - 抛出 `CaveTurnEvent { kind: "monsterStride", monsterId, from, to }`。

### 2.4 无飘字视觉读招表现

- `stance === "windup"`：模型朝向 `(aimDx, aimDy)` 微微前倾并轻幅左右摇晃，脚下亮起柔和的 2 格淡琥珀地面预告光晕（无任何文字）。
- `stance === "staggered"`：模型轻微后仰抖动 0.25 秒，无文字。

---

## 三、第 2 层新矿材与进阶矿石打造回流

### 3.1 新增第 2 层专属矿材（`src/content/items.json`）

| `id` | 中文名 | `maxStack` | `behaviors` | 产出规则 |
| --- | --- | --- | --- | --- |
| `cave_kiln_core` | **窑心陶矿** | `99` | `[{ "type": "sellable", "price": 90 }]` | 1) 开采 `kind === "kiln"` 矿脉：必得 `cave_kiln_core ×1` + 50% 附加 `cave_ore ×1`（原子的背包双格校验沿用 `caveMineOre` 逻辑）；<br>2) 击倒 `toddler` 60% 掉落 ×1。 |

- `CaveOreKind` 扩展为 `"clay" | "crystal" | "kiln"`。
- 兜底卖价 `90` 金（旧铜矿 18 金、微光陶晶 60 金）：即使玩家打造完毕后富余出售，单次下洞纯卖矿收益约 350–500 金，不会碾压中期种田与养殖主收入。

### 3.2 新增 2 项进阶矿石打造回流（`src/content/cave-trades.json`）

在商人「矿石打造」页签追加 2 项（当 `caveLayer2Unlocked === true` 或背包持有 `cave_kiln_core` 时显示；原有第 1 层 2 项保持不变）：

| `id` | 产出物 | 配方与金币 | 限购 / 前置 | 地面与下洞体验回报 |
| --- | --- | --- | --- | --- |
| `trade_sprinkler_quality` | **`sprinkler_quality`（3×3 优质洒水器）** ×1 | `cave_ore ×8` + `cave_crystal ×3` + `cave_kiln_core ×4` + **`0` 金** | 不限购（`oncePerSave: false`） | 清晨自动浇灌周围 8 格，下洞 2–3 天即可批量替换十字基础洒水器，彻底解放中期浇水体力，地面种田爽感质变。 |
| `trade_hammer_copper` | **`hammer_copper`（铜锤）** ×1 | `cave_ore ×10` + `cave_crystal ×3` + `cave_kiln_core ×5` + **`200` 金** | **全档限兑 1 次**（`oncePerSave: true`），前置：背包持有 `hammer` | 1) **原地升级替换 `hammer`**，不额外占背包格；<br>2) 武器伤害 **`1 → 2`**（团团 2 下、学步的 2 下）；<br>3) 采矿体力 **`6 → 4`**，地面敲石体力 **`8 → 6`**，下洞续航直接提升 ~50%。 |

#### 新增物品 `hammer_copper` 定义（`src/content/items.json`）
```json
{
  "id": "hammer_copper",
  "name": "铜锤",
  "icon": "item-hammer-copper",
  "maxStack": 1,
  "behaviors": [
    { "type": "tool", "action": "smash", "reach": "single", "replaces": "hammer" },
    { "type": "weapon", "damage": 2 }
  ]
}
```
- **`tradeOffer` 原地替换规则**：当 `resultItemId` 的 `tool.replaces` 非空（如 `"hammer"`）时：
  1. 兑换前置校验：`inv.count(replaces) >= 1`（否则返回 `RejectReason.MissingItem`）；
  2. 已持有判定（`ownsCaveTradeResult`）：若背包中已有 `hammer_copper` 则禁止重复兑换；
  3. 扣完材料与金币后，直接将 `hammer` 所在槽位替换为 `hammer_copper`（不需额外空位）；
  4. 商店列表过滤：持有 `hammer_copper` 后，普通商店不再出售普通 `hammer`（避免买回低级锤覆盖或占位）。
- **平衡论证**：
  - `sprinkler_quality` 商店原价 `2000` 金；打造材料直接卖价仅 `8×18 + 3×60 + 4×90 = 684` 金（约原价 34%），外加 2–3 天下洞时间投入，把下洞收益精准转化为「农田自动化」而非单纯刷钱；
  - `hammer_copper` 专注敲石、采矿与地洞战斗，与商店 `2000` 金的 `hoe_copper` / `watering_can_copper` 职能完全正交，绝不破坏农具金币进阶线。

---

## 四、海滩漂流旧物、多源物证拾取、商人情境对话与地表微妙异象

### 4.1 海滩漂流旧物机制（`src/content/drift-relics.json`，锁定 2 件）

- **配置驱动，本版 2 件**：

  | `itemId` | 中文名 | 进入漂流池的条件（解锁） |
  | --- | --- | --- |
  | `drift_toy_boat` | 小木船 | `day >= 4` **或** `caveReturnedOnce === true` |
  | `drift_small_shoe` | 小布鞋 | `collectedFragments` 已含 `drift_toy_boat` **或** `caveLayer2ReturnedOnce === true` |

```json
{
  "chance": 0.25,
  "pityDays": 4,
  "relics": [
    {
      "itemId": "drift_toy_boat",
      "unlock": { "minDay": 4, "orCaveReturnedOnce": true }
    },
    {
      "itemId": "drift_small_shoe",
      "unlock": { "afterCollected": "drift_toy_boat", "orCaveLayer2ReturnedOnce": true }
    }
  ]
}
```

- **物品定义（`src/content/items.json`）**：两件均为 `maxStack: 1`，`behaviors: [{ "type": "furniture", "plane": "floor" }, { "type": "lore", "loreId": "<itemId>" }]`，无 `sellable`。
  - `drift_toy_boat`「小木船」，`icon: "item-drift-toy-boat"`；
  - `drift_small_shoe`「小布鞋」，`icon: "item-drift-small-shoe"`。
  - 物品栏提示与查看面板正文写入 `strings.zh.json` 的 `lore.drift_toy_boat` / `lore.drift_small_shoe`，逐字采用 FaFaLore 定稿 `/workspace/drafts/2026-12-18-cave-layer2-lore.md` 第 3.2 节。不可售、不可进出货箱。

- **清晨刷新规则（在 `advanceDay` 的 `refreshBeachShells` 之后执行，函数 `refreshBeachDrift`）**：
  1. **已有漂流物在沙滩上**（`state.beachDrift !== null`）：不刷新、不消失、不重新抽取，`driftMissDays` 保持不变（不参与贝壳每日 40% 消失，避免玩家错过产生遗憾）。
  2. **构建候选池**：按 `drift-relics.json` 中 `relics` 的配置顺序，取「未进入 `collectedFragments` 且已解锁」的条目。
  3. **候选池为空**（两件都未解锁，或两件都已拾取）：不生成，并把 `driftMissDays` 置 `0`。
  4. **判定是否冲上岸**：本次清晨算作第 `driftMissDays + 1` 个等待日；若 `driftMissDays + 1 >= pityDays`（即连续 3 个等待日未出后的第 4 个等待日）则保底 `100%` 冲上岸，否则以 `chance`（`25%`）判定。
     - 未命中：`driftMissDays += 1`，结束。
  5. **选定物件（顺序锁定，不按权重）**：候选池中**配置顺序最靠前**的一件。因此两件都未拾取且都已解锁时，**必定先出 `drift_toy_boat`**；`drift_toy_boat` 已拾取后才会出 `drift_small_shoe`。结果完全确定，无歧义。
  6. **落点选择**：在沙滩范围 `SAND_X0..SAND_X1, SAND_Y0..SAND_Y1` 中，排除 `BOAT_CELL (12, 3)` 与所有现有 `state.shells` 占用格，随机选 1 格写入 `state.beachDrift = { x, y, itemId }`，并置 `driftMissDays = 0`。
     - 若当天没有任何合格沙滩格：不生成，`driftMissDays` **不增加**（不因无落点而消耗保底进度）。
  7. **同一时间沙滩上最多只存在 1 件漂流旧物**（由单一 `beachDrift` 字段保证）。
  8. **完全独立于贝壳上限**：不计入 5 只贝壳上限，不触发贝壳切比雪夫间距排斥，也不阻挡贝壳生成（仅避免同格重叠）。反向同理：`refreshBeachShells` 不读取、不清除 `beachDrift`，且贝壳生成时避开 `beachDrift` 所在格。
  9. **拾取后的保底重置**：成功拾取任意 1 件后，`beachDrift = null`、`driftMissDays = 0`；若仍有下一件已解锁且未拾取的漂流物，其保底从下一次清晨重新计数，下一件最早在拾取后的第 1 个清晨出现（不会在拾取当天补刷）。

- **交互与零打扰**：
  - 平时零飘字、无碰撞（不挡路）；小木船与小布鞋外观与可捡贝壳轮廓明显区分。
  - 玩家任意手持状态靠近（切比雪夫距离 ≤ 1）时显示轻量高亮框 + 2 字动词 **`拾取`**。
  - 执行 `pickDriftRelic(ctx, cell)`：**0 体力、2 分钟**；背包满返回 `RejectReason.InventoryFull`，漂流物留在沙滩不消失、`driftMissDays` 不变；成功则入包、`collectedFragments.push(itemId)`、`beachDrift = null`、`driftMissDays = 0`。
  - 入包后点击或室内摆放均统一复用 `ModalKind.Lore` 查看面板与 `1×1` 室内地板家具摆放/收回体系，**绝不强制交给商人**。

### 4.2 多源物证拾取钩子（`src/content/relic-discoveries.json`，保留但默认关闭）

为后续「翻土或洞内采矿时极低概率偶得唯一旧物」保留统一配置驱动钩子，本版**不投放任何偶得旧物**：

```json
{
  "discoveries": []
}
```

- **执行规则（统一函数 `tryDiscoverRelic(ctx, source)`）**：
  - 配置条目字段：`itemId`、`source`（仅允许 `"till"` 或 `"caveMineOre"`）、`chance`、`minDay`、`requiresCaveRevealed`、`requiresCaveLayer2Unlocked`、`enabled`（默认 `false`）。
  - 挂接点：`till`（翻土）、`caveMineOre`（洞内采矿）成功提交后调用；配置为空或全部 `enabled: false` 时直接返回，不做任何随机判定。
  - 过滤条件：`enabled === true`、`!collectedFragments.includes(itemId)`、满足进度门控、且 `ctx.canGive(itemId, 1)`（背包满则跳过本次判定，**绝不吞掉唯一旧物**）。
  - **`smash`（敲碎石块）不是合法 `source`**：解析时若出现 `source: "smash"` 直接报配置错误。已锁定规则「石块砸开不掉石材，也不掉任何物品」在本版**完全不变**。
  - FaFaLore 第 3.3 节的翻土偶得意象仅为后续方向，本版不新增 `relic_*` 偶得物品，也不改动石块规则。

### 4.3 商人情境对话触发机制（`src/content/merchant-context-dialogues.json`）

在现有黑板与 `src/sim/dialogue-flow.ts` 上建立统一配置驱动的商人情境台词表，接管 v9 已实装的 `merchant_cave_1..3`，并接入 FaFaLore 定稿的 `merchant_cave2_1..3` 与 `merchant_relic_1..3`：

- **Schema 定义**：
  ```ts
  export interface MerchantContextDialogueDef {
    readonly id: string;                              // 对应 dialogues.json 中的台词 ID
    readonly tier: 1 | 2 | 3;                          // 优先级档位，数字越小越先播
    readonly order: number;                           // 同档内播放顺序，从 1 开始
    readonly requiresCaveReturnedOnce?: boolean;
    readonly requiresCaveLayer2ReturnedOnce?: boolean;
    readonly requiresPreviousInTierSeen?: boolean;     // 同档前一条已播才可播（顺序链）
    readonly requiresCarryingAnyRelic?: boolean;       // 背包当前持有任意 relic_* 或 drift_* 物件
  }
  ```

- **锁定配置**：

```json
{
  "dialogues": [
    { "id": "merchant_cave_1", "tier": 1, "order": 1, "requiresCaveReturnedOnce": true },
    { "id": "merchant_cave_2", "tier": 1, "order": 2, "requiresCaveReturnedOnce": true, "requiresPreviousInTierSeen": true },
    { "id": "merchant_cave_3", "tier": 1, "order": 3, "requiresCaveReturnedOnce": true, "requiresPreviousInTierSeen": true },
    { "id": "merchant_cave2_1", "tier": 2, "order": 1, "requiresCaveLayer2ReturnedOnce": true },
    { "id": "merchant_cave2_2", "tier": 2, "order": 2, "requiresCaveLayer2ReturnedOnce": true, "requiresPreviousInTierSeen": true },
    { "id": "merchant_cave2_3", "tier": 2, "order": 3, "requiresCaveLayer2ReturnedOnce": true, "requiresPreviousInTierSeen": true },
    { "id": "merchant_relic_1", "tier": 3, "order": 1, "requiresCaveReturnedOnce": true, "requiresCarryingAnyRelic": true },
    { "id": "merchant_relic_2", "tier": 3, "order": 2, "requiresCaveReturnedOnce": true, "requiresCarryingAnyRelic": true, "requiresPreviousInTierSeen": true },
    { "id": "merchant_relic_3", "tier": 3, "order": 3, "requiresCaveReturnedOnce": true, "requiresCarryingAnyRelic": true, "requiresPreviousInTierSeen": true }
  ]
}
```

- **选择规则（每次玩家与商人交谈或打开商店时计算）**：
  1. 前提：`merchantPresent()` 为真。
  2. **每次来访最多 1 条**：若 `state.merchantContextLineDay === state.day`，本次不再播任何情境台词。
  3. 候选 = 配置中「`id` 不在 `seenContextualDialogues`」且满足全部 `requires*` 且 `dialogues.json` 中存在对应条目的台词。
  4. **优先级 1**：候选中存在 `tier: 1` 时，播 `tier: 1` 中 `order` 最小的一条（`merchant_cave_1..3` 按序）。
  5. **优先级 2**：否则候选中存在 `tier: 2` 时，播 `tier: 2` 中 `order` 最小的一条（`merchant_cave2_1..3` 按序）。由于 `caveLayer2ReturnedOnce` 为真时 `caveReturnedOnce` 必为真，第 1 层三句会先全部播完，再开始第 2 层三句，与 FaFaLore 第 2.4 节顺序建议一致。
  6. **优先级 3**：否则候选中存在 `tier: 3` 且满足 `caveReturnedOnce === true`、同时玩家**背包当前**持有任意 `relic_*` 或 `drift_*` 物件时，播 `tier: 3` 中 `order` 最小的一条（`merchant_relic_1..3` 按序）。加上 `requiresCaveReturnedOnce: true` 门控后，即使玩家第 4 天就在沙滩捡到「小木船」`drift_toy_boat` 带去见商人，在首次下洞返回前也不会提前触发违和台词，守住前期纯温暖日常基调；且只看背包，不看已摆在室内的旧物，与 FaFaLore 第 2.3 节一致。
  7. 播完后：把该 `id` 追加进 `seenContextualDialogues`，置 `merchantContextLineDay = state.day`。

- **零打扰与不强制收走**：
  - 情境台词作为交谈/打开商店时的前置 1 句照看者闲话，沿用现有 `talkId` + `openShop` 机制；**不新增多余弹窗、不阻断正常买卖与矿石打造**。
  - 商人**不收走、不收购、不要求交出**任何旧物，对话结束后旧物仍在玩家背包中。
  - 若某条 ID 在 `dialogues.json` 中缺失，触发时跳过该条，不报错、不卡住。

### 4.4 地表微妙异象（本期实装 2 种，纯视觉、零伤害、零挡路）

新增 2 种低成本纯视觉地面微细节（`state.surfaceAnomaly: { x: number; y: number; kind: SurfaceAnomalyKind } | null`），严格守住「白天地面 100% 安全治愈」铁律：

| `kind` | 视觉表现（程序化低模/贴花） | 触发条件（清晨 `advanceDay` 判定） | 选址约束 |
| --- | --- | --- | --- |
| `neat_pebbles` | 若干圆润小石子或贝壳排成一条过分整齐、间距几乎一致的弧线 | `day >= 6 && state.caveReturnedOnce`，清晨 `15%` 概率 | 二选一：① 帐篷/主屋门外 3–6 格内的 1 个**未耕地、无建筑、无作物、无石块、无洒水器**的空草格；② 南岸沙滩潮线上一格空沙滩格（避开船格 `BOAT_CELL (12, 3)`、所有贝壳与漂流旧物） |
| `wet_clay_prints` | 一小串细小圆润的粘土小脚印，走到一半就没有了 | `state.caveLayer2ReturnedOnce === true`，清晨 `20%` 概率 | 二选一：① 南岸空沙滩格（同上避让）；② 帐篷/主屋外空地的 1 个空草格（同 ① 的避让条件） |

- **判定顺序**：两种同时满足时按 `wet_clay_prints` → `neat_pebbles` 顺序各自掷骰，命中第一种即停止。
- **安全与生命周期约束**：
  - 全岛每日最多存在 **1** 处异象；次日清晨先清空前一日异象再重新判定。
  - **零碰撞、零交互、零飘字、零伤害**；玩家走过无任何提示或减速。
  - 异象所在格即使是沙滩，也不影响贝壳刷新与漂流旧物落点（异象可与贝壳相邻，但不同格）。
  - 若玩家在该格执行 `till`（翻土）、放置洒水器或建造建筑，该异象**立即静默清除**，绝不阻挡任何地面操作。

---

## 五、`SaveDto` v9 → v10 无损迁移、F1 调试、非目标与验收清单

### 5.1 `SaveDto` v9 → v10 结构升级与无损兼容

`src/sim/save-codec.ts` 中 `isSupportedSaveVersion` 扩充至 `10`，保存时统一写 `version: 10`：

| 字段 | 类型 | v10 作用 | v9 及更早旧档无损迁移策略 |
| --- | --- | --- | --- |
| `caveLayer2Unlocked` | `boolean` | 第 1 层南墙封石是否已敲开 | 默认 `false` |
| `caveLayer2ReturnedOnce` | `boolean` | 是否曾从第 2 层返回过（含第 2 层晕倒回床） | 默认 `false` |
| `caveLayers` | `Record<string, SaveCaveLayerDto>` | 按层 ID（`"cave_1"` / `"cave_2"`）保存当日剩余矿点、怪物、玩家格与 `lastPlayerDir` | 若 `version <= 9` 且存在旧字段 `caveState`，自动迁入 `caveLayers["cave_1"]`；若旧档 `location === "cave_1"`，无缝留在原格不踢出。v10 不再写出 `caveState`。 |
| `SaveCaveMonsterDto.stance / aimDx / aimDy` | `"idle" \| "windup" \| "staggered"`, `number`, `number` | 保存「学步的」蓄步/踉跄姿态 | 旧档缺省补 `"idle", 0, 0` |
| `SaveCaveLayerDto.lastPlayerDir` | `{ dx: number; dy: number }` | 记录玩家上步方向供模仿判定 | 旧档缺省补 `{ dx: 0, dy: 1 }` |
| `collectedFragments` | `readonly string[]` | 已拾取的全部唯一旧物（含第 1 层 3 件、第 2 层 3 件、漂流旧物 2 件） | 沿用 v9 值；漂流旧物拾取也写入此数组，无需新增集合 |
| `beachDrift` | `{ x: number; y: number; itemId: string } \| null` | 当前冲上沙滩的漂流旧物（最多 1 件，`itemId` 为 `drift_toy_boat` 或 `drift_small_shoe`） | 默认 `null` |
| `driftMissDays` | `number` | 漂流旧物共享保底计数（两件共用 1 个计数） | 默认 `0` |
| `seenContextualDialogues` | `readonly string[]` | 已播过的唯一商人情境台词 ID（9 条范围内） | 若旧档 `merchantCaveLineSeen = N`（0..3），补入 `merchant_cave_1` 至 `merchant_cave_N`；之后 `merchantCaveLineSeen` 不再作为判定依据。若 v10 档同时带有 `merchantCaveLineSeen`，以 `seenContextualDialogues` 为准。 |
| `merchantContextLineDay` | `number` | 上次播放情境台词的天数 | 取旧档 `merchantCaveLineDay`（v9 运行态字段，若旧档未写出则 `-1`） |
| `surfaceAnomaly` | `{ x: number; y: number; kind: "neat_pebbles" \| "wet_clay_prints" } \| null` | 当日地表微妙异象 | 默认 `null` |

### 5.2 F1 调试面板新增项（`src/debug/debug-panel.ts`）

在 `SimDebug` 与 F1 调试面板地洞/海滩分组下新增 6 个快捷按钮：
1. `解锁第2层`（置 `caveRevealed = true`、`caveLayer2Unlocked = true`）
2. `直达地洞2层`（自动解锁并传送至 `cave_2` `(7, 2)`）
3. `赐予铜锤+窑矿`（给予 `hammer_copper` 并追加 `cave_ore ×10, cave_crystal ×5, cave_kiln_core ×10`）
4. `生成漂流旧物`（沙滩当前无漂流物时，按 4.1 第 5 步的顺序规则在合格沙滩格刷出下一件未拾取的漂流旧物，忽略概率与解锁条件）
5. `触发地表异象`（切换生成 `neat_pebbles` / `wet_clay_prints`）
6. `重置商人情境台词`（清空 `seenContextualDialogues` 与 `merchantContextLineDay`）

### 5.3 非目标（本文件不规定）

- 第 3 层地图与通道开启（`cave_2` 的 `deepSealCells` 本版仅作封闭深门占位）。
- `bowl_keeper`（「守碗的」）与 `deep_sleeper`（「深处睡着的」）的行为实装。
- 翻土 / 洞内采矿偶得旧物的实际投放（`relic-discoveries.json` 本版为空且默认关闭）；石块砸开仍不掉任何物品。
- 来访前夜船影等其他地表异象方向（FaFaLore 第 4.2 节其余提案）。
- 正式 3D 精模、材质美术资产与音效制作（沿用程序化低模 + 洞内冷暗 uniform 占位）。

### 5.4 可观察验收清单（面向 FaFaQA 浏览器实测）

1. **封石开启与双向切层**：持锤靠近 `cave_1` 南墙 `(7, 13)` 显示 `敲开`（不持锤无世界字），敲开扣 12 体 15 分并永久变为下行梯；靠近显示 `下去`，切入 `cave_2` `(7, 2)`；靠近 `cave_2` `(7, 1)` 显示 `上去` 返回 `cave_1` `(7, 12)`。
2. **当日进度保留**：在 `cave_2` 挖掉 2 处矿点并打残 1 只怪，上梯回 `cave_1` 再下回 `cave_2`，已挖矿点与怪物残血保持不变；睡一觉后次日两层均刷新。
3. **第 2 层 3 件遗物**：西窑室 `(1, 3)` 可拾取「窑砖」、东窑室 `(14, 9)` 可拾取「手模」、南窑底深厅 `(3, 12)` 可拾取「小陶哨」；拾取后可打开 `ModalKind.Lore` 面板看到 FaFaLore 定稿正文，并可在室内地板 `1×1` 摆放/收回；睡一觉后已拾取遗物不再出现。
4. **「学步的」读招与踉跄**：进入 `toddler` 5 格警戒内，其先停顿摇晃蓄步（不瞬移打人）；玩家侧移 1 格后它沿原轴直线迈 2 格且落脚不追打；玩家挥锤击中存活的 `toddler`，其蓄步被打断并踉跄后退，当回合不反击。
5. **进阶打造回流**：在商人处分别兑换 `sprinkler_quality`（种到农田次日自动浇 3×3）与 `hammer_copper`（原地替换 `hammer` 不占新格，攻击变 2 伤、洞内采矿变 4 体力，且不可重复兑换）。
6. **漂流旧物与零打扰**：第 4 天或首次下洞返回后，「小木船」`drift_toy_boat` 冲上沙滩且不随次日消失；拾取小木船后（或从第 2 层返回后），之后的清晨可能冲上「小布鞋」`drift_small_shoe`；沙滩上任何时刻最多 1 件漂流旧物，且不影响 5 只贝壳上限；平时零飘字、不挡路，靠近显示 `拾取`，拾取后可在 `ModalKind.Lore` 面板阅读定稿正文并在室内地板 `1×1` 摆放/收回。
7. **商人情境台词**：从第 2 层返回后找商人，先按序听完 `merchant_cave_1..3`，再按序听 `merchant_cave2_1..3`；两段都播完后，背包带着任意 `relic_*` / `drift_*` 旧物来访时按序听 `merchant_relic_1..3`；每次来访最多 1 条，播完平滑进入商店，旧物不被收走。
8. **地表异象**：清晨偶现 `neat_pebbles` / `wet_clay_prints` 纯视觉细节，走过无伤害、翻土或建造直接静默清除。
9. **UX 铁律**：全程 HUD 仅 4 项数字（无独立血条），世界空间零常驻标牌/说明整句。

### 5.5 单元测试覆盖点（面向 FaFaDev Vitest）

1. **地图与切层**：`parseCaveLayerDef` 校验 `cave-layer-2.json` 全连通；3 件遗物 `relic_kiln_brick (1,3)`、`relic_hand_mold (14,9)`、`relic_clay_whistle (3,12)` 均在 `Floor` 且可达，与梯口、出生点、14 个矿点候选、4 个怪物点、深层封口零重叠；`cavePickFragment` 在 `cave_2` 可拾取且写入 `collectedFragments`，次日不重生；`caveUnsealLayer2` 体力不足拒绝、成功永久解锁；同日 `cave_1` ↔ `cave_2` 往返保持各自 `caveLayers` 状态不重刷；换日清空重刷。
2. **「学步的」AI 状态机**：`idle → windup → 2-step stride → idle` 完整 2 拍循环；对角等距模仿 `lastPlayerDir`；蓄步遇墙/安全区 `y <= 2` 截停；受击触发 `staggered` 取消 `windup`、尝试击退 1 格且同回合跳过攻击；`cave_2` 晕倒保留全背包且置 `caveLayer2ReturnedOnce = true`。
3. **进阶打造与铜锤替换**：`caveMineOre` 产 `cave_kiln_core` 原子背包校验；`tradeOffer` 兑换 `sprinkler_quality` 与 `hammer_copper`（原地替换 `hammer`、满包可换、`oncePerSave` 禁二兑、`hammer_copper` 伤害 = 2、采矿耗 4 体）。
4. **漂流旧物**：`drift_toy_boat` 解锁（`day >= 4 || caveReturnedOnce`）；`drift_small_shoe` 解锁（已拾取 `drift_toy_boat` 或 `caveLayer2ReturnedOnce`）；两件都未拾取且都解锁时只出 `drift_toy_boat`；`beachDrift !== null` 时清晨不替换、不消失；连续 3 个等待日未出后第 4 个等待日保底必出；无合格落点时不生成且 `driftMissDays` 不增加；候选池为空时 `driftMissDays` 归 0；拾取后 `driftMissDays = 0` 且当天不补刷；不计入 5 贝壳上限、不参与 40% 消失、贝壳生成避开漂流物格；背包满拾取失败时漂流物保留；拾取写 `collectedFragments`。
5. **偶得钩子**：`relic-discoveries.json` 为空或 `enabled: false` 时 `till` / `caveMineOre` 不产出旧物；`source: "smash"` 配置报错；注入启用配置时验证防重与满包不吞物；敲碎石块仍不掉任何物品。
6. **商人情境台词**：`tier` 优先级 1 → 2 → 3；同档按 `order` 顺序且前一条已播才播下一条；`caveReturnedOnce === false` 时即使第 4 天背包带着 `drift_toy_boat` 来访也不触发 `merchant_relic_1`；每次来访最多 1 条；`seenContextualDialogues` 防重；`requiresCarryingAnyRelic` 只看背包，已摆在室内的旧物不触发；对话后背包旧物数量不变。
7. **地表异象**：选址避开农田、建筑、作物、石块、洒水器、贝壳、漂流物与船格；每日最多 1 处；`till` 或建造覆盖立即清除；次日清晨清空。
8. **存档 v9 → v10 无损迁移**：读取 v9 存档（含 `location: "cave_1"`、`caveState`、`merchantCaveLineSeen: 2`）反序列化后无缝迁入 `caveLayers["cave_1"]` 与 `seenContextualDialogues: ["merchant_cave_1", "merchant_cave_2"]`，`caveLayer2Unlocked`、`caveLayer2ReturnedOnce` 为 `false`，`beachDrift`、`surfaceAnomaly` 为 `null`，`driftMissDays` 为 `0`；再序列化为 v10 往返一致，且不再写出 `caveState`。
