# 建筑门洞与商人建造 Implementation Plan

> 本计划尚未执行。规格获准、本计划经审阅、并且根目录 `AGENTS.md` 改成指向 `docs/design/specs/2026-12-17-building-door-and-construction-design.md` 之后，才可以改玩法代码。在那之前不要改 `src/sim/`、`src/view/`、`src/content/`。

**Goal:** 开局只有帐篷与旁侧出货箱；鸡舍、牛棚、温室按配置解锁后向商人下单，经虚影摆放、木牌绳子、工地与工期建成；所有可进入建筑改走与人同高的黑色门洞，两段触发进出；调试用同一虚影即时建成。

**Architecture:** 建筑定义、解锁、占地校验、阶段推进与室内归属全部放在 `src/sim/` 的纯规则里。`SimWorld` 持有建筑实例列表（每栋有独立阶段、剩余工期、干草与动物归属），并以「玩家所在位置」取代单一室内布尔。`src/view/` 只负责虚影、门洞触发、黑幕与粘土画面，摆放确认与进出都走模拟命令。建筑数值放在 `src/content/buildings.json`，不写死在代码里。

**Tech Stack:** TypeScript、Three.js、Vitest、Vite。

## Global Constraints

- 玩家规则以 `docs/design/specs/2026-12-17-building-door-and-construction-design.md` 为准。没被它改写的部分仍以现行星露谷种植养殖规格为准。
- 商人日仍是星期一、星期三、星期五，第 1 天仍是星期日，沙芋仍是 4 夜。
- 住宅只有帐篷一座，本轮不做木屋与第二座住宅；已建成建筑不能取消或搬迁。
- 鸡舍 3×2、400 金、2 天、第 3 天起；牛棚 4×2、800 金、3 天、建成鸡舍后；温室 4×3、1500 金、4 天、第 15 天起。以上全是 `buildings.json` 的默认值，改配置不影响已下单建筑。
- 目录与文件小写 `kebab-case`；严格 TypeScript，禁用 `any`、`@ts-ignore` 与非空断言。
- 同一轮不要有两个任务同时改 `src/content/` 下的同一个文件。
- 检查命令是 `npm run check`；改模拟先跑 `npm test`。

---

### Task 1: 建筑配置与纯规则测试先行

**Files:**

- Create: `src/content/buildings.json`
- Create: `src/sim/buildings.ts`
- Modify: `src/sim/index.ts`
- Modify: `src/sim/types.ts`
- Test: `tests/buildings.test.ts`（新建）

**Interfaces:**

- Produces: `BuildingKind`（`"coop" | "barn" | "greenhouse"`）、`BuildingStage`（`"ordered" | "construction" | "built"`）、`BuildingDef`（含 `id`、中文名、价格、工期、占地宽深、门偏移、解锁条件）、`PlacedBuilding`（含实例 id、种类、锚点格、门格、阶段、剩余工期、下单锁定的价格与工期、干草数）。
- Produces: `parseBuildings(raw: unknown): BuildingDef[]`，校验失败抛错，不静默兜底。
- Produces: `isUnlocked(def, day, builtKinds)`、`doorCellFor(def, anchor)`、`footprintCells(def, anchor)`、`canPlace(def, anchor, occupied, isClearingCell, doorFront)` 纯函数。
- Consumes: `ContentBundle` 需要新增 `buildings` 原始数据入口。

- [ ] 先写失败测试：三类建筑的默认价格、工期、占地与解锁（鸡舍第 2 天不可见、第 3 天可见；没有建成鸡舍时牛棚不可见；温室第 14 天不可见、第 15 天可见）。
- [ ] 写占地与门格测试：鸡舍锚点 (x, y) 时门在南侧正中，牛棚与温室门在南侧从西数第 2 格；占地压到耕地、池塘或另一建筑时 `canPlace` 为假；门前一格不能走时为假。
- [ ] 写阶段推进纯函数测试：下单当天 `ordered`；次日早上变 `construction` 且剩余等于工期；鸡舍在第 4 天早上变 `built`（第 1 天下单）；剩余未走完时不会提前建成。
- [ ] 实现 `buildings.ts` 与配置解析，让测试通过。
- [ ] Commit: `Add building catalogue, placement, and construction rules.`

### Task 2: 模拟持有建筑实例与下单流程

**Files:**

- Modify: `src/sim/sim-world.ts`
- Modify: `src/sim/types.ts`
- Modify: `src/content/index.ts`
- Test: `tests/buildings.test.ts`

**Interfaces:**

- Consumes: Task 1 的 `BuildingDef`、`PlacedBuilding` 与纯函数。
- Produces: `world.buildingOffers()`（仅已解锁，含价格与工期）、`world.orderBuilding(kind, anchor)`、`world.cancelBuilding(id)`、`world.relocateBuilding(id, anchor)`、`world.buildings` 只读视图。
- Produces: 新的 `RejectReason` 取值用于金币不足、未解锁、商人不在、位置不合法与施工中不可进入，并能在调试面板显示中文原因。

- [ ] 先写失败测试：商人不在场时下单失败；未解锁下单失败；金币不足失败且不生成订单；合法下单扣全款并生成 `ordered` 实例，同一时间可下多单。
- [ ] 写取消与改位测试：仅商人在场可操作，取消全额退款并清占地；改位确认后回到 `ordered` 且工期按完整天数重算；改位中途取消（不调用确认）时原实例不变；已建成建筑取消与改位都失败。
- [ ] `buildMap` 改为 28×23：原有帐篷 (4,6)、出货箱 (5,6)、池塘、户外耕地 (8..11, 8..11)、果丛与出生点坐标不变；删除固定的鸡舍、牛棚与户外温室地形；东侧与南侧新增空地，其余收边规则同现有写法延伸。
- [ ] `commitMorning` 在作物、动物与出货结算同一链里推进所有工地（`ordered` 次日变 `construction`，剩余走完变 `built`）。
- [ ] 让测试通过，原有 `tests/farm-systems.test.ts` 里依赖固定鸡舍与温室坐标的用例先改走调试即时建造（见 Task 6 的调试接口，时序上可先用 Task 2 的内部放置入口占位并在 Task 6 收口）。
- [ ] Commit: `Hold building instances in the simulation and take merchant orders.`

### Task 3: 室内归属、门洞进出与畜舍/温室室内交互

**Files:**

- Modify: `src/sim/sim-world.ts`
- Modify: `src/sim/types.ts`
- Modify: `src/sim/farm-rules.ts`
- Test: `tests/buildings.test.ts`
- Test: `tests/farm-systems.test.ts`

**Interfaces:**

- Consumes: Task 2 的 `PlacedBuilding`。
- Produces: `PlayerLocation`（户外，或某座建筑实例的室内），取代单一 `indoors` 布尔对外语义；`world.enterBuilding(id)` 与 `world.exitBuilding()` 只在模拟确认位置合法时成功，视图的门洞触发只调用这两个命令。
- Produces: 室内命令 `world.useInteriorCell(cell)` 统一处理温室耕地农活、畜舍放动物、饲槽放干草、摸单只动物与捡单份产物；动物清晨结算改为按实例的干草库存推进。

- [ ] 先写失败测试：未建成建筑不能进入；进入鸡舍 A 后放动物与干草只记在 A，鸡舍 B 不受影响；两栋鸡舍各住 4 只、各存 24 干草，清晨各自吃自己库存。
- [ ] 写温室室内测试：室内 3×3 格可松土播种浇水，换季不枯死，只在温室能种的作物只能种在这里，户外原温室位置已是空地。
- [ ] 写畜舍单只交互测试：摸一只只加这一只的好感与心情；捡一份只收一份；背包满时产物留地；满栏再放失败。
- [ ] 睡觉、晕倒与到点仍只认帐篷室内床；存档里人在非帐篷室内时，读档回到同一室内。
- [ ] 让测试通过，动物好感、心情、产物与品质数值保持现有公式。
- [ ] Commit: `Give every building its own interior and animal stock.`

### Task 4: 商店连带门控与文案

**Files:**

- Modify: `src/sim/sim-world.ts`
- Modify: `src/content/strings.zh.json`
- Modify: `src/content/dialogues.json`
- Test: `tests/buildings.test.ts`
- Test: `tests/dialogue-flow.test.ts`

**Interfaces:**

- Consumes: Task 2 的建成判定。
- Produces: `shopListings()` 按建成状态过滤动物、干草与温室限定种子；建造菜单与订单管理所需的中文提示（未解锁不出现的规则在模拟层过滤，视图不自行判断）。

- [ ] 先写失败测试：没有建成温室时商店无仙人掌果种子；没有建成鸡舍时买不到鸡、鸭与干草；牛棚同理；施工中不算建成；建成后恢复出售。
- [ ] 补齐建造菜单标题、价格与工期行、取消与改位按钮、金币不足与位置不合法等玩家可见中文，只改 `strings.zh.json` 与 `dialogues.json`。
- [ ] 让测试通过。
- [ ] Commit: `Gate livestock and greenhouse goods on finished buildings.`

### Task 5: 存档版本与旧存档迁移

**Files:**

- Modify: `src/sim/types.ts`
- Modify: `src/sim/sim-world.ts`
- Test: `tests/buildings.test.ts`
- Test: `tests/dialogue-flow.test.ts`

**Interfaces:**

- Produces: 存档版本 6 的建筑实例列表、每栋干草、动物归属实例、温室室内耕地与 `PlayerLocation` 序列化；版本 5 及更早的读入迁移。

- [ ] 先写失败测试：下单、工地与建成三种阶段存档后读回一致；改位后读回是新位置与重置工期；调试建成与商人建成读回无区别。
- [ ] 写旧存档测试：版本 5 存档读入后金币、背包、天数、户外作物与出货保留，建筑列表为空、岛上只有帐篷，旧动物、旧干草与旧温室作物被清掉且不退款，人在室内时落到帐篷室内。
- [ ] 实现版本 6 读写与迁移，旧字段缺失时按规格默认值。
- [ ] 让全部测试通过。
- [ ] Commit: `Save building instances and migrate old saves.`

### Task 6: 画面——岛屿扩大、建筑外观、工地与虚影摆放

**Files:**

- Modify: `src/view/island-game.ts`
- Modify: `src/view/props.ts`
- Modify: `src/view/ui/modal-layer.ts`
- Modify: `src/view/ui/hud-view.ts`
- Test command: `npm run build`

**Interfaces:**

- Consumes: `world.buildingOffers()`、`world.orderBuilding()`、`world.cancelBuilding()`、`world.relocateBuilding()` 与建筑实例只读视图。
- Produces: `IslandGame` 的摆放状态（来源区分商人下单、改位与调试），虚影跟随指向格、合法与非法两种着色、点击确认、取消键与右键退出；确认只在模拟返回成功后结束摆放。

- [ ] 地面、水面、沙滩与树墙按 28×23 重画，相机仍是正交斜视角且能看见帐篷与新增空地；原有设施的世界坐标换算不变。
- [ ] 按实例画建筑：木牌与绳子围满整个占地；工地是围着脚手架的未成品；建成后外墙高于门框，门洞 1 格宽、向内凹成黑暗。
- [ ] 商人对话里在商店之外增加建造入口：可建名单显示名字、价格与工期；未解锁的不出现；已有未建成订单时出现取消与改位入口。
- [ ] 摆放时不能打开背包、商店与其他弹窗；金币不足与位置不合法的失败提示走现有提示通道。
- [ ] 构建通过后以无头浏览器验证：虚影跟随、红色位置点下不消失、合法点下出现木牌绳子。
- [ ] Commit: `Draw placed buildings, construction, and the placement ghost.`

### Task 7: 画面——门洞两段触发与各室内

**Files:**

- Modify: `src/view/island-game.ts`
- Modify: `src/view/tent-interior.ts`
- Create: `src/view/building-interior.ts`
- Modify: `src/view/collision.ts`
- Test command: `npm run build`

**Interfaces:**

- Consumes: `world.enterBuilding(id)`、`world.exitBuilding()` 与 `PlayerLocation`。
- Produces: 通用门洞组件（门框左右碰撞、门洞黑暗遮挡带、内侧触发线），帐篷、鸡舍、牛棚、温室共用同一触发规则；室内按实例生成（帐篷床、温室 3×3 耕地、畜舍饲槽与动物）。

- [ ] 门洞触发只看角色位置与走向：踏进遮挡带只被遮住，越过内侧触发线才黑幕调用进入；室内往外越线调用离开；停在带内、从侧面靠近都不触发；切换后角色落在门另一侧且不会马上被送回。
- [ ] 帐篷进出改走门洞，删掉站在帐篷格按使用键进门与靠近出口按使用键出门的旧路径；床边使用睡觉保留。
- [ ] 室内农活、放动物、放干草、摸动物与捡产物都对准室内格子发命令，不直接改模拟状态。
- [ ] 以无头浏览器走一遍：帐篷、鸡舍、温室各进出一次，室内外画面与角色位置正确，室外动态物在室内不画。
- [ ] Commit: `Walk through dark doorways into each building interior.`

### Task 8: 调试建造

**Files:**

- Modify: `src/debug/debug-panel.ts`
- Modify: `src/main.ts`
- Modify: `src/view/island-game.ts`
- Modify: `src/sim/sim-world.ts`

**Interfaces:**

- Consumes: Task 6 的摆放状态。
- Produces: `SimWorld.debugPlaceBuilding(kind, anchor)`（跳过解锁、商人与金币，建成状态直接落盘）；`IslandGame.startDebugPlacement(kind)` 供 `main.ts` 注入调试面板回调；调试面板列出三类建筑按钮与当前建筑列表（含每栋干草快捷补充）。

- [ ] 调试选建筑后进入同一虚影，确认即建成并能当天进门；住宅不在调试名单里。
- [ ] 原「鸡舍加干草」改为按已建成畜舍逐栋补充，没有建成畜舍时不显示。
- [ ] F1 显示每座建筑的种类、位置与阶段，玩家界面仍不出现调试信息。
- [ ] 以无头浏览器验证调试放下一座温室并走进去种一格只在温室能种的作物。
- [ ] Commit: `Place finished buildings instantly from the debug panel.`

### Task 9: 资产清单与收尾验证

**Files:**

- Modify: `docs/art/asset-manifest.md`
- Modify: `AGENTS.md`（仅在规格获准后指向新规格）

- [ ] 资产清单新增 P4：按占地尺寸重画的鸡舍、牛棚、温室外壳与同高门洞、帐篷加高门洞、木牌绳子、工地脚手架、三类室内（床、饲槽、温室耕地）、虚影材质与建造菜单图标；注明 P3 里的旧鸡舍、牛棚、温室尺寸作废。
- [ ] 跑 `npm run check`，全部通过（目录命名、类型、ESLint、Prettier、Vitest、生产构建）。
- [ ] 按规格「可观察的验收」逐条在无头浏览器与测试里核对，失败就回到对应任务修，不改规格迁就实现。
- [ ] Commit: `Document the new building assets and point AGENTS at the spec.`
