# 星露谷式种植与养殖 Implementation Plan

**Goal:** 把季节、作物表、工具等级、洒水器、温室、池塘、鸡舍、牛棚和出货箱接进现有 Web 模拟，数值与 `docs/design/specs/2026-12-16-stardew-farm-and-livestock-design.md` 一致。

**Architecture:** 纯规则在 `src/sim/farm-rules.ts`。`SimWorld` 负责地图、清晨结算、商店和存档版本 5。`src/view` 用现有粘土方块画出新设施，正式模型仍记在资产清单里。

**Tech Stack:** TypeScript、Vitest、Vite。

## 约束

- 第 1 天仍是星期日。沙芋仍是 4 夜成熟。
- 地图保持 20×16。
- 洒水器售价是占位，规格里写明了。
- 检查命令是 `npm run check`。
