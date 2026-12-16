# 对话、隐藏引导与黑板解锁 Implementation Plan

> 本计划尚未执行。规格批准、本计划经审阅、并且根目录 `AGENTS.md` 改成指向 `docs/design/specs/2026-12-16-dialogue-quest-blackboard-design.md` 之后，才可以改玩法代码。在那之前不要改 `game/Sim/`、`game/View/`、`game/Content/`。

**Goal:** 新游戏空手开局，商人自动送出锄头、水壶和 5 颗种子；隐藏的松土、播种、浇水引导结束后再送钓竿；第 8 天且金币不少于 100 时商店出售不能砍树的斧头；去掉荒岛手记；F1 能查看并拨动这些状态。

**Architecture:** 规则、赠礼、商店过滤和存档都在 `game/Sim/`。`game/View/` 只弹出模拟交来的对话，并在玩家自己找商人时打开商店。`game/Debug/` 在现有 F1 窗口里加一块。玩家可见中文只放 `game/Content/`。

**Tech Stack:** 与第一圈相同：Godot 4.4.1 .NET、C# / .NET 8、xUnit。

## Global Constraints

- 玩家规则以 `docs/design/specs/2026-12-16-dialogue-quest-blackboard-design.md` 为准。第一圈里没被它改写的地图、体力、生长和价格仍以 `docs/design/specs/2026-12-16-island-farm-slice-design.md` 为准。
- `game/Sim/` 不引用 Godot。`game/View/` 不引用 ImGui。
- 不新增玩家可见的任务进度，不恢复荒岛手记。
- 不提交 `tools/godot/`、`node_modules/`、`.godot/`、`bin/`、`obj/`。新的或改过的 `.cs` 旁边的 `.uid` 要提交。

---

### Task 1: 模拟测试先失败

**Files:**
- Create: `tests/Fafagame.Sim.Tests/DialogueTests.cs`
- Test command: `dotnet test tests/Fafagame.Sim.Tests --filter DialogueTests`

- [ ] 新游戏背包为空。开场对话完成前没有锄头。完成后有锄头 1、水壶 1、沙芋种子 5，且不会因为再调用一次而翻倍。
- [ ] 开场完成前的农活不记入引导。完成后，松土、播种、浇水各成功一次即结束；给空的已耕地浇水也算；顺序可以打乱。
- [ ] 商人在场时引导一结束就取出送钓竿对话。商人不在场时取不到，`DebugSleep` 或等价地推进到下一个商人日早上之后才取到。
- [ ] 背包满时对话可以完成，钓竿不在背包里。腾出一格后背包里出现 1 根钓竿，且没有第二段待播对话。已有钓竿时待领被取消。
- [ ] 天数小于 8 或金币小于 100 时商店购买列表没有斧头。第 8 天且金币为 100 时有斧头，价格 80。买下后金币为 20。
- [ ] 存档读回后，开场已完成、引导进度和钓竿待领状态保持。没有这些字段的旧存档读入后视为开场已完成、引导已结束、没有待领钓竿。
- [ ] 先跑测试，确认失败原因是还没有这些类型或方法。

### Task 2: 内容

**Files:**
- Modify: `game/Content/items.json`
- Modify: `game/Content/strings.zh.json`
- Create: `game/Content/dialogues.json`

- [ ] `starting` 改为空数组。增加 `axe`：可购买，价格 80，`maxStack` 为 1，没有出售行为，也没有松土、浇水、钓鱼或砍树行为。
- [ ] 开场四句和送钓竿两句、以及原来的「七天后再来。」放进内容。荒岛手记的标题和提示句子可以删掉。
- [ ] `dialogues.json` 只描述线性对话：`id`、触发时机、条件、台词、说完后的动作。动作只包含发物品和写存档标记。没有玩家选项。

### Task 3: 模拟

**Files:**
- Modify: `game/Sim/SimWorld.cs`
- Modify: `game/Sim/Items.cs`
- Modify: `game/Sim/Balance.cs` only if提示文案的类型还放在这里；手记字段删掉
- Test command: `dotnet test tests/Fafagame.Sim.Tests`

**Interfaces:**
- `TakeAutoDialogue()`：有待播的开场或送钓竿对话时返回它的 id 和台词，没有则返回空。不在这里发物品。
- `CompleteAutoDialogue(id)`：只对当前待播的 id 生效。开场完成时发锄头、水壶和 5 颗种子，并记下已看完。送钓竿完成时按规格放入或改为等待空格。
- `ShopListings()`：购买项。斧头只在商人在场、天数大于等于 8、金币大于等于 100 时出现。
- 松土、播种、浇水的成功结果在开场完成之后各记下一次。`CommitMorning()` 进入商人日时，若钓竿还在等商人，则让 `TakeAutoDialogue()` 取到送竿对话。
- 背包腾出空格的那些命令在返回前，若钓竿正在等空格，就放入 1 根并结束赠礼。
- 存档增加上述标记。缺字段时按规格的旧档默认值。

- [ ] 让 Task 1 的测试通过。手持斧头没有新的成功命令。

### Task 4: 画面

**Files:**
- Modify: `game/View/IslandGame.cs`
- Modify: `game/View/UI/HudView.cs`
- Modify: `game/View/UI/ModalLayer.cs`
- Modify: `game/View/UI/UiRoot.cs` only if对话结束事件需要带上对话 id

- [ ] 新游戏进入可玩时调用 `TakeAutoDialogue()`。玩家把最后一句确认后调用 `CompleteAutoDialogue`。这段对话结束不调用 `OpenShop`。
- [ ] 送钓竿的自动对话同样不打开商店。玩家走到船边交谈时，仍先显示回访句，再打开商店。商店购买行改读 `ShopListings()`。
- [ ] 删掉荒岛手记那一块控件，以及 `ComputeGuideText`。格子上的动词徽章保留。
- [ ] 斧头没有新图标时走现有缺省图标。

### Task 5: 调试面板

**Files:**
- Modify: `game/Debug/DebugBootstrap.cs`

- [ ] 在现有 F1 窗口里加一块，显示实时数值、存档标记、斧头条件是否成立。
- [ ] 提供规格里的四个按钮：重播开场、引导标完成、引导清回未完成、天数调到 8 且金币调到 100。重播开场不得在玩家已经拿着工具时再发一套。

### Task 6: 验证

- [ ] `dotnet test tests/Fafagame.Sim.Tests`
- [ ] `npm run godot -- --headless --path game --quit-after 1`
- [ ] 新游戏看开场不弹商店；走去船边才出现商店。F1 能看到引导的三件事。画面上没有荒岛手记。
