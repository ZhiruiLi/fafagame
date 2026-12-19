# fafagame 协作规则

当前实现 `docs/design/specs/2026-12-19-controls-polish-gamepad.md`（实现计划 `docs/design/plans/2026-12-19-controls-polish-gamepad.md`）。没被它改写的地洞粘土美术、HP 与语义输入第一刀以 `docs/design/specs/2026-12-19-cave-visual-hp-slice1-design.md`（配套美术与 UI 规范 `docs/design/specs/2026-12-19-cave-visual-hp-slice1-art-spec.md`、实现计划 `docs/design/plans/2026-12-19-cave-visual-hp-slice1.md`，存档版本 `v12`）为准。没被它改写的地洞东扩、三只新怪、白泥画门与鬼打墙以 `docs/design/specs/2026-12-19-next-milestone-design.md`（配套美术与音频规范 `docs/design/specs/2026-12-19-next-milestone-art-and-audio-brief.md`、实现计划 `docs/design/plans/2026-12-19-next-milestone.md`）为准。没被这两份改写的地洞第 2 层闭环以 `docs/design/specs/2026-12-18-cave-layer2-design.md`（配套文案定稿 `docs/design/specs/2026-12-18-cave-layer2-lore.md`、美术与音频指导 `docs/design/specs/2026-12-18-cave-layer2-art-and-audio-brief.md`、实现计划 `docs/design/plans/2026-12-18-cave-layer2.md`）为准。没被这三份改写的地洞第 1 层闭环以 `docs/design/specs/2026-12-18-cave-mvp-design.md`（配套 `2026-12-18-cave-mvp-lore-fragments.md` 与 `2026-12-18-cave-mvp-art-and-audio-brief.md`）为准。没被这四份改写的石块、锤子与海滩贝壳仍以 `docs/design/specs/2026-12-17-rocks-hammer-and-shells-design.md` 为准。没被这五份改写的住宅升级、拆除搬迁与室内家具仍以 `docs/design/specs/2026-12-17-house-upgrade-edit-and-furniture-design.md` 为准。没被这六份改写的门洞、下单工期和养殖仍以 `docs/design/specs/2026-12-17-building-door-and-construction-design.md` 为准。没被这七份改写的种植、灌溉、工具和洒水器仍以 `docs/design/specs/2026-12-16-stardew-farm-and-livestock-design.md` 为准。没被这些改写的开局、星期和对话仍以 `docs/design/specs/2026-12-16-opening-pacing-and-tent-design.md` 和 `docs/design/specs/2026-12-16-dialogue-quest-blackboard-design.md` 为准。还没有写进规格的功能先不要写进玩法代码。同时仍然只能有一座住宅。

## 目录

- `src/sim/`：时间、体力、格子、农活、钓鱼、商人、存档。纯 TypeScript，不引用 Three.js、DOM 或 Node API，通过 `SaveStorage` 接口解耦存储。改了这里就更新 `tests/`。
- `src/platform/`：运行平台抽象（`PlatformApi`、`WebPlatform`），封装存储、输入、资源加载、2D 离屏画布与帧循环，为后续扩展微信小游戏等宿主预留适配层。
- `src/view/`：走路、固定斜视角、Canvas 2D HUD/弹窗（`src/view/ui/`，绘制到单 WebGL `<canvas>` 的 HUD quad 上）、粘土模型与着色的 Three.js 表现层。只发命令，不直接改体力、金币、背包或作物；不依赖 `src/debug/`，不直接访问 `window`/`document`/`localStorage`。
- `src/debug/`：`F1` 悬浮调试面板（仅开发模式挂载）。玩法改动要带上对应调试项。`src/view/` 不引用这里。
- `src/content/`：物品、价格、生长天数、建筑工期和玩家看得见的中文（`balance.json`、`buildings.json`、`dialogues.json`、`items.json`、`strings.zh.json`）。同一轮不要有两个任务同时改同一个文件。
- 物品在 `src/content/items.json` 注册，不写物品枚举。功能是可组合的行为（工具、食物、可售、可购、种子、武器、背包）。背包是格子，开局 6 格，物品栏只显示前 `hotbarSlots` 格。HUD 的常驻数字只有天数、时刻、金币和体力。地表与木屋室内不显示血条；进入地洞任意层后，在右下角体力条旁显示独立血条（HP），离开地洞后收起。
- 目录、文件均使用小写 `kebab-case`；代码采用严格 TypeScript（禁止 `any`、`@ts-ignore`、非空断言 `!`，以及 C# 风格下划线私有字段前缀）与 ESLint 严格类型检查。

跨目录时先改模拟的命令和结果，再改调用方。

## 画面

粘土占位：圆润低多边形、纯色、能认出农夫、树、果丛、沙芋、帐篷和船。调色板是沙色 `#E6C99A`、叶绿 `#6FA86A`、海水蓝 `#4C8DAB`、陶土橙 `#D4845A`、泥土 `#8C5A3C`、肤色 `#F2D2B6`。相机正交（视高 `9.0m`），偏航 0°、俯仰 -40°，不跟鼠标旋转。正式资产的生产规范与需求清单见 `docs/art/`，二进制资产放在 `public/assets/` 并走 Git LFS。

## 不要提交

`node_modules/`、`dist/`、`*.log`、`.tmp/`。

## 验证

宣称完成、提交或开 PR 之前，读 `.agents/skills/verifying-finished-work/SKILL.md`。完成的依据是这一轮命令的退出码，不是口头总结。

- `npm run check`：一次性执行目录命名检查、`tsc --noEmit`、`eslint .`、`prettier --check .`、`vitest run` 与 `vite build`。
- 改了模拟规则或 `src/content/` 跑 `npm test`（Vitest）。
- 改了表现层、平台、脚本、配置或钩子跑 `npm run check`。改了玩家看得见的界面时，再把那条交互在浏览器里走一遍。
- 提交时 `.husky/pre-commit` 检查暂存文件的格式、ESLint 和类型。
- 推送时 `.husky/pre-push` 按上面的范围跑 `npm test` 或 `npm run check`。
- GitHub Actions 的 `check` 在 pull request 和 `master` 上跑 `npm run check`，并拉取 Git LFS。
- Cursor 的 `.cursor/hooks.json` 在回合结束时，如果工作区还有没记入 `.tmp/verification.json` 的代码改动，会要求先跑对应命令。

## 技能

流程技能只放在 `.agents/skills/`，同一份内容给 Codex 和 Cursor 用。Cursor 也会扫描 `.cursor/skills/`，这里故意不放第二份，避免同名技能出现两次。改技能时只改 `.agents/skills/` 里的那一份。

两边都会在会话开始时看到技能的 `name` 和 `description`，选中后再读完整的 `SKILL.md`。技能以仓库里的文件为准。不要依赖只装在某台机器或某个插件市场里的技能，计划、讨论和规格里也不要引用它们。

写讨论稿之前读 `.agents/skills/discussing-experience-briefs/SKILL.md`。人类在讨论稿的「结论」里写明选项，并要求规格或计划时，读 `.agents/skills/specifying-approved-decisions/SKILL.md`。宣称完成、提交或开 PR 之前，读 `.agents/skills/verifying-finished-work/SKILL.md`。

## 讨论门禁

文档放在 `docs/design/`，分三处，不要写进同一个文件：

- 讨论：`docs/design/discussions/<date>-<topic>-discussion.md`。头部必须有 `STATUS: discussion`。只记录现状、证据、备选和未决问题。
- 规格：`docs/design/specs/<date>-<topic>-design.md`。只写玩家规则、数值、非目标和可观察的验收。不写任务清单。
- 计划：`docs/design/plans/<date>-<topic>.md`。只写文件、接口、顺序和检查命令。

`STATUS: discussion` 的文档禁止改 `src/sim/`、`src/view/`、`src/content/`，也禁止据此开玩法改动的 PR。未决问题不能写成已经决定。人类在该文档的「结论」里写明选项之后，才可以另写规格。规格批准、计划经过审阅、并且本文件改成指向那份规格之后，才可以写玩法代码。缺任何一条就停下来，列出还没定的问题。

规格里「本文件不规定」只表示这份文档没有写这些功能。后续规格可以写。不要把「这份文档没写」理解成以后也不能做。
