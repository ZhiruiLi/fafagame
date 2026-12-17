# 美术规范与资产清单

本目录用于指导外部美术/资产生成 AI（3D 建模、2D 图标、UI 皮肤、音效）生产符合 `fafagame`（Web / Three.js + TypeScript）要求的正式资产。P0 已经入库至 `public/assets/` 并接入 `src/view/asset-cache.ts`、`src/view/props.ts`、`src/view/ui/ui-icon.ts` 与 `src/view/ui/ui-theme.ts`。后续批次只补清单里仍标为待生产的项。

## 文档索引

- [`asset-specification.md`](./asset-specification.md)：**资产生产规范**。定义统一的「手作粘土微缩岛屿」视觉基调、调色板、正交相机与 `1m` 网格尺度、`.glb` 坐标系/原点/面数/挂点标准、`256×256` 图标与九宫格 UI 规格、目录结构与 `kebab-case` 命名规则，以及生成禁忌项。
- [`asset-manifest.md`](./asset-manifest.md)：**资产需求总清单**。P0、P3、P4 已交付。季节作物、升级工具、洒水器、池塘、出货箱和帐篷已接入；多栋建筑、工地和动物模型的接入条件见「交付状态」。P1、P2 仍是计划，暂不生产。

## Git LFS 须知

仓库根目录 `.gitattributes` 已将 `.glb`、`.png`、`.webp`、`.ogg`、`.wav`、`.ttf` 等二进制资产纳入 **Git LFS** 管理：

1. 首次提交二进制资产前，确保本机已安装 Git LFS 并执行过一次 `git lfs install`。
2. 正式资产统一放入 `public/assets/` 对应子目录（全小写 `kebab-case`）；提交后可用 `git lfs ls-files` 确认文件以 LFS 指针入库，而非直接塞进普通 Git 对象库。
3. 单文件仍受提交前检查（`scripts/pre-commit.mjs`）的 `10 MB` 上限约束，请遵守规范中的面数与贴图尺寸预算。
