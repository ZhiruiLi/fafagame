# 地洞第一刀升级：防软锁 + 地洞独立血条 HP —— 正式玩法与系统规格

- 文档性质：**第一刀正式玩法与系统规格（待 FaFaBoss 审定后交 FaFaDev 实施）**
- 依据版本：`ZhiruiLi/fafagame` `master@1ad0957`（`1ad0957f3555792c9a803690796be3952e9bc649`，feat(cave): 地洞东扩 24×14、三只新怪、崂山白泥画门、鬼打墙与存档 v11 (#55)），只读核对，未改仓库、未开 PR。
- 背景：用户试玩 `1ad0957` 后反馈地洞卡死等问题，并**已批准两刀升级方案**：第一刀＝彻底修卡死软锁 + 进矿井独立血条 HP + 地洞手作粘土风视觉重做；第二刀＝实时轻量动作 + 侧滚脱困 + 蓄力拍飞撞墙/连环撞怪 + 怪物前摇破招。用户**明确推翻**原 MVP「地洞与地表共用体力、无独立血条」的约定。
- 本规格覆盖：① 软锁消除；② 独立 HP 与双资源拆分；③ 第一刀兼容与第二刀接口；④ QA 与 Vitest 覆盖。**地洞粘土视觉重做由 FaFaArt 的资产与指导负责，本规格不规定其内容**，只要求视觉改动不得改变本文的格子规则、动词与 HUD 位置。
- 本文不规定＝本文件没写，不代表以后不能做。

---

## 0. `master@1ad0957` 核对事实（规格据此撰写）

| 项 | 实际代码 / 配置 |
| --- | --- |
| HUD 铁律（`AGENTS.md`「目录」节） | 「HUD 的常驻数字只有天数、时刻、金币和体力。」 |
| 怪物配置 | `src/content/cave-monsters.json`：字段 `maxHp`（怪物自身血量）、`staminaDamage`（对玩家伤害，当前扣体力）。已实装 5 种：`tuantuan` 团团 3 / 12，`toddler` 学步的 4 / 16，`unrounded` 团不拢的 5 / 10（按体型 `unroundedDamageForSize`：size 0→10、1→12、2→14），`wall_patcher` 补墙的 5 / 10（并推玩家 1 格），`queuer` 排队的 2 / 6（同组每回合最多 2 只相邻成员攻击）。未实装：`bowl_keeper` 守碗的（`implemented: false`，18）、`deep_sleeper`（非敌对）。 |
| 体力 / 时间消耗 | `src/content/balance.json`：`staminaMax 100`；`staminaCost`：`caveMove 0`、`caveHit 4`、`caveMine 6`（铜锤 −2，最低 1）、`cavePickFragment 0`、`caveUnseal 12`；`minuteCost`：`caveMove 1`、`caveHit 2`、`caveMine 5`、`cavePickFragment 2`、`caveUnseal 15`。 |
| 地洞规则 | `src/sim/cave-rules.ts`：`caveMove`、`caveHitMonster`、`caveMineOre`、`caveUnsealLayer2`、`cavePickFragment`、`stepCaveMonsters`、`exitCave`、`exitCaveLayer2`、`enterCaveLayer2`、`usePaintedDoor`、`isCaveCellBlocked`、`isMonsterTargetBlocked`、`isInPaintedDoorSafeZone`、`markCaveFaintReturned`。`caveHitMonster` 要求手持物带 `weapon` 行为且曼哈顿距离 = 1；`caveMineOre` 要求 `holdingTool(ctx, "smash")`，切比雪夫距离 ≤ 1。 |
| `staggered` 现状 | `CaveMonsterStance = "idle" | "windup" | "staggered"`。**只有** `rolling_grow`（团不拢的）和 `mimic_stride`（学步的）在 `stepCaveMonsters` 中检查 `staggered` 并跳过本回合；团团、补墙的、排队的目前不读取 `staggered`。 |
| 怪物不可进入区 | `isMonsterTargetBlocked`：`cell.y <= safeMaxY`（两层 `safeMaxY = 2`）或画门安全圈（距任一生效画门 `frontCell` 曼哈顿 ≤ 1）对怪物禁入。 |
| 晕倒 | `src/sim/action-runner.ts` `commitActionCost`：扣费后 `stamina === 0` 即 `finishFaint`；`stepCaveMonsters` 中怪物伤害把体力扣到 0 也 `finishFaint`。`finishFaint` → `commitMorning`：次日、`timeMinutes 0`（06:00）、`stamina = staminaMax`、`indoors: true`、`location: "tent"`、清空当日 `caveLayers`。背包不在重置项内，全部保留。 |
| 食物 | `src/content/items.json`：食物行为是 `{ "type": "food", "heal": N }`（**不是** `food.stamina`/`food.hp`）。可吃的只有 `fruit` 果子 `heal 30`、`fish` 鱼 `heal 50`。`eatSlot`（`src/sim/commerce-and-bag.ts`）直接加体力，不检查是否已满、不推进时间、不推进怪物回合。满体力拦截只在 `src/view/interaction-router.ts`（手持食物按使用键、物品栏左键路径）判断 `world.stamina >= world.staminaMax`；背包右键「使用」直接调用 `onEatSlot`，满体力也会消耗食物。 |
| 按键 | `src/view/interaction-router.ts`：地洞方向键 `WASD`/方向键缓冲到 `bufferedCaveDir`，使用键 `Space`；`KeyI` 背包、`Escape`、`Digit1..9`。**键盘 `Shift`（`ShiftLeft`/`ShiftRight`）没有任何绑定**；`shiftKey` 只作为鼠标点击修饰键传入背包，用于「Shift 速移」（`strings.zh.json` `bagControlsHint`）。布局模式判断 `isLayoutMode`，弹窗判断 `ui.isBlockingWorld`。 |
| 被阻挡反馈 | `src/view/island-game.ts` `stepCaveGridMove`：`caveMove` 返回 `BadCell` 时只把冷却设为 `0.08`，`showFailure` 对 `BadCell` 不做任何事 → 完全无反馈。 |
| 地洞动词 | `src/view/cave-interaction.ts` `describeCaveCellAction`：怪物只有在手持 `weapon` 且曼哈顿 = 1 时 `actionable`，标签 `prompts.hitMonster = "敲击"`；否则无标签、按 `Space` 无反应。 |
| HUD 体力卡 | `src/view/ui/hud-view.ts`：底部居中停靠，顺序为快捷栏 → 装备区 → 体力卡；体力卡 `86×86`，`x = equipRect.x + equipW + dockGap`，`y = bottomY - 86`，`bottomY = logicalH - 12`；`HudCue` 只有 `Stamina/Gold/Day/Hotbar`。 |
| 存档 | `src/sim/types.ts` `SaveDto` 当前 `version: 11`（`captureSave` 写 `version: 11`）；`isSupportedSaveVersion` 接受 1–11。无 `hp`/`maxHp`。 |
| F1 调试 | `src/debug/debug-panel.ts` 有「模拟受击(-12体)」→ `simulateCaveHit(12)`（`src/sim/sim-debug.ts`，扣体力，扣到 0 触发晕倒）。 |
| 飘字 | `interaction-router.ts` `handleCaveTurnResult` 与 `island-game.ts` `stepCaveGridMove` 对 `playerHit` 事件都弹 `-<damage> 体力`。 |

### 0.1 第 1 层 `(13, 4)` 周边真实地形

`cave-layer-1.json` 局部（x 从 10 到 16）：

```
        x:  10 11 12 13 14 15 16
   y=2       #  #  #  #  #  #  #
   y=3       #  #  .  .  .  #  #
   y=4       .  #  .  .  .  #  .
   y=5       .  .  .  .  .  .  .
```

- `(13, 4)` 四邻 `(13, 3)`、`(12, 4)`、`(14, 4)`、`(13, 5)` 全是地面；它本身是矿点候选（`oreNodes.candidates` 含 `{13,4}`），\((14, 5)\) 也是矿点候选。
- 它北面的 `(13, 3)` 是这个「南开口小凹室」的内侧：北 `(13, 2)`、西 `(11, 3)`、东 `(15, 3)` 是墙，只有 `(12, 3)`、`(14, 3)`、`(13, 4)` 三个出口。
- **坐标差异说明**：玩家站在 `(13, 4)` 时有 4 个出口，2 只团团 + 1 块矿石最多堵 3 个，按静止局面仍有 1 个出口；而站在 `(13, 3)` 时只有 3 个出口，\((13, 4)\) 刷出矿石、\((12, 3)\) 与 \((14, 3)\) 各一只团团即可完全封死。因此下文 1.4 以 `(13, 3)` 为完全软锁局面推演，同时给出 `(13, 4)` 局面；两者都用同一套规则脱困。
- 另核对：两层地图都**没有只有 1 个出口的死胡同格**；枚举第 1 层全部 12870 种、第 2 层全部 24310 种当日矿点组合，从出生点 `(7, 2)` 出发、不挖矿也能走到梯子旁。所以只靠矿石不会把玩家困住，软锁一定包含怪物。

---

## 1. 彻底消除地洞卡死软锁（0% 软锁保证）

### 1.0 根因

玩家没带锤子进洞，在第 1 层南开口小凹室被 2 只团团和矿石堵住。`1ad0957` 中：只有带 `weapon` 行为的锤子/铜锤能打怪（`caveHitMonster`），只有 `smash` 工具能敲矿；怪物完全阻挡移动（`isCaveCellBlocked` 把怪物格视为阻挡）；被阻挡的移动、无武器时对怪按使用键都直接失败且不推进回合，怪物也不会因此行动。于是没有任何合法动作能改变局面，形成 100% 软锁。并且即使带了锤子，体力 < 4 时 `caveHitMonster` 返回 `NotEnoughStamina`，同样不推进回合，也会软锁。

### 1.1 任意工具 / 空手防身：「推开」（`caveShove`）

**触发**
- 玩家在地洞任意层，目标格上是存活的可战斗怪物（团团、学步的、团不拢的、补墙的、排队的），且曼哈顿距离 = 1。
- 按 `Space` 或左键对该格使用时：
  - 手持 `hammer` 或 `hammer_copper`，且 `stamina >= staminaCost.caveHit`（4）→ 沿用现有 `caveHitMonster`「敲击」。
  - 其他一切情况 → `caveShove`「推开」：空手、斧头、锄头及各级锄、水壶及各级水壶、钓竿、种子、食物、矿石、旧物、家具等；**以及手持锤子/铜锤但体力 < 4**。
- 新增模拟命令 `caveShove(ctx, cell)`（`src/sim/cave-rules.ts`）。

**数值（锁定）**
- 体力消耗 **0**；时间 **1 分钟**（与 `caveMove` 相同，建议 `balance.json` 新增 `staminaCost.caveShove = 0`、`minuteCost.caveShove = 1`）；成功后**推进 1 个怪物回合**。
- 对怪物伤害 **0**，不击杀、不掉落。因此 0 体力推开不能替代锤子（锤子 1 伤 / 4 体 / 2 分钟，铜锤 2 伤）。
- 无冷却。

**位移规则**（推击方向 `(dx, dy) = 怪物格 − 玩家格`）
1. 怪物身后 1 格 `B = 怪物格 + (dx, dy)` 对怪物可落脚 → 怪物退到 `B`（击退 1 格）。
2. 否则 → 玩家与该怪物**交换格子**（借力侧滑脱困）。
3. 「对怪物可落脚」＝ `Floor`，且无矿石、无其他怪物、无玩家，且 `B.y > safeMaxY`，且不在画门安全圈内。泥球不阻挡。
4. **换位保护**：若玩家当前格本身是怪物禁入格（`y <= safeMaxY` 或画门安全圈），不允许把怪物换进来，改为把怪物**挪到它自己的其他相邻可落脚格**，顺序：推击方向的左侧、右侧、身后以外的剩余方向；仍无 → 本次推开失败，只给 1.3 的被阻挡反馈，不推进回合、不耗时。玩家若因此无法从该怪物旁离开，仍可在安全圈/安全区内部移动到梯子（见 1.5）。
5. 被推开的怪物本回合 `staggered`：跳过本回合的移动与攻击。学步的若处于 `windup`，同时清零 `aimDx/aimDy`，打断冲刺。

**staggered 必须对 5 种怪都生效（实现改动点）**：`stepCaveMonsters` 需在团团（默认 `chase_step`）、补墙的（`wall_patrol`）、排队的（`queue_sync`，按成员逐只判断）分支开头增加与学步的/团不拢的相同的处理：若 `stance === "staggered"`，置回 `"idle"` 并 `continue`。排队的只跳过被标记的那一只，同组其他成员照常行动。

**5 种怪的边界**

| 怪物 | 推开效果 | 不触发的原有受击效果 |
| --- | --- | --- |
| 团团 | 击退 1 格或换位；本回合 `staggered`，不移动不攻击 | — |
| 学步的 | 同上；若在 `windup` 则打断，清瞄准方向 | — |
| 团不拢的 | 击退或换位；本回合 `staggered` | 0 伤害，**不掉泥球、不缩小**（`unroundedDrop` 不发生） |
| 补墙的 | 击退或换位；本回合 `staggered`，不推玩家、不抹墙 | 不设置 `returningToWall` |
| 排队的 | 只作用于被推的那 1 只：击退或与玩家换位；该只本回合 `staggered` | 不拆散同组其他成员的回合逻辑 |

**动词（零常驻标签）**：面向相邻怪物时，手持锤子/铜锤且体力 ≥ 4 显示「敲击」；其余显示「推开」。不满足距离时不显示。

**其他**：推开不改变朝向以外的状态；若推开的 1 分钟使时间到达日终，按现有日终流程结算。

### 1.2 兜底脱困：`Shift` 侧滑 / 翻滚（`caveEvade`）

**按键**（已核对 `Shift` 键盘无绑定，只有背包内 Shift+点击「速移」，背包打开时世界输入被屏蔽，不冲突）
- `ShiftLeft`/`ShiftRight` + 方向键（`WASD`/方向键）：朝该方向脱困，同时把角色朝向改为该方向。
- 单按 `Shift`：沿当前朝向（`caveFacingCell(playerCell, yaw)`）脱困。
- `Shift` + 方向键时，该方向键**不得**同时触发普通 `caveMove`（按下 `Shift` 期间方向键不写入 `bufferedCaveDir`，也不被 `stepCaveGridMove` 当作移动）。
- 仅在地洞内生效；地表与室内按 `Shift` 无效果。
- 布局模式（`isLayoutMode`）、任何阻塞弹窗（`ui.isBlockingWorld`，含背包、画门选点、对话）、梯子/画门转场遮罩期间（`!fx.isShadeIdle`）一律屏蔽。
- 新增模拟命令 `caveEvade(ctx, dx, dy)`。

**数值（锁定）**：体力 0；时间 1 分钟（建议 `staminaCost.caveEvade = 0`、`minuteCost.caveEvade = 1`）；成功后推进 1 个怪物回合；冷却 **2 回合**（使用后接下来 2 个已推进的回合内不可再用；冷却为运行时状态，不入存档，读档/进出洞清零）。

**落点优先级**（`F1 = 玩家格 + 方向`，`F2 = 玩家格 + 2×方向`）
1. `F1` 有怪，且 `F2` 是空 `Floor`（无矿、无怪、非墙/封石/梯子）→ 翻滚穿过，落到 `F2`。
2. `F1` 有怪，但 `F2` 被堵（另一只怪、墙、矿、封石、地图边缘、梯子）→ 与 `F1` 的怪**无敌换位**；若玩家当前格是怪物禁入格，按 1.1 第 4 条的侧挪规则处理怪物，无处可挪则视为 ④。
3. `F1` 是空 `Floor` → 滑步：若 `F2` 也是空 `Floor` 则滑 2 格，否则滑 1 格；不穿墙、矿、怪、封石。
4. `F1` 是墙、矿石、未开封石、梯子或地图边缘 → 只触发 1.3 被阻挡反馈，**不消耗冷却、不推进回合、不耗时**。
- 冷却中按 `Shift`：不执行，给 1.3 的轻微反馈（不推进回合）。
- 被穿过或被换位的怪物本回合 `staggered`（跳过攻击），防止落地即挨打。
- 玩家位移经过或落到画门 `frontCell` 时，沿用 `caveMove` 的画门自动发现；鬼打墙计数按玩家实际经过的格子逐格调用 `updateGhostWallOnMove`。

### 1.3 被阻挡反馈

- 地洞中移动撞墙、矿石、未开封石、怪物或地图边缘（`caveMove` 返回 `BadCell`）时，仍不耗体力、不耗时间、不推进回合。
- 新增：角色朝阻挡方向短促弹出再弹回，幅度约 **0.12 格**，时长约 **120ms**；同时播放**柔和低闷碰撞音**（可复用现有 `rockHit` 并降低音量，或新增短音，由实现与音频侧定）。
- 不弹文字、不加常驻标签。

### 1.4 `(13, 4)` 凹室软锁逐拍推演

**局面 A（完全软锁，无锤、体力 0）**：玩家在 `(13, 3)`；矿石在 `(13, 4)`；团团甲在 `(12, 3)`，团团乙在 `(14, 3)`。北、西墙在 `(13, 2)`、`(11, 3)`、`(15, 3)`。
- 现状：向南撞矿、向西/东撞怪，全部 `BadCell` 且不推进回合；无武器按 `Space` 无反应 → 永久卡死。
- **推开路径**：面向西侧团团甲按 `Space` → 「推开」。甲身后 `(11, 3)` 是墙 → 与甲换位：玩家到 `(12, 3)`，甲到 `(13, 3)` 并 `staggered`。随后怪物回合甲跳过。玩家在 `(12, 3)` 向南走一步到 `(12, 4)`（\((12, 4)\) 不是矿点候选，必为空地），再向南到 `(12, 5)` 进入主通道。**共 1 次推开 + 2 步移动脱困。** 向东对乙同理，落到 `(14, 4)`。
- **Shift 路径**：面向西按 `Shift` → `F1 = (12, 3)` 有怪，`F2 = (11, 3)` 是墙 → 优先级 ② 换位，结果同上，之后 2 步离开。
- 若 `(12, 4)` 恰好被第三只怪占住：在 `(12, 3)` 向南推开该怪，其身后 `(12, 5)` 若空则击退，否则换位，玩家都能到达 `(12, 4)`。

**局面 B（玩家在 `(13, 4)`）**：\((13, 4)\) 有 4 个出口，2 只团团 + 1 块矿石至多堵 3 个，静止时至少剩 1 个出口可直接走开。若怪物在后续回合补位堵住最后出口，则至少有一只相邻怪物；对它推开：身后空则击退，身后堵则换位，玩家进入怪物原格，再用同样方法穿过怪物链。每个怪物格都能通过换位进入，而矿石不会单独封死通往梯子的路（0.1 枚举结果），因此可离开。

**体力 0 的锤子玩家**：持锤但体力 < 4 时，对怪改为「推开」，与无锤相同。

### 1.5 0% 软锁论证（两层通用）

1. 体力 0 时推开与 `Shift` 都可用；推开无冷却。
2. 相邻怪物：推开要么把它击退，要么与它换位，玩家进入它原来的格子（安全圈例外见 1.1 第 4 条）。
3. 矿石：不挖矿也能从出生点走到梯子（0.1 枚举），所以把矿石与怪物都视为障碍时，只要怪物可被「穿过」（换位），通往梯子的路始终存在。
4. 玩家位于怪物禁入格（`y <= 2` 安全区或画门安全圈）时：入口安全区与梯子相连，可不出安全区走到梯子；东侧画门安全圈 `(18,3) (19,3) (20,3) (19,4)` 内部互通，且怪物进不来，总能在圈内移动。
5. 因此任意装备、任意体力、任意怪物与矿石布局下，都存在有限步合法动作离开当前位置，0% 软锁。

---

## 2. 进矿井独立血条（HP）与双资源拆分

### 2.1 `AGENTS.md` HUD 规则同步更新

现行条文：
> HUD 的常驻数字只有天数、时刻、金币和体力。

更新后条文（交由实施时同步修改）：
> HUD 的常驻数字只有天数、时刻、金币和体力。地表与木屋室内不显示血条；进入地洞任意层后，在右下角体力条旁显示独立血条（HP），离开地洞后收起。

### 2.2 HP / 体力职责

- `maxHp = 100`，新档 `hp = 100`。HP 是玩家全局状态，不随进出洞重置。
- **怪物攻击改为扣 HP**：`stepCaveMonsters` 中所有扣 `ctx.state.stamina` 的怪物伤害改为扣 `ctx.state.hp`，下限 0；`hp === 0` 时 `markCaveFaintReturned` + `finishFaint`。
- 配置迁移：`cave-monsters.json` 的 `staminaDamage` 改名为 `hpDamage`，**数值不变**；`parseCaveMonsters` 同步读取 `hpDamage`。

| 怪物 | 怪物 `maxHp` | 旧字段 `staminaDamage` | 新字段 `hpDamage` | 备注 |
| --- | --- | --- | --- | --- |
| 团团 | 3 | 12 | 12 | |
| 学步的 | 4 | 16 | 16 | |
| 团不拢的 | 5 | 10 | 10 / 12 / 14 | `unroundedDamageForSize` 按体型，数值不变 |
| 补墙的 | 5 | 10 | 10 | 仍推玩家 1 格 |
| 排队的 | 2 | 6 | 6 | 同组每回合最多 2 只攻击，最多 12 |
| 守碗的（未实装） | 6 | 18 | 18 | 仅改名 |
| 深处睡着的（未实装） | 0 | 0 | 0 | 仅改名 |

- 飘字由 `-<N> 体力` 改为 `-<N> 生命`（`interaction-router.ts` 与 `island-game.ts` 两处 `playerHit`）。
- **继续扣体力**：挥锤敲击怪物（4）、敲矿（6，铜锤 4）、破封石（12）。移动、拾取碎片仍为 0。
- **HP 归 0**：地洞晕倒回床，沿用现有结算：背包全保留、次日 06:00 在床上（`tent`）醒来、`stamina` 回满、`hp` 回满 100、当日地洞状态清空；第 2 层晕倒仍置 `caveLayer2ReturnedOnce = true`，任意层晕倒置 `caveReturnedOnce = true`。
- **体力归 0**：
  - 地洞内体力被扣到 0 **不再晕倒**。需要修改：地洞动作经 `commitActionCost` 时，体力到 0 不触发 `finishFaint`（例如给 `ActionCostOptions` 增加开关，或地洞命令改用不触发晕倒的扣费路径）；并且体力已为 0 时执行 0 体力动作（移动、推开、`Shift`、拾取）也不能触发晕倒。地表原有「体力扣到 0 晕倒」保持不变。
  - 体力为 0 时：不能挥锤敲怪、敲矿、破封石（这些动作返回 `NotEnoughStamina`）；持锤对怪改走「推开」。仍可自由移动、进出画门、爬梯子、推开、`Shift` 脱困、拾取碎片、吃食物。
  - 以 0 体力离开地洞回到地表：不立即晕倒；地表仍按原规则，只有再次把体力扣到 0 的动作才晕倒。

### 2.3 睡眠与食物回血

- 正常入睡（`sleep`）、晕倒、日终：都经 `commitMorning`，`hp` 恢复到 `maxHp`，与体力回满同时发生。
- 食物：现有字段为 `food.heal`。规则：吃下食物时，体力 `+= heal`（上限 `staminaMax`），HP `+= heal`（上限 `maxHp`）。即果子 +30 体力且 +30 HP，鱼 +50 体力且 +50 HP。地表与洞内规则一致。
- 进食许可：只有**体力已满且 HP 已满**时拒绝进食（不消耗食物），沿用体力条提示；体力满但 HP 未满、或 HP 满但体力未满时允许进食。为此需同时修改 `interaction-router.ts` 的两处满体力拦截，并在 `eatSlot` 内加同一判断，补上背包右键目前满体力仍消耗食物的缺口。
- 洞内吃食物仍不推进时间、不推进怪物回合。

### 2.4 地洞专属 HUD 血条

- 地表、室内：不显示。
- 进入 `cave_1`/`cave_2` 任意层：在体力卡右侧紧邻滑出一张同高血条卡（高 86），样式复用体力卡的卡片、竖条与「当前/上限」数字，显示如 `100/100`；底部停靠总宽增加后重新居中。层间切换、画门跨层不收起。
- 离开地洞（爬梯、画门回地表不存在；晕倒、日终回床）：滑出动画反向收起。
- 低血量：`hp <= 25%`（≤ 25）时竖条与数字改为柔和警示色，可轻微呼吸，不闪烁刺眼；新增 `HudCue.Hp` 用于受伤/回复提示。
- 不新增文字标签、不新增按钮。

### 2.5 存档 `v11 → v12` 与 F1 调试

- `SaveDto` 新增 `hp: number`、`maxHp: number`；`captureSave` 写 `version: 12`；`isSupportedSaveVersion` 增加 12。
- `version <= 11` 的旧档：迁移时 `maxHp = 100`、`hp = 100`，其余字段沿用现有迁移链，无损。
- `v12` 读档：`hp` 夹在 `0..maxHp`；缺失或非法时按满血处理。若读档时人身在地洞且 `hp <= 0`，按满血处理。
- 怪物自身的 `hp` 字段（`SaveCaveMonsterDto.hp`）含义不变。
- F1：把「模拟受击(-12体)」改为「模拟受击(-12生命)」，`simulateCaveHit` 改为扣 HP，HP 到 0 触发晕倒；新增「HP -10」「HP 回满」「体力清零」「摆出 (13,3) 软锁局面」（传送到 `(13,3)`，在 `(13,4)` 放矿、`(12,3)`/`(14,3)` 放团团，并移除锤子）便于回归。

---

## 3. 第一刀兼容与第二刀接口

### 3.1 不变边界

- 不改地洞格子回合制主循环：玩家一个有效动作 → 推进回合 → `stepCaveMonsters`。
- 5 种怪的行为、数值（除伤害目标由体力改 HP）、掉落不变；`staggered` 只是补齐到全部 5 种怪。
- 4 扇白泥画门（`door_c1_entry`/`door_c1_east`/`door_c2_entry`/`door_c2_east`）：首次步行发现、主动交互、落点、安全圈不变；0 体力可使用。
- 鬼打墙规则不变。
- 旧档 v1–v11 迁移链保持可用，最终落到 v12。
- 布局模式与弹窗屏蔽沿用 `isLayoutMode` 与 `ui.isBlockingWorld`。
- 锤子/铜锤敲击、敲矿、破封石的体力与时间消耗不变。

### 3.2 第二刀预留（轻量，避免返工）

面向第二刀「实时轻量动作 + 侧滚脱困 + 蓄力拍飞撞墙/连环撞怪 + 怪物前摇破招」：
1. **统一伤害/击退事件载荷**：新增事件形如 `{ kind: "caveImpact", sourceId, targetId, damage, knockbackDir, knockbackDistance, staggered }`，第一刀的敲击与推开都发出它（推开 `damage 0`、`knockbackDistance 1`），表现层只订阅该事件。
2. **怪物前摇 `telegraph`**：复用学步的 `stance: "windup"` 与 `aimDx/aimDy`，第二刀扩展为通用前摇状态，不另起字段体系。
3. **独立 `caveEvade` 入口**：第一刀已是独立命令与按键，第二刀只替换其结算方式（回合 → 实时），不改输入映射。
4. **武器扩展位**：`items.json` 的 `weapon` 行为预留可选字段（如蓄力倍率、击退距离），第一刀不读取，缺省即当前行为。

---

## 4. QA 验收清单与 Vitest 覆盖点

### 4.1 实测场景

1. `(13, 3)` 软锁回归：无锤、体力 0、`(13,4)` 有矿、`(12,3)`/`(14,3)` 各一只团团。面向怪物显示「推开」；推开后换位到 `(12,3)`，两步走出。`Shift` 同样可脱困。
2. 持锤但体力 < 4，被怪包围：对怪显示「推开」并可脱困。
3. 撞墙、撞矿、撞怪、撞封石：角色微晃 + 低闷音，体力时间不变。
4. `Shift` + 方向、单按 `Shift` 四种落点优先级各走一遍；冷却 2 回合内再按不执行；背包打开、画门选点、布局模式下按 `Shift` 无效果；背包内 Shift+点击速移仍正常。
5. 推开团不拢的不掉泥球；推开学步的打断 `windup`；推开排队的只让该只停一回合；推开补墙的本回合不推玩家。
6. 进洞血条滑出，出洞收起；地表与室内无血条；HP ≤ 25 出现低血提示。
7. 被怪打只扣 HP，飘字 `-N 生命`；体力只被敲击、敲矿、破封石扣。
8. 体力 0：能走动、推开、`Shift`、用画门、爬梯；敲矿提示体力不足。
9. HP 0：晕倒回床，背包保留，次日 06:00，HP 与体力回满；第 2 层晕倒后 `caveLayer2ReturnedOnce` 为真。
10. 体力满、HP 不满时能吃果子/鱼；两者都满时任何进食入口都不消耗食物。
11. 读取 v10、v11 旧档：正常进入，HP 100/100，存档变 v12。
12. 5 种怪、4 扇画门、鬼打墙回归正常。

### 4.2 Vitest 用例

- `caveShove`：0 体力可用；0 伤害；击退与换位分支；安全圈换位保护与侧挪；各怪 `staggered` 生效；团不拢的不掉泥球；学步的 `windup` 清除；排队的只影响一只；推进 1 回合、1 分钟。
- 持锤体力 ≥ 4 走 `caveHitMonster`，< 4 走 `caveShove`。
- `caveEvade`：四个优先级；④ 不推进回合不进冷却；冷却 2 回合；穿过/换位怪 `staggered`；画门发现与鬼打墙计数。
- 局面 A 软锁：模拟无锤 0 体力，断言存在脱困动作序列并在 ≤ 3 步内离开凹室。
- 怪物伤害扣 `hp` 不扣 `stamina`；`hpDamage` 解析；团不拢的体型伤害 10/12/14；排队的双击上限。
- 地洞内体力到 0 不晕倒；`hp` 到 0 晕倒并回满；地表体力到 0 仍晕倒。
- 进食同时恢复体力与 HP；双满拒绝；洞内进食不推进怪物。
- `sleep`、晕倒、日终后 `hp === maxHp`。
- 存档：v12 写出 `hp/maxHp`；v10/v11 迁移满血；非法 `hp` 夹取。
