# 开局对话节奏、日期与帐篷室内 Implementation Plan

> 本计划尚未执行。规格批准、本计划经审阅、并且根目录 `AGENTS.md` 改成指向 `docs/design/specs/2026-12-16-opening-pacing-and-tent-design.md` 之后，才可以改玩法代码。在那之前不要改 `game/Sim/`、`game/View/` 或 `game/Content/`。

**Goal:** 引导对话只在玩家找商人时出现；日期在钓竿到手后才显示，第 1 天是星期日；体力耗尽会晕倒并在床上醒来；帐篷外走进一间看不见的室内。

**Architecture:** 星期、留船、对话选择、保留背包格、晕倒和室内标记都在 `game/Sim/`。`game/View/` 负责黑屏、瞬移、室内粘土房间，以及按模拟的结果决定开不开商店。玩家可见中文只放 `game/Content/`。

**Tech Stack:** Godot 4.4.1 .NET、C# / .NET 8、xUnit。

## Global Constraints

- 玩家规则以 `docs/design/specs/2026-12-16-opening-pacing-and-tent-design.md` 为准。没被它改写的部分仍以上一份对话规格和第一圈规格为准。
- `game/Sim/` 不引用 Godot。`game/View/` 不引用 ImGui。
- 不新增任务日志，不恢复荒岛手记。HUD 常驻数字在日期隐藏时只有时刻、金币、体力；日期显示后才加回天数和星期。
- 不提交 `tools/godot/`、`node_modules/`、`.godot/`、`bin/`、`obj/`。新的 `.cs` 旁边的 `.uid` 要提交。
- 室内用现有粘土方块搭，不新增模型文件。

---

### Task 1: 模拟测试先改成新规则

**Files:**
- Modify: `tests/Fafagame.Sim.Tests/DialogueTests.cs`
- Modify: `tests/Fafagame.Sim.Tests/SliceTests.cs` only where it锁死开场第四句或「七天后再来。」
- Test command: `dotnet test tests/Fafagame.Sim.Tests --filter DialogueTests`

- [ ] 开场第四句是「收成可以卖给我。」说完仍只发锄头、水壶和 5 颗种子。`TakeAutoDialogue()` 在开场之后返回空，农活做完也不返回钓竿对话。
- [ ] 玩家在船边交谈时，按缺的步骤返回规格里的三句提示。给空地浇水算浇水。三件齐了才返回送钓竿台词；说完才有 1 根钓竿，并且日期变为可见。已有钓竿时不再给第二根。
- [ ] 这些交谈的结果都不要求打开商店。休息说明是下一次交谈，说完仍不打开。再下一次才是「要买卖什么，直接说。」并且要求打开商店。
- [ ] 第 1 天是星期日。不睡觉时日期不可见。钓竿送达后可见，并且仍是星期日。任务未完成时 `DebugSleep` 或走到 24:00 会增加天数，日期仍不可见，商人仍在场。听完休息说明后再进入早上，若落到星期一，商人不在。第 8 天商人在场。
- [ ] 把体力正好扣到 0 的动作成功，并标记晕倒和首次提示。再次扣到 0 不再标记首次提示。体力不足的动作失败且不晕倒。早上体力为上限，金币不变。
- [ ] 送钓竿前，5 格已被不同物品占满时，新的一种物品被拒绝；钓竿仍能放入第 6 格。送达后可以装满。
- [ ] 存档版本增加室内、休息说明、晕倒提示、日期可见和开局留船。旧档按规格的默认值读入。
- [ ] 先跑测试，确认失败原因是行为还没改。

### Task 2: 文案

**Files:**
- Modify: `game/Content/dialogues.json`
- Modify: `game/Content/strings.zh.json`

- [ ] 开场第四句去掉来访间隔。增加三句步骤提示、两句休息说明、商店开场句「要买卖什么，直接说。」、首次晕倒句，以及星期日到星期六的名字。
- [ ] 「七天后再来。」不再作为每次交谈的台词。

### Task 3: 模拟

**Files:**
- Modify: `game/Sim/DialogueFlow.cs`
- Modify: `game/Sim/SimWorld.cs`
- Modify: `game/Sim/Types.cs`
- Modify: `game/Sim/Balance.cs` only if新增的句子需要从这里暴露
- Test command: `dotnet test tests/Fafagame.Sim.Tests`

**Interfaces:**
- `TakeAutoDialogue()` 只返回未看完的开场。
- `Talk` 在商人在场且人在船边时，返回这次该说的 id 和台词，以及 `OpenShop`。缺步骤、送钓竿、休息说明的 `OpenShop` 为假。休息说明之后为真。
- `CompleteMerchantTalk(id)` 只对当前这次的 id 生效。送钓竿完成时放入钓竿并把日期设为可见。休息说明完成时记下已听过。重复的提示没有副作用。
- `MerchantPresent`：星期日，或开局留船还没结束。留船在「休息说明已听过，并且又进入了一次早上」之后结束。
- `DateVisible`：钓竿赠礼已送达。`Weekday` 由天数推出，第 1 天为星期日。
- 获得新的一格物品时，若钓竿尚未送达且完成后没有空格，拒绝并返回 `InventoryFull`。叠到已有堆上允许。
- 体力扣到 0 的成功命令带上晕倒。`CommandResult` 增加能否区分晕倒、是否首次晕倒的信息，不占用新的失败原因去表示成功的早上。
- `EnterTent()` / `ExitTent()` 只改室内标记。`Sleep()` 只在室内成功。`CommitMorning()` 在睡觉、到点和晕倒后都把人留在室内，并结算生长。
- 存档版本升到 4。缺字段时按规格处理旧档。

- [ ] 让 Task 1 的测试通过。斧头条件仍是商人在场、天数大于等于 8、金币大于等于 100。

### Task 4: 画面

**Files:**
- Modify: `game/View/IslandGame.cs`
- Modify: `game/View/UI/HudView.cs`
- Create: `game/View/TentInterior.cs`
- Create: `game/View/TentInterior.cs.uid`

- [ ] 删掉开场之外的自动对话。船边交谈按 `OpenShop` 决定说完后开不开商店。
- [ ] 日期不可见时隐藏天数和星期，时刻、金币、体力仍在。可见时显示「第 N 天」和星期名。
- [ ] 室内放在远离岛屿的坐标，用粘土方块做地板、墙、床和出口。进出、睡觉、晕倒、到点都先黑屏再摆放玩家。首次晕倒的句子在黑屏上出现一次。
- [ ] 帐篷外对帐篷使用调用 `EnterTent` 并瞬移进门。出口调用 `ExitTent` 并瞬移到帐篷门外的空地。床调用 `Sleep`。
- [ ] 人在室内时不画岛上的动态物体。读档按室内标记把人放回床上或室外坐标。

### Task 5: 调试面板

**Files:**
- Modify: `game/Debug/DebugBootstrap.cs`

- [ ] F1 显示星期、日期是否可见、休息说明、晕倒提示、开局留船、是否在室内。现有的开场、农活、钓竿和斧头控件保留。

### Task 6: 启动

- [ ] `dotnet test tests/Fafagame.Sim.Tests`
- [ ] `npm run godot -- --headless --path game --quit-after 1`
