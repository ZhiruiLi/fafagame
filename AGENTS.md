# fafagame 协作规则

当前实现 `docs/design/specs/2026-12-16-opening-pacing-and-tent-design.md`。没被它改写的部分仍以 `docs/design/specs/2026-12-16-dialogue-quest-blackboard-design.md` 和 `docs/design/specs/2026-12-16-island-farm-slice-design.md` 为准。不要加砍树、灌溉、畜类、地洞、好感或剧情分支。

## 目录

- `game/Sim/`：时间、体力、格子、农活、钓鱼、商人、存档。纯 C#，不引用 Godot。改了这里就更新 `tests/Fafagame.Sim.Tests/`。
- `game/View/`：走路、固定斜视角、正式界面、粘土模型。只发命令，不直接改体力、金币、背包或作物。
- `game/Debug/`：ImGui 调试面板。玩法改动要带上对应调试项。`game/View/` 不引用这里。
- `game/Content/`：物品、价格、生长天数、玩家看得见的中文。JSON。同一轮不要有两个任务同时改同一个文件。
- 物品在 `game/Content/items.json` 注册，不写物品枚举。功能是可组合的行为（工具、食物、可售、可购、种子、武器、背包）。背包是格子，开局 6 格，物品栏只显示前 `hotbarSlots` 格。HUD 的常驻数字只有天数、时刻、金币和体力。
- 根目录 `package.json` 和 `tools/`：引擎下载与 git hook。玩法任务不改。

跨目录时先改模拟的命令和结果，再改调用方。

## 画面

粘土占位：圆润低多边形、纯色、能认出农夫、树、果丛、沙芋、帐篷和船。调色板是沙色 `#E6C99A`、叶绿 `#6FA86A`、海水蓝 `#4C8DAB`、陶土橙 `#D4845A`、泥土 `#8C5A3C`、肤色 `#F2D2B6`。相机正交，偏航 0°、俯仰 40°，不跟鼠标旋转。正式资产的生产规范与需求清单见 `docs/art/`，二进制资产放在 `game/Assets/` 并走 Git LFS。

## 不要提交

`tools/godot/` 里的引擎、`node_modules/`、`.godot/`、`bin/`、`obj/`、`*.csproj.old`。本机用 `npm run setup` 下载引擎。`game/` 里 `.cs`、`.gd`、`.gdshader` 旁边的 `.uid` 要提交；`obj/` 和 `.godot/` 里生成的不要。

## 验证

改了模拟就跑 `dotnet test tests/Fafagame.Sim.Tests`。改了场景，至少让 `npm run godot -- --headless --path game --quit-after 1` 能启动。

## 技能

流程技能只放在 `.agents/skills/`，同一份内容给 Codex 和 Cursor 用。Cursor 也会扫描 `.cursor/skills/`，这里故意不放第二份，避免同名技能出现两次。改技能时只改 `.agents/skills/` 里的那一份。

两边都会在会话开始时看到技能的 `name` 和 `description`，选中后再读完整的 `SKILL.md`。技能以仓库里的文件为准。不要依赖只装在某台机器或某个插件市场里的技能，计划、讨论和规格里也不要引用它们。

写讨论稿之前读 `.agents/skills/discussing-experience-briefs/SKILL.md`。人类在讨论稿的「结论」里写明选项，并要求规格或计划时，读 `.agents/skills/specifying-approved-decisions/SKILL.md`。

## 讨论门禁

文档放在 `docs/design/`，分三处，不要写进同一个文件：

- 讨论：`docs/design/discussions/<date>-<topic>-discussion.md`。头部必须有 `STATUS: discussion`。只记录现状、证据、备选和未决问题。
- 规格：`docs/design/specs/<date>-<topic>-design.md`。只写玩家规则、数值、非目标和可观察的验收。不写任务清单。
- 计划：`docs/design/plans/<date>-<topic>.md`。只写文件、接口、顺序和检查命令。

`STATUS: discussion` 的文档禁止改 `game/Sim/`、`game/View/`、`game/Content/`，也禁止据此开玩法改动的 PR。未决问题不能写成已经决定。人类在该文档的「结论」里写明选项之后，才可以另写规格。规格批准、计划经过审阅、并且本文件改成指向那份规格之后，才可以写玩法代码。缺任何一条就停下来，列出还没定的问题。
