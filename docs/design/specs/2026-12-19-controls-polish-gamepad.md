# 全场景操作手感与键鼠 / 手柄交互优化规格

- STATUS: approved
- 文档性质：已批准正式玩法与交互规格，制作人已完成最终拍板，授权实施。
- 依据版本：`ZhiruiLi/fafagame` `cursor/cave-visual-hp-slice1-7f39@933457f`（PR #56 第一刀：`Shift` 脱困 `caveEvade`、推开 `caveShove`、被阻挡微晃、地洞 HP）。
- 范围：P0-1、P0-2、P1（3.1–3.6）、全局语义输入层、Canvas UI 焦点导航、手柄 Gamepad API、HUD 角标切换。
- 制作人最终拍板补充（已并入正文）：
  1. **手柄地洞脱困**：主键锁定 **`RT`**（HUD / 提示角标显示 `RT`），同时**地洞内无弹窗、非钓鱼、非布局状态下 `B` 也可作为脱困副键**（严格走 `clearInputState` 释放锁，关闭弹窗 / 退出钓鱼后必须松开 `B` 再按才生效，绝不误触）。
  2. **对话按 `Esc` / `B`**：直接收起并标已读，**绝不顺带打开商店**。
- 本文不规定＝本文件没写，不代表以后不能做。

---

## 0. 代码核对事实与现存问题定位

| 问题 | 位置（文件 · 函数 / 字段） | 现状 |
| --- | --- | --- |
| P0-1 高亮与空格选格分裂（地表） | `src/view/island-game.ts` `step`：`hoveredCell = this.router.mouseActive ? this.router.tryMouseCell() : null`；`src/view/world-indicators.ts` `WorldIndicators.update` 地表分支：`cell = hovered ?? facingCell(player, yaw)` | 高亮看 `mouseActive` |
| P0-1 同上（地表空格） | `src/view/interaction-router.ts` `use(fromKeyboard)`：`aimed = mouseCell !== null && inReach(playerCell, mouseCell) ? mouseCell : facingCell(...)` | 空格**不看** `mouseActive`，只要指针格在可达范围内就用指针格 |
| P0-1 同上（地洞） | 高亮：`world-indicators.ts` 地洞分支 `hovered = state.mouseActive ? state.hoveredCell : null`，否则 `pickCaveKeyboardTarget(..., null)`；空格：`interaction-router.ts` `useInCave(world, fromKeyboard)` 调 `pickCaveKeyboardTarget(world, playerCell, yaw, mouseCell)`（`src/view/cave-interaction.ts`），该函数**先**判断 `mouseCell` 是否可交互，可交互就直接返回指针格 | 同上 |
| 鼠标激活判定 | `interaction-router.ts` `onPointerMove` / `onPointerDown` 无条件 `mouseActiveState = true`，没有位移阈值；地表方向键不会把 `mouseActiveState` 置回 false（只有地洞方向键、`onCaveKeyboardMove`、`updateMouseReachAfterMove` 会） | 指针 1px 抖动即切鼠标 |
| 地洞键盘选格回退链 | `cave-interaction.ts` `pickCaveKeyboardTarget`：指针格可交互 → 朝向格可交互 → 脚下可交互 → 上下左右第一个可交互邻格 → 朝向格 | 键盘下可能自动选到非朝向的邻格，与「锁定正前方」不符 |
| P0-2 松手多走一格 | `interaction-router.ts` 地洞方向键 `onKeyDown`：`this.bufferedCaveDir = dir`；`onKeyUp` 只做 `pressedKeys.delete(code)`，**不清缓冲**；`island-game.ts` `stepCaveGridMove`：`caveMoveCooldownSec > 0`（成功移动后 0.18s，`BadCell` 后 0.08s）期间直接返回，冷却结束后 `consumeBufferedCaveDirection()` 优先于 `pressedKeys` | 冷却中轻点写入的缓冲在松手后仍会被执行 |
| P0-2 第一刀现状 | PR #56 `stepCaveGridMove`：`if (this.caveMoveCooldownSec > 0 \|\| this.router.isShiftHeld()) return ...`；`Shift` + 方向键走 `dispatchCaveSemanticAction("evade", dir)`，方向键不写缓冲 | 缓冲机制未变，松手多走问题仍在 |
| 3.2 滚轮 | `interaction-router.ts` `onWheel`：每个 wheel 事件切 1 格，无累计 | 触控板一次滑动连跳多格 |
| 3.2 数字键 | `interaction-router.ts` `onKeyDown`：`digit >= 1 && digit <= 9` → `selectSlot(digit - 1)`；`selectSlot`：`index = ((slot % count) + count) % count`，`count = world.hotbarSlots` | `items.json` `backpack: { baseSlots: 6, hotbarSlots: 6 }`，背包物品扩到 12 格后 `hotbarSlots` 仍为 6。`7`/`8`/`9` 经取模落到第 1/2/3 格 |
| 3.3 钓鱼 | `interaction-router.ts` `use`：`isBite` 时 `finishFish(true)`，`isFishing` 时直接 return；`island-game.ts` `step`：钓鱼中不移动；`src/sim/farming-actions.ts` `beginFishing` 抛竿时已扣体力 10、时间 30 分钟；`resolveFishing(hooked)` 只在 hooked 且背包满时拒绝给鱼 | 等待期间无法取消 |
| 3.4 过场 | `island-game.ts` `step`：`blocking \|\| !this.fx.isShadeIdle` 时每帧清 `pressedKeys` 与缓冲；但 `onKeyDown` 在 `!ui.isBlockingWorld` 时仍会把按住产生的 `repeat` keydown 重新加入 `pressedKeys`；`src/view/area-director.ts` `tickDoor` 进出建筑过场没有单独清输入 | 过场结束时若方向键仍按住，系统自动重复会把键重新写入，角色继续走 |
| 3.5 对话 Esc | `src/view/ui/ui-root.ts` `handleEscape`：`if (this.dialogue.isOpen) { this.advanceDialogue(); return true; }` | Esc 变成「下一句」；若因此读完商人对话，`onDialogueFinished` 会按 `openShopAfterDialogue` 打开商店 |
| 3.6 布局放置 | `interaction-router.ts` `confirmPlacement`：`result.ok` 后 `this.placementState = null`；进入布局时各入口（`onStartBuild` 等）已 `ui.modals.close()` | 放完一座即退出布局，玩家回到世界 |
| 输入平台 | `src/platform/platform-api.ts` `InputCallbacks`：`onKeyDown(code, repeat)`、`onKeyUp`、`onPointerMove`、`onPointerDown(x,y,button,shiftKey)`、`onPointerUp`、`onWheel(deltaY)`、`onResize`、`onBlur`；`web-platform.ts` 已把 `blur`、`visibilitychange=hidden`、`F1`、焦点进入调试面板/输入框转发为 `onBlur`；没有手柄接口，wheel 不传 `deltaMode` | 手柄需新增平台接口 |
| 平台边界 | `AGENTS.md`：`src/view/` 不直接访问 `window`/`document`/`localStorage` | 手柄轮询必须放在 `src/platform/` |
| HUD 铁律 | `AGENTS.md`：常驻数字只有天数、时刻、金币和体力；地表与室内不显示血条，进地洞后体力条旁显示 HP（PR #56 已改） | 本规格不新增常驻 HUD 元素 |
| 快捷栏角标 | `src/view/ui/hud-view.ts`：槽位 `keyHint: String(i + 1)` | 手柄下需换成 `LB/RB` 提示 |

---

## 1. P0-1 瞄准与高亮框统一（地表 + 地洞）

### 1.1 唯一选格函数

新增 `src/view/target-resolver.ts`（纯函数，便于单测）：

```ts
type AimSource = "facing" | "pointer";
type TargetArea = "surface" | "cave" | "interior";

interface ResolvedTarget {
  readonly cell: Cell;               // 唯一目标格
  readonly source: AimSource;
  readonly inReach: boolean;         // 目标格是否在可达范围
  readonly actionable: boolean;      // 该格当前是否有可执行动作
  readonly highlight: "none" | "warm" | "neutral" | "outOfReach";
  readonly label: string;            // 两字动词；农田常规操作为空串
}

function resolveTargetCell(world, area, playerCell, yaw, aim: AimState, pointerCell: Cell | null): ResolvedTarget
```

规则：
1. `aim.source === "pointer"` 且 `pointerCell !== null` → `cell = pointerCell`。
2. 否则 → `cell = facingCell(playerCell, yaw)`（地洞用 `caveFacingCell`）。
3. **高亮框与主动作（`Space` / 手柄 `A` / 左键）都只读这一个结果**，任何地方不得再自行读 `mouseCell` 或 `tryMouseCell()` 来决定动作目标。
4. 删除 `pickCaveKeyboardTarget` 的「脚下 → 邻格」自动回退；facing 模式只看朝向格。保留一条现有例外并让高亮同步：地表玩家脚下有贝壳、朝向格没有贝壳、且 `source === "facing"` 时，目标为脚下格（对应现有 `use` 中的 `shellAt(playerCell)` 分支）。
5. 左键点击世界：点击本身把 `aimSource` 置为 `"pointer"`（见 1.2），因此左键目标＝点击格，和原来一致。

### 1.2 输入模式状态机 `aimSource`

| 当前 | 事件 | 变为 | 说明 |
| --- | --- | --- | --- |
| 任意 | 指针移动累计位移 ≥ **4 CSS px**（从上次模式切换点算起，用欧氏距离） | `pointer` | 小于 4px 的抖动、触控板轻触不动不算 |
| 任意 | 指针按下（左/右键） | `pointer` | 点击位置即指针位置 |
| `pointer` | 方向键 / WASD 按下（非 repeat） | `facing` | 立即生效，同一帧刷新高亮 |
| `pointer` | 手柄左摇杆越过死区 0.22 或 D-Pad 按下 | `facing` | 同上 |
| `pointer` | 玩家移动后指针格离开可达范围 | 保持 `pointer` | 不再像现在 `updateMouseReachAfterMove` 那样悄悄切回；按 1.3 显示不可达样式，保证「看到什么就是什么」 |
| `pointer` | 指针离开画布、`blur`、过场（`clearInputState`） | `facing` | 指针位置视为无效 |
| 任意 | 打开/关闭弹窗、读档、进出洞 | `facing` | 初始状态为 `facing` |

### 1.3 可达范围与越界降级

- 可达范围沿用现有判定：地表 `inReach`（切比雪夫 ≤ 1）；地洞按各动作自己的距离规则（梯子曼哈顿 = 1，敲矿切比雪夫 ≤ 1，怪物曼哈顿 = 1 等），由 `describeCaveCellAction` / 地表 `describeCellAction` 给出 `actionable`。
- `pointer` 模式下指针格**不可达**：
  - 地表：切比雪夫距离 ≤ 6 且在地图内 → 高亮框显示现有不可达色 `#E08363`，无动词；距离 > 6 或地图外 → 不显示框。
  - 地洞：不显示框（沿用现有「不可交互不显示」）。
  - 此时按 `Space` / `A`：**不执行任何动作、不改朝向、不改体力时间**，只给一次第一刀的被阻挡反馈（轻微音 + 角色朝指针方向微晃 0.12s）。左键点不可达格：保持现状，只转向该格。
- `pointer` 模式下指针格可达但无可执行动作：地表显示中性框 `#FFF6E8`，按 `Space` 沿用现状（挥一下）；地洞不显示框。
- `facing` 模式下朝向格不可交互：按 `Space` 沿用现状反馈；不自动改选其他格。

### 1.4 标签规则（不变）

- 零常驻世界标签。
- 农田常规操作（锄地、播种、浇水、收获）只有暖黄 `#FFE57F` 高亮，无文字。
- 设施与交互（商人、门、出货箱、梯子、画门、碎片、矿石可敲、怪物等）只在靠近且可交互时显示两字动词。
- 本规格不新增任何世界文字。

---

## 2. P0-2 地洞松手多走一格 + 原地转向

### 2.1 地洞步进状态机（替换 `bufferedCaveDir`）

新增 `CaveStepController`（表现层，输入为语义 `move` 方向与时间，输出「本帧是否请求一步 / 哪个方向」）：

参数（锁定）：
- **DAS（按住多久开始连走）**：220ms。
- **ARR（连走间隔）**：**160ms / 格**。
- **点按最小步间隔**：80ms，只用于限制「松开后再次按下」造成的连发；**绝不缓存**松手后的移动。
- 被阻挡（`BadCell` 等失败移动）后的重试间隔沿用 80ms。

规则：
1. **首次按下立刻走**：方向从「无」变为某方向，且距上次步进 ≥ 80ms、当前不在步进动画锁定中 → 当帧请求一步。距上次步进 < 80ms 时，只在该方向**仍被按住**到 80ms 时走一步；若在此之前松开，则不走。
2. **按住连走**：该方向持续按住满 220ms 后，每 160ms 走一格。
3. **松手立即清空**：某方向 `keyup`、或手柄摇杆回到死区内、或 D-Pad 松开 → 立即清除该方向的待执行步进、DAS 计时与连走计时。保证松手后绝不多走一格。
4. **多方向**：以「最近按下且仍按住」的方向为准；松开当前方向时若还有其他方向按住，切到最近仍按住的方向，并视为一次新的首次按下（立即走一步）。
5. **不跨状态保留**：弹窗打开、过场、布局模式、`Shift` 按住期间，控制器整体复位（见 3.4）。
6. `Shift` 按住时方向键不触发普通移动，沿用 PR #56：方向键改为 `caveEvade` 方向，不进入步进控制器。
7. 删除 `bufferedCaveDir` / `consumeBufferedCaveDirection` / `clearBufferedCaveDirection`，调用处改为复位步进控制器。

### 2.2 原地转向（Turn-in-Place）

**锁定：双保险**

A. **显式原地转向**：`turnModifier`（`AltLeft`/`AltRight`，手柄 `LT`）按住期间，方向键 / 摇杆 / D-Pad 的方向输入只改变角色朝向（`playerNode.rotation.y = atan2(dx, dy)`），不调用 `caveMove`，不推进回合，不耗时耗体力，不写步进状态。松开 `turnModifier` 后，若方向仍按住，不自动开始移动，须重新按下方向才走（防止松 `Alt` 瞬间窜出去）。
   - 浏览器中 `Alt` 可能激活菜单栏：`web-platform.ts` 对 `AltLeft`/`AltRight` 调 `preventDefault()`。
   - 地表与室内：`turnModifier` + 方向同样只转向，方便不挪步换目标格。

B. **撞阻挡自动转向**：地洞中朝墙、矿石、封石、地图边缘、梯子或**怪物**所在格请求移动而 `caveMove` 失败时：
   - 角色朝向立即改为该方向；
   - 播放第一刀被阻挡反馈（微晃 0.12s + 低闷音）；
   - 不位移、不推进回合、不耗时耗体力；
   - 按住不放时每 300ms 最多重复一次微晃，不刷屏。
   - 随后可直接按 `Space`/`A` 敲击或推开，或 `Shift`/`RT`/`B` 脱困。

C. 高亮随转向立即刷新（`facing` 模式）。

---

## 3. P1 种田按住连做与高频别扭点

### 3.1 种田按住连做

**允许连做的动作（白名单）**：对农田 / 温室土格的锄地、播种、浇水、收获；温室室内种植格同样适用。
**禁止连做（黑名单，按住只执行第一次）**：对话、商人交易、开门 / 进出建筑、进出洞、爬梯、画门、睡觉、吃食物、放置洒水器 / 家具 / 建筑、拾取贝壳 / 漂流旧物 / 碎片、敲石、钓鱼抛竿与收竿、取消施工牌、打开背包等一切非农活动作。

键盘 / 手柄：
1. `primary`（`Space` / `A`）按下：立即执行一次（与现状一致）。
2. 按住满 **300ms** 后进入连做；之后每 **200ms** 对当前 `resolveTargetCell` 目标格执行一次。300ms 起始延迟保证普通单击不会误触发第二次。
3. 连做期间可以边走边按住，也可以原地转向（含 `Alt/LT` 原地转向）换目标格。
4. 每次尝试前判定目标格是否属于白名单动作且会产生变化；不属于或无变化（例如已浇水的格子）→ 本次跳过，不扣体力、不推进时间、不播失败提示。
5. 同一格在同一次按住中，若上一次已成功且状态未变，不重复执行。
6. 停止条件（立即停止连做，本次按住内不再恢复，须松开再按）：松开 `primary`；体力不足以支付下一次；所选种子用完；背包满导致收获失败；目标动作返回日终 / 晕倒；弹窗打开；过场开始；`blur`。停止时给**一次**现有轻提示（沿用 `showFailure` 对应文案），同一次按住内不重复。
7. 鼠标：按住左键并拖动经过可达农田格时，指针进入一个新的合法格即对该格执行一次；停留在同一格不重复；拖出可达范围或松开即停。鼠标拖动不使用 200ms 节拍，但同一格两次执行间隔不小于 120ms。
8. 连做每一次都是独立的正常农活命令，体力与时间消耗与单次相同。

### 3.2 快捷栏顺手化

- 滚轮 / 触控板：累计 `deltaY`（`deltaMode` 为行时 ×16，为页时 ×视口高，由平台换算成像素后传入）。`|acc| >= 60` 时切 1 格（向下 +1，向上 −1），清零累计并进入 **60ms** 短锁；短锁内的滚动量丢弃。停止滚动 **200ms** 后累计清零。
- 快捷栏范围 = 前 `hotbarSlots` 格。当前 `hotbarSlots = 6`，扩容背包到 12 格只增加后排背包格，快捷栏仍是前 6 格。
- 数字键：仅 `Digit1`–`Digit{hotbarSlots}`（当前 1–6）生效，直接选中对应格；`Digit7`–`Digit9`、`Digit0` 一律忽略，不回绕、不发声。
- `selectSlot` 的取模回绕只保留给滚轮与 `LB/RB` 的首尾循环；数字键路径改为越界直接返回。
- 手柄 `LB` 上一格、`RB` 下一格，首尾循环。

### 3.3 钓鱼随时取消

- 阶段 `Wait`（等待上钩）：按 `cancel`（`Esc` / 手柄 `B`）、任意移动输入（方向键 / WASD / 摇杆越死区 / D-Pad）、或右键 → 立即收竿，`resolveFishing(false)`，退出钓鱼态，恢复移动。
- 阶段 `Bite`（上钩提示中）：`Space` / `A` / 左键仍为收竿判定；`cancel` 或移动输入为放弃，按未钓到结算。
- 结算：抛竿时已扣的体力 10 与时间 30 分钟**不退还**（与现有未钓到一致）；取消不额外扣体力、不推进额外时间、不给鱼、不触发其他状态。
- 用移动输入取消时，该次方向输入只负责取消，不同帧起步；方向仍按住则在取消后的下一帧正常移动。
- 取消后 150ms 内忽略 `primary`，防止收竿键被当成新的抛竿。

### 3.4 过场防连穿：统一 `clearInputState()`

- 新增唯一入口 `clearInputState(reason)`，清空：`pressedKeys`、步进控制器的方向 / DAS / ARR / 待执行步、连做状态与计时、蓄力按住态（第二刀预留）、滚轮累计、指针按下态。`aimSource` 置 `"facing"`。
- 同时置 **释放锁**：调用 `clearInputState` 时仍按住的移动键、`primary`、`cancel`/`B`、`evade`、`turnModifier` 等按键，在其真正松开前一律忽略（包括系统 `repeat` keydown 与手柄仍偏转的摇杆 / 按住的按键）。摇杆须先回到死区内才解锁。
- 调用点：进出主屋 / 帐篷 / 建筑过场（`tickDoor` 开始过场时）、进洞、出洞、第 1↔2 层梯子、穿白泥画门、晕倒过渡、睡觉醒来、读档、欢迎页进入游戏、弹窗关闭 / 退出钓鱼（防 `B` 副键误触脱困）、`blur`、手柄断开。
- 修复 3.4 根因：`onKeyDown` 在过场（`!fx.isShadeIdle`）期间不得把 `repeat` 或新按下写入 `pressedKeys`，或写入后仍受释放锁约束。

### 3.5 按键语义全局统一

| 场景 | `confirm`（`Space` / `Enter` / `A`） | `cancel`（`Esc` / `B`） |
| --- | --- | --- |
| 对话 | 下一句；最后一句结束对话 | **直接收起整段对话**，不再推进，绝不顺带打开商店 |
| 欢迎页 | 确认当前焦点按钮 | 若在「新游戏」二次确认中，取消该确认；否则无效果 |
| 背包、出货箱、商店 / 制造、遗物 `Lore` | 确认 / 拿起 / 放下当前焦点项 | 若处于拿起态，先取消拿起；否则关闭弹窗 |
| 白泥画门选点 | 穿过当前焦点门 | 关闭选点，不穿门 |
| 布局模式 | 放置 | 退出布局 |
| 钓鱼 | 见 3.3 | 见 3.3 |

对话 `Esc` / `B` 细则（制作人拍板锁定）：
- 收起对话时，若是商人对话：照常 `completeMerchantTalk(id)`（已读进度不丢），但**强制 `openShopAfterDialogue = false`**，**绝不打开商店**。想进店需再次与商人交谈。
- 若是自动情境对话：`completeAutoDialogue(id)`，并且本次收起后不立刻弹出队列中的下一条自动对话（下一条留到下次满足条件时）。
- 对话最后一句用 `confirm` 正常结束时，原有「谈完进店」行为不变。
- 对话中点击对话框或「继续」按钮仍为下一句。
- 收起后 200ms 内忽略 `primary`/`confirm`，并执行 `clearInputState` 释放锁。

### 3.6 建筑布局连续放置

- 仅对「从商店下单放置建筑」的布局（`intent: "order"` 且 `relocateId === null`）生效：放置成功后**保持布局模式**，继续用同一建筑类型选格。
- 退出条件：`右键` / `Esc` / 手柄 `B`；或该建筑已无法继续下单（金币不足、达到数量上限、唯一建筑已存在）→ 自动退出并给一次现有失败提示。
- 搬迁、住宅升级、编辑模式下的放置保持现状：完成后退出（这些是单次操作）。
- 放置失败：留在布局模式，显示现有失败提示。
- 底部极简操作条（一行，仅布局模式显示，不属于世界标签）：
  - 键鼠：`左键 放置 · 右键/Esc 退出`
  - 手柄：`A 放置 · B 退出`
  - 随 `activeInputDevice` 切换。
- 退出后回到世界，不自动重开商店（与现状一致；现状是进入布局时已关闭商店）。

---

## 4. 全局语义输入层 + Canvas UI 焦点导航 + 手柄

### 4.1 语义输入层

平台层（`src/platform/`）负责采集原始输入（含 Gamepad API 轮询与活跃设备识别），新增语义层（`src/view/input/semantic-input.ts`）把原始输入翻译成语义动作，路由与 UI 只消费语义动作。

语义动作：

| 动作 | 类型 | 用途 |
| --- | --- | --- |
| `move(vec2)` | 连续向量，格方向取主轴 | 地表移动、地洞步进、UI 焦点移动、布局光标 |
| `primary` | press / release / held | 世界主动作、连做、第二刀蓄力的按下与松开 |
| `charge` | press / release / holdMs | 第二刀蓄力拍飞预留；本刀只产出事件，不接玩法。默认与 `primary` 同一物理键 |
| `evade` | press | 地洞 `caveEvade` |
| `turnModifier` | held | 原地转向 |
| `prevSlot` / `nextSlot` | press | 快捷栏 |
| `bag` | press | 背包 |
| `build` | press | 预留：当前没有独立建造键（建造从商店进入），本刀不绑定新键 |
| `confirm` | press | UI 确认 / 对话推进 |
| `cancel` | press | UI 关闭 / 取消 / 钓鱼取消 |
| `quickTransfer` | press | UI 快捷转移（替代 Shift+点击） |

键位对照表（手柄按 W3C Standard Gamepad 映射，Xbox / PlayStation / Switch Pro 通用）：

| 语义 | 键盘 | 鼠标 | 手柄（标准索引） |
| --- | --- | --- | --- |
| `move` | WASD / 方向键 | — | 左摇杆（轴 0/1，径向死区 **0.22**）/ D-Pad（12–15） |
| `primary` | `Space` | 左键 | `A`（0，下键） |
| `charge` | 按住 `Space` | 按住左键 | 按住 `A` |
| `evade`（仅地洞） | `ShiftLeft` / `ShiftRight` | — | 主键 `RT`（7）；副键 `B`（1，仅地洞内无弹窗、非钓鱼、非布局且通过释放锁校验时生效） |
| `turnModifier` | `AltLeft` / `AltRight` | — | `LT`（6） |
| `prevSlot` / `nextSlot` | — / 滚轮 | 滚轮；点击槽位 | `LB`（4）/ `RB`（5） |
| `bag` | `I` | 点击背包按钮 | `Y`（3，上键） |
| `confirm` | `Space` / `Enter` | 左键点 UI | `A`（0） |
| `cancel` | `Esc` | 右键（布局 / 弹窗） | `B`（1，右键） |
| `quickTransfer` | `Shift` + 左键（背包内，沿用） | 同左 | `X`（2，左键） |
| 数字选槽 | `1`–`6` | 点击槽位 | — |

说明（含制作人拍板 1）：
- 世界中 `Space` = `primary`；弹窗 / 对话中 `Space` = `confirm`。`Enter` 只在 UI 中作为 `confirm`，世界中保持现状（无世界动作）。
- `Shift` 在背包打开时仍只作点击修饰键（速移），世界输入被屏蔽，不冲突。
- **手柄地洞脱困**：主键锁定 **`RT`**（索引 7，HUD / 提示角标如显示则统一用 `RT`），同时**地洞内无弹窗、非钓鱼、非布局状态下 `B`（索引 1）也可作为脱困副键**；关闭弹窗、收起对话或退出钓鱼时必须触发 `clearInputState` 释放锁，确保 `B` 必须松开再按才生效，绝不误触。地表 / 室内无弹窗非钓鱼非布局时按 `B` 无效果。
- 右摇杆、L3/R3、Start、Select 本刀不绑定玩法；Start 预留为暂停（本刀不实现）。
- 手柄 `A`/`B` 指标准映射的物理位置（下 / 右），Switch 上标签相反时仍按位置工作。

最近活跃设备（由 `src/platform/` 管理并通过 `PlatformApi` 暴露，带 250ms 防抖）：
- `activeInputDevice: "kbm" | "gamepad"`，默认 `"kbm"`。
- 任意键盘按下、鼠标移动 ≥ 4px、鼠标按键、滚轮 → `"kbm"`。
- 任意手柄按键按下、扳机 > 0.3、摇杆越过 0.22 → `"gamepad"`。
- 切换后 **250ms** 内忽略另一设备的输入用于设备判定（输入本身仍生效），防止手柄摇杆漂移或鼠标微动造成角标闪烁。
- 手柄断开：立即清空该手柄全部输入并触发释放锁，`activeInputDevice` 回到 `"kbm"`。

### 4.2 Canvas UI 统一焦点导航

覆盖 `ui-root` 下全部 7 类界面：欢迎页、背包、出货箱双面板、商店 / 制造、白泥画门选点、对话、遗物 `ModalKind.Lore`。

通用规则：
1. 弹窗打开时，焦点落在默认项（欢迎页：有存档→「继续」，否则「开始」；背包：当前选中快捷槽；出货箱：背包第一格；商店：第一件商品；画门：第一扇目标门；`Lore`：关闭按钮；对话：继续按钮）。
2. `move` 主轴方向移动暖黄色（`#FFE57F`）手作描边焦点框；到边缘停住，不回绕（网格内）。
3. 摇杆 / 方向键按住重复：首次立即移动一格，按住 350ms 后每 120ms 一格。
4. 鼠标 hover 到某项即把焦点移到该项；点击仍直接执行。键鼠与手柄共用同一焦点状态。
5. `confirm` 执行焦点项；`cancel` 见 3.5。
6. 弹窗打开期间世界输入全部屏蔽（沿用 `isBlockingWorld`）。

各弹窗跨区：
- **背包**：快捷栏行 ↔ 背包后排（扩容后）上下互通；右侧背包扩容槽、整理按钮、关闭按钮为独立焦点；左右到边界停住。
- **出货箱双面板**：背包与出货箱 12 格之间，在边缘继续向对方方向按时跨盘，落在同一列最近的格；底部「一键放入可售物」与顶部关闭按钮可达。
- **商店 / 制造**：所有可交互行（交易 / 建造 / 购买 / 出售）与关闭按钮按空间方位上下左右跳转，焦点移出可视区时自动滚动列表。
- **欢迎页**：上下在按钮间移动；二次确认中上下 / 左右在「确认 / 返回」间移动。

物品移动（替代拖拽）：
1. 焦点在有物品的格子上按 `confirm` → 进入**拿起**态：原格虚线描边，物品图标跟随焦点框移动。
2. 方向移动焦点到目标格，再按 `confirm` → 放下；目标有物品则交换；目标为同类可堆叠则合并。调用现有 `onMoveSlot` 等回调，不新增模拟规则。
3. 拿起态按 `cancel` → 放回原格，留在弹窗内；非拿起态按 `cancel` → 关闭弹窗。
4. `quickTransfer`（手柄 `X`，鼠标 `Shift`+点击沿用）：背包格 → 出货箱打开时存入出货箱；出货箱格 → 取回背包；背包内非快捷栏格 ↔ 快捷栏快速互换（沿用现有速移语义）。
5. 右键单件移动等现有鼠标操作全部保留。

Tooltip：
- 改为**焦点驱动**：焦点落在物品格 / 商品上即显示该物品 Tooltip；焦点离开或落在空格上即隐藏。
- 位置固定在面板旁的安全位（不跟随指针），避免遮挡格子；鼠标 hover 同步焦点，因此键鼠下表现与原先接近，只是位置固定。
- 拿起态显示被拿起物品的 Tooltip。

白泥画门选点：
- 无字小图。已发现 2 扇门时直接穿到另一扇（不开面板），沿用现有规则；3 扇以上打开面板。
- 面板内焦点在目标门缩略图之间左右移动；多于一行时按缩略图在面板中的空间方位上下跳转。
- 当前焦点门用暖黄焦点圈（比 hover 描边粗一档）；`confirm` 穿过，`cancel` 关闭。

### 4.3 建筑布局模式网格光标

- 进入布局模式时生成网格光标，初始位于鼠标指针格；若 `aimSource === "facing"` 或指针无效，则位于玩家朝向格。
- 键盘方向键 / 手柄摇杆 / D-Pad 逐格移动光标：首次立即一格，按住 220ms 后每 120ms 一格。
- 光标限制在当前可布局地图边界内；相机若未覆盖光标，布局相机平移使光标保持在视野内。
- 鼠标移动 ≥ 4px 时光标跟随鼠标；再用方向键则光标从当前格继续逐格移动。
- 预览颜色（可放暖黄 / 绿、不可放红）与鼠标完全一致，调用同一合法性判定。
- `A` / `Space` / `Enter` / 左键放置；`B` / `Esc` / 右键退出。连续放置见 3.6。
- 编辑模式（选择要搬迁 / 拆除的建筑）同样可用网格光标选中建筑。

### 4.4 HUD 输入提示角标

- 不新增常驻 HUD 元素；只改现有位置上的提示文字 / 图标：
  - 快捷栏槽位角标：键鼠显示 `1`–`6`；手柄下槽位角标隐藏数字，在快捷栏两端显示 `LB` / `RB` 小角标。
  - 背包按钮：键鼠 `I`，手柄 `Y`。
  - 钓鱼横幅现有 `keyHint`：键鼠 `空格`，手柄 `A`；等待阶段附取消提示（键鼠 `Esc`，手柄 `B`），仅在钓鱼横幅内显示。
  - 布局底部操作条：键鼠 `左键 放置 · 右键/Esc 退出`，手柄 `A 放置 · B 退出`。
  - 对话继续按钮旁键帽：键鼠 `空格`，手柄 `A`。
- 地洞 `evade` 不新增常驻提示（如需提示角标则主键显示 `RT`）。
- 严守：零常驻世界标签；地表 4 项 HUD；地洞滑出 HP 条。

---

## 5. 边界情况

1. **键鼠与手柄同时接入**：两者输入都生效；`activeInputDevice` 只影响提示显示，按 4.1 防抖。
2. **手柄中途断开 / 重连**：断开时清空手柄输入并加释放锁，避免角色卡住一直走；重连后需摇杆回中、按键松开才接受输入。
3. **浏览器失焦 `blur` / `visibilitychange` / 焦点进入调试面板**：调用 `clearInputState()`，并加释放锁。
4. **触控板高速滚动**：累计阈值 + 60ms 短锁，一次快速滑动最多按累计量每 60 切 1 格，不会一跳到底。
5. **洞内 0 体力**：移动、推开、`Shift`/`RT`/`B` 脱困、画门、爬梯、原地转向均可用；连按时步进节奏不变。
6. **对话中快速连按**：`confirm` 连按可以逐句推进；`cancel` 一次即收起，收起后 200ms 内忽略 `primary`/`confirm`，并走 `clearInputState` 释放锁。
7. **布局模式光标移出视野**：按 4.3 跟随或夹取，不越界。
8. **按住 `Alt` 时打开弹窗**：弹窗打开即复位；关闭后须松开 `Alt` 再按才生效。
9. **macOS `Alt` = Option**：同样作为 `turnModifier`，并 `preventDefault`。
10. **`Shift` + 方向脱困与步进**：`Shift` 按住期间步进控制器暂停并清空；松开 `Shift` 后方向仍按住，不自动续走，需重新按下（与 `Alt` 规则一致）。
11. **过场中按住 `Space` 连做**：过场开始清连做，释放锁直到 `Space` 松开。
12. **指针停在画布外**：`aimSource` 回 `facing`。
13. **触屏**：本刀不专门设计触屏，指针事件按鼠标处理。
14. **第二刀切换实时移动**：步进控制器只服务回合制地洞；第二刀改为实时移动时，`move` 向量直接驱动，DAS/ARR 不再生效，`evade`、`turnModifier`、`charge` 的物理键位不变。

---

## 6. 验收清单

### 6.1 人工验收（浏览器实测，键鼠 + 至少一只标准手柄）

1. 鼠标停在远处可达农田格，用方向键走到别处：高亮立即回到朝向格，按 `Space` 作用在朝向格。地表、地洞各测 10 次，0 次错位。
2. 移动鼠标 ≥ 4px 后，高亮跟指针；指针在可达范围外时地表显示陶土色框，按 `Space` 不动作、只微晃。
3. 指针 1–3px 抖动不切换到指针模式。
4. 地洞中在步进冷却内轻点方向键并松开：不多走。快速连点同一方向：每次点按最多一步。
5. 按住方向键：立即一步，220ms 后以约 160ms/格连走；松手即停。
6. 朝身旁怪物按方向：不位移、不推回合，转向怪物并微晃；接着 `Space` 推开 / 敲击命中该怪。
7. `Alt` + 方向只转向；`Shift` / `RT` / `B` 脱困四种情形与 PR #56 一致，且弹窗/钓鱼按 `B` 退出后不误触发脱困。
8. 按住 `Space` 锄一排地：约 0.2s/格；体力不足时停并提示一次。按住 `Space` 对商人、门不连发。
9. 触控板轻扫滚轮只切 1 格；数字 `7`/`8`/`9`/`0` 无反应。
10. 钓鱼等待中按 `Esc`、方向键、`B` 均收竿。
11. 按住方向走进屋门，过场结束后不自动走回门口；地洞梯子、画门、晕倒同理。
12. 对话中 `Esc` / `B` 收起对话且不打开商店。
13. 连续放置两座以上建筑不退出布局；右键 / `Esc` / `B` 退出；底部提示随设备切换。
14. 仅用手柄：移动、主动作、脱困、原地转向、切快捷栏、开背包、全部弹窗焦点导航、背包拿起放下、出货箱跨盘、画门选点、布局光标放置。
15. 手柄断开不卡跑；拔插后提示切回键鼠。
16. 回归：5 种怪、4 扇画门、鬼打墙、推开 / 脱困、HP 条、旧档读取均正常。

### 6.2 Vitest 单元测试点

- `resolveTargetCell`：`facing`/`pointer` 两种来源；指针不可达；地洞不再回退邻格；脚下贝壳例外；高亮与动作同源。
- `aimSource` 状态机：4px 阈值、方向键 / 摇杆切回、指针离开画布、过场复位。
- `CaveStepController`：首按即走；冷却内点按并松开不产生步；80ms 防连发；220ms DAS；160ms ARR；松手清空；多方向最近优先；`Shift`/`Alt` 按住暂停。
- 原地转向：`turnModifier` + 方向不调用 `caveMove`；阻挡失败转向且回合数不变。
- 连做：300ms 起始延迟、200ms 节拍、白名单 / 黑名单、无变化跳过、体力不足 / 种子用尽 / 背包满停止且只提示一次。
- 滚轮累计：阈值 60、短锁 60ms、200ms 清零、`deltaMode` 换算。
- 数字键：1–6 选槽，7–0 忽略；`hotbarSlots` 为 6。
- 钓鱼取消：`Wait`/`Bite` 两阶段；不退还体力时间；不给鱼；取消后 150ms 屏蔽 `primary`。
- `clearInputState`：各过场调用；释放锁吞掉 `repeat` keydown 与未回中摇杆。
- 对话 `cancel`：收起、`completeMerchantTalk` 被调用、不开商店；自动对话不连播下一条。
- 布局连续放置：成功后仍在布局；不可再下单时退出；搬迁 / 升级仍单次退出。
- 语义映射：键盘、鼠标、标准手柄索引到语义动作；死区 0.22；手柄 `RT` 主键 + `B` 副键释放锁防误触。
- 设备检测：切换与 250ms 防抖；断开清空。
- UI 焦点：各弹窗默认焦点、边缘停住、跨区、按住重复节拍；拿起 / 放下 / 交换 / 取消拿起；`quickTransfer`；Tooltip 随焦点。
- 布局光标：逐格移动、边界夹取、鼠标接管、放置与退出。

---

## 7. 本刀不做

- 不改回合制主循环、怪物行为、数值、存档版本。
- 不实现第二刀实时动作与蓄力结算，只预留 `charge` 按住 / 松开事件。
- 不做按键自定义 / 重映射界面，不做触屏专门操作。
- 不新增常驻 HUD 与世界标签。
