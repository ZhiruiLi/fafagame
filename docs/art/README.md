# 美术规范与资产清单

本目录用于指导外部美术/资产生成 AI（3D 建模、2D 图标、UI 皮肤、音效）生产符合 `fafagame`（Godot 4.4.1）要求的正式资产，逐步替换当前代码里的基础几何体（`game/View/Props.cs`）与程序画线图标（`game/View/UI/UiIcon.cs`）。

## 文档索引

- [`asset-specification.md`](./asset-specification.md)：**资产生产规范**。定义统一的「手作粘土微缩岛屿」视觉基调、调色板、正交相机与 `1m` 网格尺度、`.glb` 坐标系/原点/面数/挂点标准、`256×256` 图标与九宫格 UI 规格、目录结构与命名规则，以及生成禁忌项。
- [`asset-manifest.md`](./asset-manifest.md)：**资产需求总清单**。按 `P0`（当前已上线闭环急需替换）、`P1`（近期对话/黑板任务系统与砍树开拓计划）、`P2`（中期灌溉/畜牧/地洞预留）分批列出每项资产的文件名、路径、技术参数与详细视觉文字描述。

## Git LFS 须知

仓库根目录 `.gitattributes` 已将 `.glb`、`.png`、`.webp`、`.ogg`、`.wav`、`.ttf` 等二进制资产纳入 **Git LFS** 管理：

1. 首次提交二进制资产前，确保本机已安装 Git LFS 并执行过一次 `git lfs install`。
2. 正式资产统一放入 `game/Assets/` 对应子目录；提交后可用 `git lfs ls-files` 确认文件以 LFS 指针入库，而非直接塞进普通 Git 对象库。
3. 单文件仍受提交前检查（`tools/scripts/pre-commit.mjs`）的 `10 MB` 上限约束，请遵守规范中的面数与贴图尺寸预算。
