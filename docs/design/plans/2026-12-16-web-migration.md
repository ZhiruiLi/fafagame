# Web 技术栈迁移计划（TypeScript + Vite + Three.js）

## 1. 目标与范围

将 `fafagame` 从 Godot 4.4.1 + C# 迁移到 **Web（TypeScript + Vite + Three.js + 纯 Canvas 2D UI）**，完整保留当前已批准规格中的全部玩法与视觉表现：

- `docs/design/specs/2026-12-16-island-farm-slice-design.md`
- `docs/design/specs/2026-12-16-dialogue-quest-blackboard-design.md`
- `docs/design/specs/2026-12-16-opening-pacing-and-tent-design.md`

不提前实现仍处于 `STATUS: discussion` 状态的讨论稿内容。同时建立 **Web 规范命名（kebab-case 目录与文件、camelCase/PascalCase 代码）**、**严格 TypeScript 与 ESLint 静态检查（禁用 `any`）** 以及 **跨运行时平台抽象（便于后续对接微信小游戏与 App 包装）**。

## 2. 目录与文件映射

| 原 Godot / C# 路径                     | 新 Web / TypeScript 路径                          | 说明                                                                                   |
| -------------------------------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `game/Sim/*.cs`                        | `src/sim/*.ts`                                    | 纯 TypeScript 模拟层（零 DOM/Three/Node 依赖），通过 `SaveStorage` 接口解耦存档读写    |
| `game/Content/*.json`                  | `src/content/*.json` + `src/content/index.ts`     | 保留 JSON 结构，提供运行时类型守卫校验与强类型加载器                                   |
| `game/Assets/**`                       | `public/assets/**`                                | 通过 `git mv` 重命名为小写 `kebab-case`，移除 `.import` 文件，保持 Git LFS 追踪        |
| —                                      | `src/platform/platform-api.ts`, `web-platform.ts` | 隔离存储、资源加载、视口/输入与启动参数                                                |
| `game/View/*.cs`, `*.gdshader`         | `src/view/*.ts`                                   | Three.js 场景、正交相机、粘土/海水 GLSL 着色器、圆与 AABB 碰撞求解、角色骨骼挂点与动画 |
| `game/View/UI/*.cs`                    | `src/view/ui/*.ts`                                | 基于离屏 Canvas 2D + Three.js HUD 正交面片的纯绘制 UI（零 DOM 依赖）                   |
| `game/Debug/DebugBootstrap.cs`         | `src/debug/debug-panel.ts`                        | 独立的 `F1` 调试面板，仅经 `world.debug` 操作状态                                      |
| `tests/Fafagame.Sim.Tests/*.cs`        | `tests/*.test.ts`                                 | 全部模拟单元测试与边界补充，使用 `vitest` 运行                                         |
| `tools/scripts/*`, `.husky/pre-commit` | `scripts/check.mjs`, `scripts/pre-commit.mjs`     | 面向 Web 工具链的检查与提交前守卫                                                      |

## 3. 迁移顺序

1. 初始化工程工具链：`package.json`、`tsconfig.json`、`eslint.config.js`、`.prettierrc.json`、`vite.config.ts`、`vitest.config.ts`、`index.html`。
2. 迁移二进制资产至 `public/assets/`（`kebab-case` + Git LFS）与配置 JSON 至 `src/content/`。
3. 实现 `src/sim/` 与 `tests/` 并跑通全部 `vitest` 测试。
4. 实现 `src/platform/`、`src/view/`（含 `src/view/ui/`）与 `src/debug/`。
5. 清理旧 Godot/C# 工程文件与 `.uid`/`.import` 文件，更新 `scripts/`、`AGENTS.md` 与 `docs/art/`。
6. 执行完整静态检查、测试、打包构建与无头 Edge 实机渲染及交互验证。

## 4. 验收与检查命令

- 类型检查：`npm run typecheck`（`tsc --noEmit`，启用 `strict`、`noUncheckedIndexedAccess`、`exactOptionalPropertyTypes` 等）
- 代码规范：`npm run lint`（`eslint .`，启用 `strictTypeChecked`、`stylisticTypeChecked`、禁用 `any` 与不安全转换）
- 格式检查：`npm run format:check`（`prettier --check .`）
- 单元测试：`npm test`（`vitest run`）
- 生产构建：`npm run build`（`tsc --noEmit && vite build`）
- 综合门禁：`npm run check`（包含文件名规范、依赖边界与构建产物检查）
