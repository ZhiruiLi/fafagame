# 地洞东扩 24×14 + 三只新怪 + 崂山白泥画门 + 鬼打墙 + 存档 v10→v11 Implementation Plan

> 代码基准：`ZhiruiLi/fafagame` `master@dfa35de`。

**Goal:** 落地正式规格 `docs/design/specs/2026-12-19-next-milestone-design.md` 与配套美术音频规格 `docs/design/specs/2026-12-19-next-milestone-art-and-audio-brief.md` 的全部可玩闭环：第 1/2 层向东扩至 `24×14` 并保留旧坐标 → 3 只新怪（`unrounded`、`wall_patcher`、`queuer`）与地上小泥球 → 4 扇崂山白泥画门（自动发现、2 扇直穿、3+ 扇无字选点排除当前门、墙朝南立面高亮框）→ 第 1 层东扩 14 格环路鬼打墙（6 步生效、指痕两档、岔口视觉抹平、小泥球与团不拢的保持可见）→ `SaveDto` v10→v11 无损迁移 → 17 项 Git LFS 资产接入、单元/集成测试与真浏览器整屏自查。

---

## 文件与模块规划

### 1. 内容配置（`src/content/`）

- 更新 `cave-layer-1.json`：`24×14` 地图、开口 `(15,5)/(15,8)`、`clayCount: 5`、`crystalCount: 3`、新增 4 个东扩矿点、团不拢的 `(21,7)`、初始小泥球 `(19,6),(22,6),(20,7)`。
- 更新 `cave-layer-2.json`：`24×14` 地图、开口 `(15,7)`、`kilnCount: 4`、新增 3 个东扩矿点、补墙的 `(17,4)`、排队的 `(18,7)..(21,7)`。
- 更新 `cave-monsters.json`：注册 `unrounded`（`rolling_grow`）、`wall_patcher`（`wall_patrol`）、`queuer`（`queue_sync`）。
- 新增 `cave-painted-doors.json`：4 扇北墙画门（`door_c1_entry`、`door_c1_east`、`door_c2_entry`、`door_c2_east`）。
- 更新 `src/content/index.ts` 接入 `cavePaintedDoors`。

### 2. 模拟层（`src/sim/`，纯 TypeScript，零 Three.js / DOM 依赖）

- `types.ts`、`world-state.ts`：
  - `SaveDto` 升级 v11，新增 `discoveredPaintedDoors?: readonly string[]`。
  - `SaveCaveLayerDto` 新增 `mudBalls`、`smoothedWalls`；`SaveCaveMonsterDto` 新增可选状态字段（`size`、`turnCounter`、`patrolDir`、`returningToWall`、`groupId`、`homeX`、`homeY`）。
  - `CaveTurnEvent` 新增 `paintedDoorDiscovered`、`unroundedAbsorb`、`unroundedDrop`、`wallPatcherSmear`、`wallPatcherPush`、`queuerStep`。
  - `WorldState` 新增 `discoveredPaintedDoors: string[]` 与非持久化运行态 `ghostWall`（记录环路方向、步数、是否生效）。
- `cave-rules.ts`：
  - 解析 `cave-painted-doors.json`、`mudBallSpawns`、`monsterSpawns` 可选 `groupId` / `patrolDir`。
  - 实现画门安全圈判定、步行到门前自动发现（`discoverPaintedDoorAt`）、可用目标门列表（`availablePaintedDoorTargets`）、画门传送命令（`usePaintedDoor`）。
  - 实现 3 只新怪回合 AI（`rolling_grow`、`wall_patrol`、`queue_sync` 整组同步与归队）及受击规则（团不拢的降体型掉泥球+踉跄、补墙的不踉跄回墙、排队的单只移除）。
  - 实现第 1 层 14 格环路鬼打墙计数、6 步生效与全部解除条件（反向、离环、晕倒、离层、读档重置）。
- `save-codec.ts`：
  - `isSupportedSaveVersion` 支持 `1..11`，`captureSave` 写出 `version: 11` 与 `discoveredPaintedDoors`。
  - v10 及更早迁移默认 `discoveredPaintedDoors = []`；旧档已保存的当日 `caveLayers` 按方案 A 保留，次日刷新生成东扩区新内容。
- `sim-world.ts`、`sim-debug.ts`、`index.ts`：
  - 暴露只读属性（`cavePaintedDoors`、`discoveredPaintedDoors`、`ghostWallActive`、`ghostWallSteps`）与命令（`usePaintedDoor`、`paintedDoorTargetsFrom`）。
  - `SimDebug` 新增快捷方法（传送到东扩区、发现全部画门、一键触发/重置鬼打墙等）便于开发与真浏览器自查。

### 3. 表现层与调试（`src/view/`、`src/debug/`）

- `audio-manager.ts`：新增 7 个 `SfxId` 并接入 7 条 OGG 音效。
- `asset-cache.ts`：预加载 4 张画门选点小图（`thumbDoorC1Entry` 等）与 6 张地洞贴花（4 张画门 + 2 张指痕）。
- `cave-meshes.ts`：新增 3D 粘土模型 `buildUnroundedMesh(size)`、`buildMudBallMesh()`、`buildWallPatcherMesh()`、`buildQueuerMesh()`。
- `cave-area-adapter.ts`：
  - 沿用 `CaveOuterRockShroud` 自动随 `layer.width` 延伸；不改 `CAVE_SKIRT_SIZE`。
  - 东扩区补本层同色点缀光（第 1 层发光菌 `#9FD3C7`、第 2 层余烬 `#E88C4F`）。
  - 渲染地上小泥球、3 只新怪动画（团不拢的滚动/一顿一顿、补墙的抹墙与墙面平滑、排队的同帧同步）、4 扇画门墙面贴花与 `0.9s` 发现过渡、鬼打墙两档墙顶指痕与岔口视觉抹平（保持小泥球与团不拢的可见）。
- `cave-interaction.ts`、`world-indicators.ts`：
  - 支持画门墙格交互目标识别（仅在门前格、已发现、且存在其他可用已发现门时显示「进入」）。
  - **画门高亮框贴在北墙朝南立面围住拱门**，「进入」徽章置于门前格上方、墙南侧。
- `ui/modal-layer.ts`、`ui/ui-root.ts`、`interaction-router.ts`、`island-game.ts`：
  - 新增 `ModalKind.PaintedDoor` 无字选点弹窗（96–112px 缩略图，不列出当前所在门，无地名无说明，`Esc`/点外取消，时钟暂停）。
  - 接入新 `CaveTurnEvent` 音效与视觉反馈。
- `src/debug/debug-panel.ts`：挂载新调试按钮。

---

## 实施顺序与检查命令

1. 正式规格、美术音频规格、实现计划、`AGENTS.md`、`docs/art/asset-manifest.md` 与 17 个 Git LFS 资产落盘。
2. `src/content/` 配置落地。
3. `src/sim/` 规则与 v10→v11 迁移落地。
4. `src/view/` 与 `src/debug/` 表现层、画门 UI、音效与调试项落地。
5. 新增 `tests/next-milestone.test.ts`，运行 `npm test` 与 `npm run check`。
6. 启动本地 Vite 服务并用无头浏览器完成 5 项整屏自查与偏暗观察。
7. 核验 `git lfs status` / `git lfs ls-files`，提交并推送分支，创建指向 `master` 的 PR。
