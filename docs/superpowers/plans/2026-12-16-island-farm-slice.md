# 荒岛种田第一圈 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 做出能在临海空地上摘果、钓鱼、种沙芋，并把货卖给第 1 天就出现的商人的第一圈，而且占位模型要能看出是粘土风的人、树、船和作物。

**Architecture:** `game/Sim/` 是不引用 Godot 的类库，规则与存档都在这里。`game/View/` 只负责走路、正交斜视角、界面，以及用圆润网格搭出来的粘土模型。`game/Debug/` 用 imgui-godot 做调试面板，运行时画面不引用它。

**Tech Stack:** Godot 4.4.1 .NET、C# / .NET 8、xUnit、imgui-godot csharp-only v6.3.2、ImGui.NET 1.91.6.1。

## Global Constraints

- 玩法数值以 `docs/superpowers/specs/2026-12-16-island-farm-slice-design.md` 为准。
- `game/Sim/` 不引用 Godot。玩家可见中文只放 `game/Content/`。
- 调试面板只放 `game/Debug/`。`game/View/` 不引用 ImGui。
- 占位资产仍用法线纯色，但轮廓必须能认出：带脸和帽子的圆团农夫、圆冠树、浆果丛、分阶段的沙芋、帐篷、带帆的船。
- 调色板：沙色 `#E6C99A`、叶绿 `#6FA86A`、海水蓝 `#4C8DAB`、陶土橙 `#D4845A`、泥土 `#8C5A3C`、肤色 `#F2D2B6`。
- 相机正交，偏航 45°、俯仰 50°，不跟鼠标旋转。
- 不提交 `tools/godot/`、`node_modules/`、`.godot/`、`bin/`、`obj/`。

任务紧密耦合，在当前会话里按顺序实现，不拆给多个 agent。

---

### Task 1: 模拟核心与测试

**Files:**
- Create: `game/Content/balance.json`
- Create: `game/Content/strings.zh.json`
- Create: `game/Sim/Fafagame.Sim.csproj`
- Create: `game/Sim/*.cs`
- Create: `tests/Fafagame.Sim.Tests/*`
- Modify: `game/Fafagame.csproj`
- Modify: `game/Fafagame.sln`

**Interfaces:**
- Produces: `SimWorld.CreateNew(contentDir)`, `SimWorld.TryLoad(savePath, contentDir, out loadFailed)`, `SyncPose`, `Till/Plant/Water/Harvest/Forage/BeginFishing/ResolveFishing/Eat/Sleep/BuySeed/Sell/Talk/AdvanceClock`, `Debug` 上的调试命令，`Save(path)`。

- [ ] 先写会失败的 xUnit 测试，覆盖规格里的生长、体力、商人、吃、摘果、存档和调试入口。
- [ ] 跑 `dotnet test`，确认失败原因是缺少类型。
- [ ] 实现模拟核心和内容 JSON，再跑到通过。
- [ ] 提交。

### Task 2: 粘土场景与可玩循环

**Files:**
- Create: `game/View/ClayKit.cs`, `IslandView.cs`, `FarmerAvatar.cs`, `GameCamera.cs`, `IslandGame.cs`, `Hud.cs`
- Create: `game/View/clay.gdshader`, `water.gdshader`
- Modify: `game/scenes/main.tscn`, `game/project.godot`
- Delete gameplay use of `game/scripts/Main.cs`

- [ ] 用软光照的圆润网格搭农夫、树、果丛、四阶段沙芋、土地、帐篷、船和海。
- [ ] 把走路、工具、高亮格、时钟、对话、商店、背包和睡觉接到模拟命令。
- [ ] 无头启动主场景。
- [ ] 提交。

### Task 3: 调试面板与协作规则

**Files:**
- Create: `game/addons/imgui-godot/**`（v6.3.2 csharp-only）
- Create: `game/Debug/DebugBootstrap.cs`
- Create: `AGENTS.md`
- Modify: `game/Fafagame.csproj`, `game/project.godot`

- [ ] 安装并启用 imgui-godot，面板只调用 `SimWorld.Debug`。
- [ ] 写入 `AGENTS.md`。
- [ ] `dotnet test` 与无头启动再次通过。
- [ ] 提交。
