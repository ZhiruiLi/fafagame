# 木屋升级、拆除搬迁与室内家具 Implementation Plan

> 本计划尚未执行。规格获准、本计划经审阅、并且根目录 `AGENTS.md` 改成指向 `docs/design/specs/2026-12-17-house-upgrade-edit-and-furniture-design.md` 之后，才可以改玩法代码。在那之前不要改 `src/sim/`、`src/view/`、`src/content/`。

**Goal:** 帐篷可以另选一块地升级成木屋，第二天早上完成，升级期间仍能睡觉，出货箱跟着门走。已建成的鸡舍、牛棚、温室可以拆除或搬迁，住宅只能搬迁。室内按格子布置从商人买来的家具，没有格子的地方不能放。

**Architecture:** 住宅成为和鸡舍同一份建筑记录里的一种，种类是 `tent` 或 `house`，出货箱格子由门格向东一格算出来。待处理的升级、拆除、搬迁记在建筑上，第二天早上在 `commitMorning` 里完成。家具是物品，放在室内局部坐标上；每个房间一份格子表，缺了的坐标不能放。`src/view/` 只画虚影、绳子、木牌、编辑按钮和家具，不自己改金币或存档。

**Tech Stack:** TypeScript、Three.js、Vitest、Vite。

## Global Constraints

- 玩家规则以 `docs/design/specs/2026-12-17-house-upgrade-edit-and-furniture-design.md` 为准。没被它改写的门洞、工期和养殖仍以上一份建筑规格为准。
- 顺序是木屋、拆除搬迁、家具。前一步的测试通过再做下一步。
- 住宅同时只有一座。木屋 4×3、1000 金、门在南侧从西数第 2 格。出货箱在门格东侧。
- 拆除不退钱，内容消失。搬迁不收费，内容按局部坐标跟着走。木牌取消不需要商人在场。
- 家具是木椅 50、木桌 120、壁灯 40、挂画 80，各占 1 格。
- 目录与文件小写 `kebab-case`。严格 TypeScript，禁用 `any`、`@ts-ignore` 与非空断言。
- 同一轮不要有两个任务同时改 `src/content/` 下的同一个文件。
- 检查命令是 `npm run check`。改模拟先跑 `npm test`。

---

### Task 1: 木屋升级

**Files:**

- Modify: `src/content/buildings.json`
- Modify: `src/sim/buildings.ts`
- Modify: `src/sim/types.ts`
- Modify: `src/sim/sim-world.ts`
- Modify: `src/content/strings.zh.json`
- Test: `tests/home-upgrade.test.ts`

**Interfaces:**

- `BuildingKind` 增加 `"tent"` 与 `"house"`。住宅用和鸡舍相同的建筑记录，开局一条 `tent`，锚点 `(4, 6)`。
- `shippingCellFor(def, anchor)` 返回门格东侧那一格。
- `canPlaceHome(def, anchor, currentHome)` 允许与当前帐篷或当前出货箱重叠，并检查新出货箱格、门前格和到船、钓鱼点的通路。
- `orderHouseUpgrade(anchor)`、`cancelHomeJob(id)`。升级确认后阶段记为待升级，下一个 `commitMorning` 把种类改成 `house`、锚点改到新位置，并把人的醒来位置设到木屋床上。
- 升级当天 `placeId === "tent"` 仍可睡觉。取消退回 1000 金，不要求商人在场。

- [ ] 先写失败测试：合法重叠帐篷的位置扣 1000 金并圈住新地；非法位置不扣钱；当天仍能在帐篷睡觉；木牌取消退款；再过一个早上变成木屋且出货箱在新门东侧。
- [ ] 跑 `npx vitest run tests/home-upgrade.test.ts`，确认先失败再通过。

### Task 2: 拆除与搬迁

**Files:**

- Modify: `src/sim/buildings.ts`
- Modify: `src/sim/sim-world.ts`
- Modify: `src/sim/types.ts`
- Test: `tests/building-edit.test.ts`

**Interfaces:**

- 建筑记录增加待处理：`none`、`demolish`、`relocate`，以及搬迁目标锚点。
- `beginDemolish(id)` 拒绝住宅。`beginRelocate(id, anchor)` 对住宅、鸡舍、牛棚、温室都接受，新位置走 Task 1 的占地规则。
- 同一栋已有待处理时拒绝第二件。
- 下一个 `commitMorning`：拆除删掉建筑、动物、干草、作物和这块地上的家具；搬迁只改锚点，室内内容的局部坐标不变。住宅搬迁同时移动出货箱。
- `cancelHomeJob` / `cancelBuildingJob` 不要求商人在场，不退款，也不另收费。

- [ ] 先写失败测试：鸡舍拆除次日消失且不退钱；住宅没有拆除；搬迁次日动物和干草仍在同一栋；木牌取消后位置不变。
- [ ] 跑 `npx vitest run tests/building-edit.test.ts`。

### Task 3: 室内格子与家具

**Files:**

- Create: `src/content/interiors.json`
- Modify: `src/content/items.json`
- Modify: `src/content/strings.zh.json`
- Create: `src/sim/interiors.ts`
- Modify: `src/sim/sim-world.ts`
- Modify: `src/sim/types.ts`
- Test: `tests/furniture.test.ts`

**Interfaces:**

- `interiors.json` 按规格写出每个房间的宽、深，以及不存在的地板坐标。墙格由贴外墙的地板格推导，转角归南墙或北墙，门没有墙格。
- 物品行为 `{ "type": "furniture", "plane": "floor" | "wall" }`。四件价格按规格。
- `placeFurniture(buildingId, plane, x, y)` 与 `takeFurniture(buildingId, plane, x, y)`。坐标不存在、平面不符或格子已有家具时拒绝。
- 升级完成时按规格把帐篷家具搬到木屋的同一局部坐标。拆除清掉该建筑家具。搬迁不改家具坐标。

- [ ] 先写失败测试：门和床的坐标放不下；空地板格能放木椅并收回；墙饰不能放在房间中间；升级后坐标还在；拆除后家具没了。
- [ ] 跑 `npx vitest run tests/furniture.test.ts`。

### Task 4: 画面与商人入口

**Files:**

- Modify: `src/view/island-game.ts`
- Modify: `src/view/building-scene.ts`
- Modify: `src/view/ui/modal-layer.ts`
- Modify: `src/content/strings.zh.json`
- Modify: `docs/art/asset-manifest.md`

**Interfaces:**

- 商人界面增加「升级木屋」和「整理建筑」。整理建筑把点击交给编辑：点中建成建筑后显示规格里的按钮。
- 待升级、待拆除、待搬迁画木牌和绳子。搬迁时旧建筑和新位置各一份虚影。出货箱画在门格东侧。
- 室内只给存在的格子画可放置高亮。家具在正式模型到位前用粘土块，地板件和墙饰能分辨。
- 资产清单记下木屋外壳、木屋室内和四件家具。模型未到之前清单写明用粘土占位，不把它们写成已经入库。

- [ ] `npm run check` 通过。

### Task 5: 存档与调试

**Files:**

- Modify: `src/sim/types.ts`
- Modify: `src/sim/sim-world.ts`
- Modify: `src/debug/debug-panel.ts`
- Modify: `src/main.ts`
- Test: `tests/home-upgrade.test.ts`

**Interfaces:**

- 存档版本 7。版本 6 读入后住宅为帐篷、没有待处理、没有家具。
- 调试：`placeHouse(anchor)`、`finishBuildingJob(id)`、给四件家具。立刻完成写进版本 7 的同一套字段。

- [ ] 版本 6 存档读入后仍是帐篷。调试立刻升级再读档，木屋位置还在。
- [ ] `npm run check` 通过。
