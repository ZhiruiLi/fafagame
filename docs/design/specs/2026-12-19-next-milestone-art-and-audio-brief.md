# 地洞东扩 24×14、首批新怪、崂山白泥画门与鬼打墙 — 正式美术与音频规格

- **状态**：已批准正式配套规格（2026-12-19）
- **基准提交**：`ZhiruiLi/fafagame` `master@dfa35de45c74932b8d7021d684a196014ad9d538`
- **上位玩法规格**：`docs/design/specs/2026-12-19-next-milestone-design.md`
- **风格延续**：`docs/design/specs/2026-12-18-cave-mvp-art-and-audio-brief.md`、`docs/design/specs/2026-12-18-cave-layer2-art-and-audio-brief.md`

---

## 1. 扩区外圈岩面、照明与旧东墙开口衔接

1. **外圈岩面**：沿用 `src/view/cave-area-adapter.ts` 的 `CaveOuterRockShroud` 与 `CaveVoidPlate`，由 `layer.width`（24）和 `layer.height`（14）自动推导平面尺寸、`uHalfInner` 与镜头夹取；不补 6m 顶点色岩裙，不改 `CAVE_SKIRT_SIZE = 24`。
2. **旧东墙开口**：第 1 层 `(15, 5)`、`(15, 8)` 与第 2 层 `(15, 7)` 沿用本层 `floorA`/`floorB` 按 `(x + y) % 2` 连续铺设；两侧墙与东扩区墙同色同高（1.35m）。
3. **东扩区照明**：只补本层已有类型和颜色的点缀光（第 1 层发光菌 `#9FD3C7`、第 2 层窑底炭火余烬 `#E88C4F`），不新增光源颜色。

---

## 2. 三只新怪与地上小泥球（3D 程序化粘土）

通用约束：`MeshStandardMaterial`（`roughness 0.88–0.95`、`metalness 0`），脚底软影 `#1C1412`（`opacity 0.42`），**所有新怪平整无五官、不画眼睛**，零血条、零文字。

- **团不拢的（`unrounded`，第 1 层东扩区）**：
  - 疙疙瘩瘩的大泥团：主体 `#9C6B4E`，表面半嵌入小泥球 `#A8785A`（size 0 直径 ≈ 0.62m / 3 颗鼓包；size 1 直径 ≈ 0.78m / 6 颗鼓包；size 2 直径 ≈ 0.94m / 10 颗鼓包）。
  - 待机缓慢呼吸，size 2 滚动一顿一顿；吸收小泥球时身体鼓一下；受击缩体并掉泥球；击倒软塌散开。
- **补墙的（`wall_patcher`，第 2 层东扩区）**：
  - 矮胖无脖泥人（高 ≈ 0.80m，宽 ≈ 0.62m），身体 `#A88470`、头 `#B08E7A`、扁平大掌 `#B6967F`、脚 `#8E705F`。
  - 贴墙行走时靠墙手掌上下抹动；走过的墙面朝向通道立面轻微向 `#87604F` 靠拢、略微平整（跨日恢复）；推开前转身双掌平推。
- **排队的（`queuer`，第 2 层东扩区，4 只一组）**：
  - 一排 4 个完全一样的小泥人（高 ≈ 0.52m），头 `#B89A86`、躯干 `#AD8D79`、臂 `#B49581`、腿 `#9C7D6B`，双臂垂侧、不歪头。
  - 整组同帧起步、同帧落脚、同帧转身（零随机相位偏移）。
- **地上小泥球**：
  - 用 3D 粘土小球实现（`SphereGeometry(0.075, 14, 10)`，`scale(1.0, 0.88, 1.0)`，`#9A6A4C`），不入库 `decal-mud-ball-a/b.png`。

---

## 3. 崂山白泥画门

- **墙面贴花**：4 张 256×344 RGBA（`decal-painted-door-c1-hidden/discovered.png`、`c2-hidden/discovered.png`），贴在北墙朝南立面 `+0.006m` 处（`PlaneGeometry(1.0, 1.34375)`，底边 `Y = 0`），透明 `depthWrite: false` + `polygonOffset`。未发现态按交付资产原样接入，不调亮、不改图。
- **过渡**：首次站上门前格时 `0.9s` smoothstep 交叉淡入，由 `hidden` 过渡到 `discovered`；不加动态点光源。
- **高亮框与「进入」位置（制作人锁定）**：
  - 暖黄高亮框 `#FFE57F` **贴在画门墙朝南立面围住拱门**（不贴在墙底地面）。
  - 「进入」动词徽章放在**门前格上方、墙南侧**，避免被墙底或玩家挡住。
- **选点弹窗（制作人锁定）**：
  - 4 张 256×256 无字小图（`ui-painted-door-thumb-c1-entry/east.png`、`c2-entry/east.png`）。
  - 已发现 ≥ 3 扇时弹出，**不列出当前所在门**；**无地名无说明**；缩略图显示尺寸 **96–112px**；选中态暖黄边框 `#FFE57F`。

---

## 4. 鬼打墙（第 1 层东扩区环路）

- **指痕两档**：`decal-ghost-wall-fingerprints-faint.png`（原样接入，不调亮）与 `decal-ghost-wall-fingerprints-clear.png`，贴在环路旁墙顶面 `Y = 1.356` 沿环路方向对齐；生效时 `0.6s` 交叉淡入至 `clear`，解除时 `0.4s` 回到 `faint`。
- **岔口视觉抹平**：生效时环路 14 格与 13 个出口格地面向 `#765C4E` 靠拢，出口两侧墙角向 `#8E6A5C` 靠拢；**地上小泥球与团不拢的保持可见**。
- **无音效**：鬼打墙全程不做任何声音。

---

## 5. 入库资产清单（全部 17 项，Git LFS）

> 明确排除：`ref-concept-next-milestone-monsters.png` 与 `decal-mud-ball-a/b.png` 不入库。

| 入库路径（Git LFS） | 规格 | 用途 / `SfxId` 建议 |
| --- | --- | --- |
| `public/assets/textures/cave/decal-painted-door-c1-hidden.png` | 256×344 RGBA | 第 1 层画门 未发现态 |
| `public/assets/textures/cave/decal-painted-door-c1-discovered.png` | 256×344 RGBA | 第 1 层画门 已发现态 |
| `public/assets/textures/cave/decal-painted-door-c2-hidden.png` | 256×344 RGBA | 第 2 层画门 未发现态 |
| `public/assets/textures/cave/decal-painted-door-c2-discovered.png` | 256×344 RGBA | 第 2 层画门 已发现态 |
| `public/assets/textures/cave/decal-ghost-wall-fingerprints-faint.png` | 256×256 RGBA | 鬼打墙指痕 很浅 |
| `public/assets/textures/cave/decal-ghost-wall-fingerprints-clear.png` | 256×256 RGBA | 鬼打墙指痕 更清楚 |
| `public/assets/ui/painted-doors/ui-painted-door-thumb-c1-entry.png` | 256×256 RGBA | 选点小图：第 1 层入口 |
| `public/assets/ui/painted-doors/ui-painted-door-thumb-c1-east.png` | 256×256 RGBA | 选点小图：第 1 层东扩 |
| `public/assets/ui/painted-doors/ui-painted-door-thumb-c2-entry.png` | 256×256 RGBA | 选点小图：第 2 层入口 |
| `public/assets/ui/painted-doors/ui-painted-door-thumb-c2-east.png` | 256×256 RGBA | 选点小图：第 2 层东扩 |
| `public/assets/audio/sfx/sfx-painted-door-reveal.ogg` | 1ch 44.1kHz Vorbis | `paintedDoorReveal`（gain 0.55，无抖动） |
| `public/assets/audio/sfx/sfx-painted-door-pass.ogg` | 1ch 44.1kHz Vorbis | `paintedDoorPass`（gain 0.70） |
| `public/assets/audio/sfx/sfx-unrounded-absorb.ogg` | 1ch 44.1kHz Vorbis | `unroundedAbsorb`（gain 0.70，抖动 0.05） |
| `public/assets/audio/sfx/sfx-unrounded-drop.ogg` | 1ch 44.1kHz Vorbis | `unroundedDrop`（gain 0.75，抖动 0.05） |
| `public/assets/audio/sfx/sfx-wall-patcher-smear.ogg` | 1ch 44.1kHz Vorbis | `wallPatcherSmear`（gain 0.50，冷却 600ms） |
| `public/assets/audio/sfx/sfx-wall-patcher-push.ogg` | 1ch 44.1kHz Vorbis | `wallPatcherPush`（gain 0.75） |
| `public/assets/audio/sfx/sfx-queuer-step.ogg` | 1ch 44.1kHz Vorbis | `queuerStep`（gain 0.65，整组只播一次） |
