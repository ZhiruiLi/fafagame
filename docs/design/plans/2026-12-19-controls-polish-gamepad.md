# 实现计划：全场景操作手感与键鼠 / 手柄交互优化

对应规格：`docs/design/specs/2026-12-19-controls-polish-gamepad.md`

## 1. 文件与模块划分

### 1.1 平台层（`src/platform/`）

- `src/platform/platform-api.ts`
  - 新增 `ActiveInputDevice = "kbm" | "gamepad"`、`GamepadSnapshot`（标准按钮状态、扳机值、左摇杆 `axisX`/`axisY`、`connected`）。
  - `InputCallbacks` 增加 `onPointerLeave(): void`，`onWheel(deltaPx: number)` 接收平台换算后的像素值。
  - `PlatformApi` 增加 `pollGamepad(): GamepadSnapshot | null`、`getActiveInputDevice(): ActiveInputDevice`、`notifyInputActivity(device: ActiveInputDevice, nowMs: number): ActiveInputDevice`。
- `src/platform/web-platform.ts`
  - 导出纯函数 `normalizeWheelDeltaPx(deltaY, deltaMode, viewportHeight)` 与 `ActiveDeviceTracker`（250ms 防抖、断开回 `"kbm"`），便于单元测试。
  - `keydown` 对 `AltLeft` / `AltRight` 调用 `preventDefault()`。
  - 监听 `pointerleave` 转发 `onPointerLeave()`；监听 `gamepaddisconnected` 标记断开并在 `pollGamepad` 返回断开事件。
  - `pollGamepad()` 封装 `navigator.getGamepads()`，严格留在平台层。

### 1.2 输入与核心交互模块（`src/view/input/` 与 `src/view/`）

- `src/view/input/semantic-input.ts`
  - `SemanticInput`：聚合键盘、鼠标、手柄快照；处理 0.22 径向死区、D-Pad 与摇杆合成 `move` 向量、标准索引按钮映射（`A=0, B=1, X=2, Y=3, LB=4, RB=5, LT=6, RT=7, DPad=12..15`）。
  - 维护 `clearInputState(reason)` 与释放锁（键盘键码集合、手柄按键索引集合、摇杆回中锁），保证过场 / 弹窗关闭 / 退出钓鱼 / 失焦 / 手柄断开后按住键不穿透、不误触 `B` 副键脱困。
  - 维护 `charge` 预留事件（`press` / `release` / `holdMs`）。
  - 维护滚轮累加器 `WheelSlotAccumulator`（阈值 60px、60ms 短锁、200ms 静止清零）。
  - 维护 `AimStateMachine`（`aimSource: "facing" | "pointer"`，4 CSS px 欧氏距离阈值、方向键/摇杆/离开画布/过场切回 `"facing"`）。
- `src/view/target-resolver.ts`
  - 纯函数 `resolveTargetCell(world, area, playerCell, yaw, aimSource, pointerCell): ResolvedTarget`。
  - 统一地表与地洞的目标格判定、可达性、高亮色、两字动词；移除 `pickCaveKeyboardTarget` 的邻格回退，保留地表脚下贝壳例外。
- `src/view/cave-step-controller.ts`
  - `CaveStepController`：DAS 220ms、ARR 160ms、点按最小间隔 80ms、阻挡重试 80ms、多方向最近按下优先、松手立即清空、按住 `Shift` / `Alt` / 过场 / 弹窗整体复位。
- `src/view/farm-repeat-controller.ts`
  - `FarmRepeatController`：300ms 起始延迟 + 200ms 节拍；白名单判定（农田/温室土格的锄地、播种、浇水、收获及温室室内种植格）；同格无变化跳过；鼠标左键拖动 120ms 同格冷却；体力不足 / 种子用尽 / 背包满 / 日终立即停止且只提示一次。
- `src/view/layout-cursor.ts`
  - `LayoutCursorController`：布局与编辑模式的网格光标（初始为指针格或玩家朝向格；方向键 / 摇杆首次即移一格，220ms DAS + 120ms ARR；边界夹取；鼠标移动 ≥ 4px 接管）。

### 1.3 表现层集成（`src/view/`）

- `src/view/cave-interaction.ts`：保留 `caveFacingCell`、`describeCaveCellAction`，移除不再使用的邻格回退逻辑（或委托 `resolveTargetCell`）。
- `src/view/world-indicators.ts`：`WorldIndicators.update` 直接消费 `ResolvedTarget`，不再自行选格。
- `src/view/interaction-router.ts`：
  - 删除 `bufferedCaveDir` / `consumeBufferedCaveDirection` / `clearBufferedCaveDirection`。
  - 接入 `SemanticInput`、`CaveStepController`、`FarmRepeatController`、`LayoutCursorController`、`resolveTargetCell`。
  - 实现 1–6 数字键选槽（7–0 忽略）、钓鱼随时取消与 150ms `primary` 冷却、对话 `cancel` 直接收起且绝不打开商店（+200ms `primary`/`confirm` 冷却）、布局连续放置（`intent === "order" && relocateId === null`）与不可再下单自动退出、地洞手柄 `RT` 主键 + `B` 副键脱困（受释放锁保护）、`turnModifier` 原地转向、不可达格 `Space`/`A` 微晃反馈。
- `src/view/island-game.ts` & `src/view/area-director.ts` & `src/view/build-camera.ts`：
  - 每帧先轮询手柄并推进 `SemanticInput`。
  - 过场（`tickDoor`、进出洞、爬梯、画门、晕倒、醒来、欢迎页进游戏）统一触发 `clearInputState`。
  - 地表 / 室内移动接入连续 `move` 向量与 `turnModifier` 原地转向。
  - 地洞步进改由 `CaveStepController` 驱动，撞阻挡必转向且每 300ms 最多微晃一次。
  - 布局相机支持跟随网格光标保持在视野内。
- `src/view/fx-and-fishing.ts`：支持按当前活跃输入设备刷新钓鱼横幅 `keyHint` 及等待阶段取消提示。

### 1.4 Canvas UI 焦点导航与 HUD 角标（`src/view/ui/`）

- `src/view/ui/ui-focus.ts`
  - 通用 `UiFocusController`：焦点项注册（id、rect、group、action、tooltipPayload）、空间方位导航（不回绕、边缘停住、跨区规则）、350ms DAS + 120ms ARR 重复节拍、暖黄色 `#FFE57F` 手作描边焦点框绘制函数。
- `src/view/ui/item-tooltip.ts`
  - 支持固定安全位绘制（焦点驱动），不再遮挡格子；拿起态图标支持跟随焦点框或指针。
- `src/view/ui/ui-root.ts`、`welcome-screen.ts`、`dialogue-overlay.ts`、`modal-layer.ts`、`modal-lore.ts`、`modal-painted-door.ts`
  - 全 7 类界面接入 `UiFocusController`、默认焦点、鼠标 hover 同步焦点、`confirm` / `cancel` / `quickTransfer` 语义处理、背包拿起/放下/交换/取消拿起、出货箱跨盘、商店自动滚动、画门暖黄焦点圈、对话 `cancel` 直接收起。
- `src/view/ui/hud-view.ts`
  - 根据 `activeInputDevice` 切换快捷栏 `1–6` / 两端 `LB`/`RB` 角标、背包按钮 `I` / `Y`、钓鱼横幅键帽、布局底部极简操作条（`左键 放置 · 右键/Esc 退出` vs `A 放置 · B 退出`）。

### 1.5 测试（`tests/`）

- `tests/controls-polish-gamepad.test.ts`：完整覆盖规格 6.2 列出的全部 Vitest 单元测试点。

## 2. 实施顺序

1. 落盘规格、计划并更新 `AGENTS.md`。
2. 扩展 `src/platform/platform-api.ts` 与 `src/platform/web-platform.ts`（Gamepad 轮询、设备防抖、wheel 像素换算、`Alt` 防默认、`pointerleave`）。
3. 实现纯逻辑核心模块：`semantic-input.ts`、`target-resolver.ts`、`cave-step-controller.ts`、`farm-repeat-controller.ts`、`layout-cursor.ts`、`ui-focus.ts`。
4. 集成 `interaction-router.ts`、`island-game.ts`、`area-director.ts`、`build-camera.ts`、`world-indicators.ts`、`fx-and-fishing.ts`。
5. 改造全 7 类 Canvas UI 与 `hud-view.ts`、`item-tooltip.ts`、`ui-root.ts`。
6. 编写并运行完整单元测试，执行 `npm test` 与 `npm run check`，修复全部类型/Lint/格式/构建问题。

## 3. 检查命令

- `npm test`
- `npm run check`
