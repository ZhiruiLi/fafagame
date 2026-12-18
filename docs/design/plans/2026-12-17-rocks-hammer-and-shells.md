# 石块、锤子与海滩贝壳 Implementation Plan

> 本计划尚未执行。规格已批准；本计划经审阅、并且根目录 `AGENTS.md` 改成指向 `docs/design/specs/2026-12-17-rocks-hammer-and-shells-design.md` 之后，才可以改玩法代码。在那之前不要改 `src/sim/`、`src/view/`、`src/content/`、`src/debug/` 或 `tests/`。

**Goal:** 新游戏在空地上固定 8 块不可通行石块；商人在场且天数 ≥ 8 时商店可买锤子（150 金）；用锤子砸开石块后该格变为未耕户外可耕地；沙滩按权重与上限每日刷新三种可捡贝壳，可卖给商人与放入出货箱；F1 能查看与拨动相关状态。

**Architecture:** 石块位置、锤子上架条件、贝壳刷新参数与物品定义放在 `src/content/`。碰撞、砸开、捡取、商店过滤、每日刷新与存档迁移全部在 `src/sim/` 的纯规则里。`src/view/` 只画石块、可捡贝壳与锤子，并把使用键交给模拟命令。`src/debug/` 在现有 F1 面板加一块。本轮不实现地洞、石材、砍树或怪物。

**Tech Stack:** TypeScript、Three.js、Vitest、Vite。

## Global Constraints

- 玩家规则以 `docs/design/specs/2026-12-17-rocks-hammer-and-shells-design.md` 为准。没被它改写的门洞、下单工期、养殖、住宅升级、家具、斧头与黑板仍以现行规格为准。
- 地图保持现有 28×23；本轮不改地图尺寸。
- 8 块石块只验收位置约束；具体坐标写在内容配置里。
- 锤子 150 金、天数 ≥ 8、无额外金币门槛、可重复购买、不可售；砸石块 8 体力 / 10 分钟；贝壳权重 70/25/5、卖价 12/45/150、上限 5、间距切比雪夫 ≥ 3、消失 40%、生成 8%、捡取 2 体力 / 5 分钟；新档第 1 天无可捡贝壳。
- 斧头上架条件与价格不变（仍要金币 ≥ 100）。
- 目录与文件小写 `kebab-case`；严格 TypeScript，禁用 `any`、`@ts-ignore` 与非空断言。
- 同一轮不要有两个任务同时改 `src/content/` 下的同一个文件。
- 检查命令：改模拟或内容先跑 `npm test`；改表现层、平台、调试或整包验收跑 `npm run check`。

## 验收对应

| 规格验收要点                               | 计划任务               |
| ------------------------------------------ | ---------------------- |
| 8 块固定石块、位置约束、不能走不能锄       | Task 1、Task 2、Task 6 |
| 摆放 / 升级 / 搬迁不能压石块               | Task 2                 |
| 锤子上架、150 金、可重复买、斧头不变       | Task 3                 |
| 砸开变未耕可耕地、8 体力 / 10 分钟、不掉物 | Task 2、Task 6         |
| 第 1 天无贝壳；早上刷新、上限与间距        | Task 4                 |
| 捡取 2 体力 / 5 分钟；可售与出货箱         | Task 3、Task 4、Task 6 |
| 存档与旧档补放不覆盖已有内容               | Task 5                 |
| F1 查看与操作                              | Task 7                 |
| 粘土画面与摆设贝壳可区分                   | Task 6                 |

---

### Task 1: 石块与贝壳内容配置

**Files:**

- Create: `src/content/rocks.json`（或等价的地图障碍配置；文件名保持 kebab-case）
- Modify: `src/content/balance.json`
- Modify: `src/content/items.json`
- Modify: `src/content/strings.zh.json`
- Modify: `src/content/index.ts`
- Create: `src/sim/rocks.ts`（纯解析与位置校验，可不碰世界）
- Test: `tests/rocks-shells.test.ts`（新建）

**Interfaces:**

- `RockLayout`：正好 8 个 `{ x, y }`，解析失败抛错。
- `parseRockLayout(raw): RockLayout`，并导出 `assertRockConstraints(layout, mapFacts)`：对照规格检查空地范围、避开门前 / 出生点圈、通路与可建空间；测试里用这些函数验收配置，不把坐标写进规格。
- `balance.json` 增加砸石块与捡贝壳的体力 / 分钟，以及贝壳刷新参数（上限 5、间距 3、消失 40%、每格生成 8%、权重 70/25/5）。改配置只影响之后新游戏或未锁定的刷新，不静默兜底错误数字。
- `items.json` 增加：
  - `hammer`：名字「锤子」，`maxStack` 1，行为含 `buyable` 价格 150、`tool` action `"smash"`（或等价），**没有** `sellable`。
  - `shell_scallop` / `shell_spiral` / `shell_pearl`（id 可微调，但中文名与卖价固定）：仅 `sellable`，价格 12 / 45 / 150，`maxStack` 99，**没有** `food`。
- `ContentBundle` / `createContentBundle` 增加 rocks 原始入口；`loadDefaultContent` 读入新 json。

- [ ] 先写失败测试：配置必须正好 8 点；违反空地 / 门前 / 出生点圈 / 通路约束时解析或校验失败；通过约束的布局被接受。
- [ ] 写物品测试：锤子可买不可售、`maxStack` 1；三种贝壳可售不可吃、叠 99、卖价正确。
- [ ] 跑 `npx vitest run tests/rocks-shells.test.ts`，确认先失败再实现到通过。
- [ ] Commit: `Add rock layout and hammer/shell item content.`

### Task 2: 石块地形、碰撞、砸开与建造互斥

**Files:**

- Modify: `src/sim/types.ts`
- Modify: `src/sim/sim-world.ts`
- Modify: `src/sim/buildings.ts`（若通路 / `canPlace` 需要显式接收障碍集）
- Modify: `src/sim/balance.ts`（若 stamina/minute 表扩展）
- Test: `tests/rocks-shells.test.ts`
- Test: `tests/buildings.test.ts` / `tests/home-upgrade.test.ts` / `tests/building-edit.test.ts`（仅补石块互斥用例或夹具）

**Interfaces:**

- `Terrain` 增加 `Rock`（或世界侧单独 `rocks: ReadonlySet` / 列表，与地形二选一；选定后全仓库一致）。石块格：不可走、不可锄 / 种 / 浇 / 放洒水器。
- 新游戏 `buildMap`（或其后）按配置放置 8 块石块。
- `world.smashRock(cell)`：手持锤子、切比雪夫 ≤ 1、体力 ≥ 8 时成功；扣 8 体力、推进 10 分钟；石块消失，该格变为未耕户外 `Soil`；不进背包任何物品。失败不扣资源。
- 建筑摆放、住宅升级、搬迁、通路检查把还在的石块当阻挡；虚影不能放时走现有 `IllegalSite`，不扣钱。
- 砸开后的可耕地仍不能被建筑占用（与起始耕地相同）。

- [ ] 先写失败测试：人不能走进石块格；锄头对石块无效；砸开后可锄；压住石块的鸡舍 / 木屋摆放失败；石块全部存在时通路与可建空间仍成立。
- [ ] 体力不足、未持锤、对非石块格使用均不改状态。
- [ ] 跑 `npx vitest run tests/rocks-shells.test.ts tests/buildings.test.ts`。
- [ ] Commit: `Block rocks and smash them into untilled soil.`

### Task 3: 锤子上架与商店过滤

**Files:**

- Modify: `src/sim/sim-world.ts`
- Modify: `src/sim/dialogue-flow.ts`（仅当上架条件配置化需要扩展黑板 / 条件解析时）
- Modify: `src/content/dialogues.json` 或新建小型 offer 配置（若条件不写死在 `axeOffered` 旁）
- Test: `tests/rocks-shells.test.ts`
- Test: `tests/dialogue-flow.test.ts`（确认斧头原用例仍过）

**Interfaces:**

- `hammerOffered`（或通用 `isShopOfferUnlocked(itemId)`）：默认 `merchantPresent && day >= 8`，**不**检查金币下限。条件来自配置，以后只改配置。
- `shopListings()`：条件成立时出现锤子；金币 < 150 时仍列出，`buy` 失败并提示金币不足。已拥有锤子时仍可再买（背包有空格）。
- 斧头逻辑保持 `day >= 8 && gold >= 100`，价格 80，本轮不改。

- [ ] 先写失败测试：第 7 天无锤子；第 8 天星期日商人不在打不开店；第 9 天有锤子价 150；金币 100 时列表仍有锤子但买失败；买后再买需要空格；斧头金币门槛与价格不变。
- [ ] 跑 `npx vitest run tests/rocks-shells.test.ts tests/dialogue-flow.test.ts`。
- [ ] Commit: `Offer the hammer on the shop blackboard.`

### Task 4: 海滩贝壳刷新与捡取

**Files:**

- Create: `src/sim/shells.ts`（合格格、间距、权重抽取、刷新步骤的纯函数）
- Modify: `src/sim/sim-world.ts`
- Modify: `src/sim/types.ts`
- Test: `tests/rocks-shells.test.ts`

**Interfaces:**

- 世界持有 `beachShells: { cell, itemId }[]`（或等价）。贝壳格可走，不挡路。
- `eligibleSandCells(shells)`：沙滩 x1..26 y3..4，排除船 `(12,3)`，自身无贝壳，与现有贝壳切比雪夫距离 ≥ 3。
- `refreshBeachShells(rng)`：先对每只 40% 消失；若未满 5，打乱合格格，每格 8% 尝试生成，按 70/25/5 权重抽种类；达上限或格子耗尽停止。
- `commitMorning` 在作物 / 洒水器 / 工期 / 动物 / 出货箱链中调用刷新（顺序按规格：这些之外的贝壳步骤）。
- 新游戏第 1 天 `beachShells` 为空；第一次刷新在进入第 2 天早上。
- `world.pickShell(cell)`：够得着即可，不要求工具；扣 2 体力、推进 5 分钟；背包满或体力不足失败且不改世界；提示沿用「背包满了。」与体力不够文案。与果丛 `forage` 分离。
- 沙滩摆设装饰仍只在视图层，不进入可捡列表。

- [ ] 先写失败测试：第 1 天 0 只；固定种子下刷新不超过 5、间距 ≥ 3、不出现在船格；40% 消失与 8% 生成可单测；捡取耗体力时间；满包失败；卖价与出货箱结账用 `sellable`。
- [ ] 跑 `npx vitest run tests/rocks-shells.test.ts`。
- [ ] Commit: `Refresh and pick beach shells each morning.`

### Task 5: 存档版本与旧档迁移

**Files:**

- Modify: `src/sim/types.ts`
- Modify: `src/sim/sim-world.ts`
- Test: `tests/rocks-shells.test.ts`

**Interfaces:**

- 存档版本升到 8（当前为 7）。写入：每块石块是否还在（或剩余石块坐标）、砸开后的耕地格子状态（沿用现有 tile 字段）、沙滩贝壳位置与种类。
- 读版本 ≤ 7：先走现有迁移到 7，再补石块——按配置 8 点尝试放置；若该格已被建筑占地（含木牌 / 绳子 / 工地 / 待升级 / 待搬迁）、出货箱、住宅、已锄地、作物或洒水器占用，则跳过该石块，不覆盖。贝壳列表置空，下一次 `commitMorning` 再刷新。天数、时刻、体力、金币、背包不变。

- [ ] 先写失败测试：新档 round-trip 保留砸开耕地与贝壳；版本 7 档读入后不砸掉已有鸡舍 / 作物 / 洒水器上的点；背包金币不变；读入时沙滩无贝壳。
- [ ] 跑 `npx vitest run tests/rocks-shells.test.ts`。
- [ ] Commit: `Persist rocks and shells and migrate old saves.`

### Task 6: 画面与输入

**Files:**

- Modify: `src/view/island-game.ts`
- Modify: `src/view/ui/modal-layer.ts`（若商店行无需改则跳过）
- Modify: `docs/art/asset-manifest.md`（登记锤子图标、可捡贝壳与石块使用关系；未入库的写明粘土占位）
- 可选 Modify: `src/view/` 下小型 prop 辅助文件（若抽离粘土石块 / 贝壳网格）

**Interfaces:**

- 户外渲染还在的石块（粘土占位或 `prop-clearing-rock` 若已可用）；砸开后显示未耕 `Soil`。
- 可捡贝壳三种外形 / 颜色可区分，并与 `env-beach-deco` 摆设区分；摆设仍不可交互。
- 使用键：持锤且目标为石块 → `smashRock`；目标为可捡贝壳 → `pickShell`（任意手持）；其余保持现有农活 / 对话 / 出货逻辑。
- 摆放虚影继续读模拟的合法性（含石块阻挡）。
- 锤子无正式图标时走缺省图标，物品栏仍能认出是新工具。

- [ ] 不在本任务写玩法规则；只接线命令与绘制。
- [ ] 跑 `npm run check`（本任务改了 view / 文档清单时）。
- [ ] Commit: `Render rocks and shells and wire smash/pick input.`

### Task 7: F1 调试面板

**Files:**

- Modify: `src/debug/debug-panel.ts`
- Modify: `src/sim/sim-world.ts`（`debug` 门面方法）
- Modify: `src/main.ts`（仅当调试挂载需要新入口时）
- Test: `tests/rocks-shells.test.ts`（调试命令写档字段）

**Interfaces:**

- 显示：剩余石块数量与坐标、已砸开变耕地的格子、每只贝壳位置与种类、合格沙滩格数量、`hammerOffered` 是否成立。
- 操作：发 1 把锤子；发三种贝壳各若干；立刻砸开指定石块（同 `smashRock` 但不扣体力时间）；在合格格放指定种类（守上限与间距）；清空可捡贝壳；立刻执行一次与早上相同的刷新。
- 所有改动写入版本 8 存档字段。

- [ ] 调试砸开与刷新的结果可被存档测试读回。
- [ ] 跑 `npm test`，再跑 `npm run check`。
- [ ] Commit: `Expose rocks, shells, and hammer offer on the F1 panel.`

### Task 8: 整包验证

**Checks:**

- [ ] `npm test`
- [ ] `npm run check`
- [ ] 对照规格「可观察的验收」人工过一遍：新档 8 石块、第 9 天买锤、砸开耕地、第 2 天贝壳、买卖与出货箱、旧档不覆盖、F1 块可用。
- [ ] 确认本轮没有地洞、石材掉落、砍树、怪物或叙事碎片物件。

---

## 停在计划之后

本文件与规格都不授权修改玩法代码。实现前需要：计划审阅通过，并且 `AGENTS.md` 的当前规格指向改为本规格。
