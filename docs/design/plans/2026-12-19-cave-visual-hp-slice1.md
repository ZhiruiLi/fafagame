# 地洞第一刀升级：防软锁 + 进洞独立血条 + 地洞手作粘土风视觉大重做 Implementation Plan

> 代码基准：`ZhiruiLi/fafagame` `master@1ad0957`。

**Goal:** 落地正式规格 `docs/design/specs/2026-12-19-cave-visual-hp-slice1-design.md` 与美术/UI 规格 `docs/design/specs/2026-12-19-cave-visual-hp-slice1-art-spec.md`（以及制作人拍板对齐：低血量阈值统一 `hp <= 25`、地面变体不旋转、语义输入路由解耦键码、不改 `CAVE_SKIRT_SIZE`）的全部可玩与视觉闭环：

1. **0% 软锁防卡死**：任意工具/空手或体力不足对相邻怪触发 `caveShove`（推开，0 体力 1 分钟 0 伤，击退/换位/安全圈侧挪），`Shift` 触发 `caveEvade`（脱困，0 体力 1 分钟 2 回合冷却，四级落点优先级），全 5 怪统一支持 `staggered`，撞阻挡格给 0.12 格 / 120ms 轻弹与柔和闷音。
2. **进洞独立血条（HP）与双资源拆分**：玩家全局 `hp/maxHp = 100`，怪物攻击改扣 `hp`（`cave-monsters.json` `staminaDamage → hpDamage`），地洞内 0 体力不晕倒、`hp === 0` 晕倒回床，进食双回（双满才拒），`SaveDto v11 → v12` 无损迁移，F1 调试补齐。
3. **地洞手作粘土风视觉大重做**：接入 10 张 Git LFS 512×512 无缝粘土 PNG、`createCaveClayMaterial`（`MeshStandardMaterial` + `onBeforeCompile` Half-Lambert 包裹光）、1.0×1.0 满格无缝地面（确定性 `hash % 3` 不旋转）、相邻连贯圆润倒角洞壁（保护画门立面平整与鬼打墙指痕墙顶）、墙脚接触柔影、轻量零碰撞环境细节（严守鬼打墙禁放）、`HemisphereLight` + `DirectionalLight` `PCFSoftShadowMap` 柔和阴影 + 提灯与柔和柔雾、实机像素校准 `uSkirtColor`/`voidColor`（ΔRGB ≤ 4）。
4. **右下角进洞独立血条 HUD & `-N 生命` 飘字**：86×86 孪生卡片进洞滑出/出洞收起、残影缓冲条、`hp <= 25` 柔和警示脉动、世界投影 `-N 生命` 飘字。

---

## 文件与模块规划

### 1. 文档与资产（`docs/`、`AGENTS.md`、`public/assets/textures/cave/`）

- 落盘 `docs/design/specs/2026-12-19-cave-visual-hp-slice1-design.md` 与 `docs/design/specs/2026-12-19-cave-visual-hp-slice1-art-spec.md`。
- 编写本计划 `docs/design/plans/2026-12-19-cave-visual-hp-slice1.md`。
- 更新 `AGENTS.md`（首段指向新规格与计划；更新 HUD 常驻条文与存档版本 `v12`）。
- 接入 10 张 `tex-cave-l{1,2}-{floor,floor-v2,floor-v3,wall-side,wall-top}.png` 到 `public/assets/textures/cave/`（Git LFS），并登记至 `docs/art/asset-manifest.md`。

### 2. 内容配置（`src/content/`）

- `balance.json`：`staminaCost` 增加 `caveShove: 0`、`caveEvade: 0`；`minuteCost` 增加 `caveShove: 1`、`caveEvade: 1`。
- `cave-monsters.json`：全部 7 条怪物的 `staminaDamage` 更名为 `hpDamage`（数值不变）。
- `strings.zh.json`：`prompts` 新增 `shoveMonster: "推开"`。

### 3. 模拟层（`src/sim/`，纯 TypeScript，零 Three.js / DOM 依赖）

- `balance.ts`：`CostTable` 增加 `caveShove`、`caveEvade`；`PromptText` 增加 `shoveMonster`。
- `types.ts`：
  - `SaveDto` 增加 `hp?: number`、`maxHp?: number`。
  - `CaveTurnEvent` 新增第二刀预留统一事件 `caveImpact`（`{ kind: "caveImpact", sourceId, targetId, damage, knockbackDir, knockbackDistance, staggered }`）以及 `playerEvaded`（供表现层做轻位移/反馈）。
  - `items.ts`：`weapon` 行为预留可选字段 `chargeMultiplier?: number`、`knockbackDistance?: number`（第一刀缺省不改原逻辑）。
- `world-state.ts`：`WorldState` 新增 `hp: number`、`maxHp: number`（初值 100），以及运行时 `caveEvadeCooldown: number`（初值 0，不入存档）。
- `action-runner.ts`：`ActionCostOptions` 增加 `allowZeroStamina?: boolean`（地洞动作传 `true`，体力归 0 不晕倒；地表保持不变）；`phaseMorningReset` 恢复 `hp = maxHp`。
- `commerce-and-bag.ts`：`eatSlot` 同时恢复 `stamina` 与 `hp`（各加 `food.heal` 并夹至上限）；若 `stamina >= staminaMax && hp >= maxHp` 则拒绝（不消耗食物）。
- `cave-rules.ts`：
  - `CaveMonsterDef` 将 `staminaDamage` 改为 `hpDamage`。
  - `stepCaveMonsters`：全部 5 种怪统一检查 `stance === "staggered"`（含 `chase_step`、`wall_patrol`、`queue_sync` 逐只检查）；怪物伤害全部改扣 `ctx.state.hp`，`hp === 0` 时 `markCaveFaintReturned` + `finishFaint`。
  - 所有推进回合的成功地洞动作在 `stepCaveMonsters` 之后递减 `caveEvadeCooldown`（不低于 0）。
  - 新增 `caveShove(ctx, cell)`：0 体力、1 分钟、0 伤害；击退 / 换位 / 安全圈侧挪；被推怪 `staggered`（学步的清 `aimDx/aimDy`）；发出 `caveImpact`。
  - 新增 `caveEvade(ctx, dx, dy)`：0 体力、1 分钟、2 回合冷却；四级落点优先级；穿过或换位的怪 `staggered`；经过或落到画门触发自动发现，逐格调用 `updateGhostWallOnMove`。
  - `caveHitMonster` 同步发出 `caveImpact`（兼容既有 `monsterHit`）。
  - `enterCave` / `exitCave` / `enterCaveLayer2` / `exitCaveLayer2` / `usePaintedDoor` / `markCaveFaintReturned` 归零 `caveEvadeCooldown`。
- `save-codec.ts`：
  - `isSupportedSaveVersion` 支持 `1..12`，`captureSave` 写出 `version: 12`、`hp`、`maxHp`。
  - `version <= 11` 迁移默认 `maxHp = 100`、`hp = 100`；`v12` 夹取 `0..maxHp`，地洞内若 `hp <= 0` 按满血恢复；读档归零 `caveEvadeCooldown`。
- `sim-world.ts`、`sim-debug.ts`、`index.ts`：
  - 暴露 `hp`、`maxHp`、`caveEvadeCooldown`、`caveShove(cell)`、`caveEvade(dx, dy)`。
  - `SimDebug` 更新 `simulateCaveHit` 扣 HP；新增 `damageHp(delta)`、`fillHp()`、`zeroStamina()`、`setupCaveSoftlockDemo()`（传送 `(13,3)`、放矿 `(13,4)`、放团团 `(12,3)`/`(14,3)`、移除锤子、体力清零）。

### 4. 表现层与调试（`src/view/`、`src/debug/`）

- `shaders.ts`：
  - 新增 `createCaveClayMaterial(options)`：基于 `MeshStandardMaterial` + `onBeforeCompile` 注入 Half-Lambert 包裹光（`wrappedDotNL = clamp((dotNL + 0.45) / 1.45, 0.0, 1.0)` + `smoothstep(0.08, 0.92, wrappedDotNL)`），保留 `map`、`PointLight`、`PCFSoftShadowMap` 与 `FogExp2`。
  - `applyClayLightingMode` 支持 `"outdoor" | "cave_1" | "cave_2"` 暖色调参数。
- `asset-cache.ts`：预加载 10 张地洞粘土贴图（`caveL1Floor` 等），设为 `RepeatWrapping` + `SRGBColorSpace` + 各向异性过滤。
- `cave-area-adapter.ts`：
  - 不改 `CAVE_SKIRT_SIZE`。
  - 1.0×1.0 满格无缝地面 + 确定性 `hash(x, y) % 3` 选择 3 变体贴图（**禁止旋转**）；鬼打墙区收敛中性乘色。
  - 相邻连贯圆润倒角洞壁（仅对暴露边做 `Y = 1.25..1.35m` 2 段倒角；保护有画门北墙 `Y = 0..1.24m` 平整；保护鬼打墙指痕墙顶 `Y = 1.35m` 平整）+ 墙脚接触柔影带。
  - 轻量零碰撞环境细节（碎粘土小石块、L1 小苔藓/小菌簇、L1 靠墙旧木撑柱、L2 碎陶片/窑渣、L2 余烬裂纹垫），严格避让鬼打墙环路/出口格、梯子、画门前格、刷怪/矿/遗物格。
  - 更新 L1/L2 光照、点光参数与初始 `uSkirtColor`/`voidColor`（后续经真浏览器实机像素终校）。
- `world-scene.ts` & `island-game.ts`：
  - `renderer.shadowMap.type = PCFSoftShadowMap`。
  - `WorldScene` 为地洞接入 `HemisphereLight` + `DirectionalLight`（开启 `castShadow`，阴影相机中心对齐 `CAVE_ORIGIN + (12, 0, 7)`，`left:-16, right:16, top:12, bottom:-12`）+ L1/L2 `FogExp2`。
  - 玩家提灯与角色光照按 L1/L2 同步；墙体/主角/怪物开启阴影投射，地面/墙体接收阴影。
  - 撞阻挡格反馈：角色朝阻挡方向短促弹出 `0.12m` 再弹回（`120ms`）+ 柔和低闷碰撞音。
- `cave-interaction.ts` & `interaction-router.ts`：
  - 新增语义动作类型（如 `CaveSemanticAction`: `"shove" | "evade" | "hit"`），键盘 `Shift` / `Space` / 鼠标点击统一映射到语义动作路由，不在 `src/sim/` 写死键码。
  - 面向相邻怪：持锤且体力 ≥ 4 → `"敲击"`（`caveHitMonster`），其余 → `"推开"`（`caveShove`）。
  - `Shift` + 方向键 / 单按 `Shift` → `caveEvade`（`Shift` 按住期间方向键不写入 `bufferedCaveDir`、不触发 `caveMove`；阻塞弹窗/布局模式/转场遮罩屏蔽；不破坏背包 Shift+点击速移）。
  - 进食双满判断同步更新（`stamina >= staminaMax && hp >= maxHp`）。
- `ui/hud-view.ts` & `ui/floating-text-layer.ts`（或并入 `ui/world-indicator-layer.ts`）& `ui/ui-root.ts`：
  - `HudCue.Hp` + 右下角 86×86 独立血条卡（进洞滑出 0.28s、出洞收起 0.22s、居中防越界、残影缓冲条、`hp <= 25` 柔和呼吸脉动、Canvas2D 手绘粘土心图标）。
  - 世界投影 `-N 生命` 飘字（主角头顶 `Y + 1.55m`，0.85s 弹性上飘淡出，避开交互动词气泡）。
- `src/debug/debug-panel.ts`：更新「模拟受击(-12生命)」，新增「HP -10」「HP 回满」「体力清零」「摆出 (13,3) 软锁局面」。

---

## 实施顺序与检查命令

1. 落盘规格、计划、更新 `AGENTS.md` 与 `docs/art/asset-manifest.md`，接入 10 张 PNG（Git LFS）。
2. 修改 `src/content/` 与 `src/sim/`，同步更新旧测与新增第一刀全部 Vitest 用例，跑 `npm test`。
3. 修改 `src/view/` 与 `src/debug/`，实现粘土视觉大重做、防软锁交互反馈、进洞血条与飘字，跑 `npm run check`。
4. 启动本地 Vite 开发服，使用真实无头浏览器（Playwright/Chromium）截取 L1/L2 16:9 & 21:9、软锁脱困、血条滑出/低血/飘字、地表与木屋室内整屏画面，**实机采样校准 `uSkirtColor`/`voidColor` 至 ΔRGB ≤ 4**，确认 Console 0 Error / 0 404。
5. 复跑 `npm test` 与 `npm run check` 全绿，校验 Git LFS 10/10，提交推送并创建 PR（不合入 `master`）。
