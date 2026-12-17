# fafagame

Web 3D 岛屿种田休闲游戏（TypeScript + Vite + Three.js）。核心模拟层保持纯 TypeScript 无外部依赖，UI 通过离屏 Canvas 2D 绘制并合成到单 WebGL `<canvas>`，并由 `PlatformApi` 隔离浏览器能力以便后续扩展其他运行平台。

## 前置要求

| 工具    | 版本         | 用途                                                                                   |
| ------- | ------------ | -------------------------------------------------------------------------------------- |
| Node.js | >= 20        | TypeScript、Vite、Vitest、ESLint、Prettier、husky                                      |
| git     | 任意近期版本 | 版本控制与 hook                                                                        |
| Git LFS | >= 3.0       | 管理 `.glb`、`.png`、`.ogg` 等二进制美术与音频资产（首次克隆后执行 `git lfs install`） |

## 快速开始

```bash
npm install     # 安装依赖并启用 husky git hook
npm run dev       # 启动 Vite 开发服务器
npm run dev:force # 先结束本项目已有的开发服务器，再启动
npm run kill-dev  # 只结束本项目已有的开发服务器
npm run welcome   # 以欢迎界面启动（/?welcome=1）
npm test        # 运行 Vitest 模拟层单元测试
npm run check   # 命名规范 + tsc + eslint + prettier + vitest + vite build 全量检查
npm run prepush # 推送前的同一道门禁，git push 也会自动跑
npm run build   # 生产构建（输出到 dist/）
npm run preview # 本地预览生产构建包
```

默认打开直接读取存档或开启第一天，也可加 `?welcome=1` 打开欢迎界面（继续游戏 / 新游戏）。WASD / 方向键移动，鼠标指向格子，左键或空格使用当前工具。`1` 到 `6` 或滚轮切换快捷栏。走到帐篷门前按空格或点击进门睡觉。`I` 打开行囊背包，`Esc` 关闭当前弹窗。开发模式下按 `F1` 打开调试面板。

支持用于快速冒烟与视觉检查的 URL 参数：`?welcome=1`、`?smoke=dialogue`、`?smoke=shop`、`?smoke=demo`、`?smoke=bag`、`?smoke=bag-expanded`。

## 目录布局

```text
.
├── index.html                  # Web 入口页面
├── package.json                # npm 脚本与依赖配置
├── tsconfig.json               # 严格 TypeScript 配置
├── eslint.config.js            # 严格 ESLint 规则（禁止 any、命名与边界检查）
├── vite.config.ts              # Vite 8 构建与分包配置
├── vitest.config.ts            # Vitest 单元测试配置
├── public/assets/              # 静态美术资产（.glb / .png，Git LFS 跟踪，kebab-case）
├── src/
│   ├── main.ts                 # 应用入口
│   ├── content/                # 游戏数值、文本、对话、物品配置 JSON 与加载入口
│   ├── sim/                    # 纯 TypeScript 核心模拟层（无 DOM/Three.js 依赖）
│   ├── platform/               # 平台适配层（Browser / 未来微信小游戏接口）
│   ├── view/                   # Three.js 场景、着色器、模型与 Canvas 2D UI 层
│   └── debug/                  # 开发模式 F1 调试面板
├── tests/                      # Vitest 单元测试
├── .github/workflows/          # CI：pull request 与 master 上运行 npm run check
├── .husky/                     # 提交前检查，推送前按改动范围跑测试或全量检查
└── scripts/                    # 开发服务器、验证记录、工程检查与 git hook 脚本
```

## npm 脚本

| 命令                                      | 说明                                                                               |
| ----------------------------------------- | ---------------------------------------------------------------------------------- |
| `npm run dev`                             | 启动 Vite 开发服务器                                                               |
| `npm run dev:force`                       | 结束本项目仍在运行的 Vite 后再启动                                                 |
| `npm run dev -- --force`                  | 先结束占用中的开发服务器，再把 Vite 原来的 `--force`（重建依赖缓存）传下去         |
| `npm run kill-dev`                        | 结束本项目的 Vite 开发进程，并清掉已经退出的进程留下的锁                           |
| `npm run welcome`                         | 打开欢迎界面（`/?welcome=1`）                                                      |
| `npm run typecheck`                       | 运行 `tsc --noEmit` 严格类型检查                                                   |
| `npm run lint`                            | 运行 ESLint 严格规则检查                                                           |
| `npm run format` / `npm run format:check` | 格式化或校验 Prettier 代码风格                                                     |
| `npm test`                                | 运行 Vitest 模拟层单元测试                                                         |
| `npm run build`                           | 类型检查并执行 Vite 生产构建                                                       |
| `npm run check`                           | 全量门禁：kebab-case 命名、tracked 文件、tsc、eslint、prettier、vitest、vite build |
| `npm run precommit`                       | 手动跑一次提交前检查                                                               |
| `npm run prepush`                         | 按即将推送的改动跑 `npm test` 或 `npm run check`。`git push` 会自动跑同一脚本      |

## 约定

- 代码目录与文件名统一使用小写 `kebab-case`，禁止使用 `any` 和不安全类型断言；
- `src/sim/` 不依赖 `three`、DOM 或 Node API；`src/view/` 不依赖 `src/debug/` 且不直接访问 `window`/`document`/`localStorage`；
- 二进制资产（`.glb`、`.png` 等）统一存放在 `public/assets/` 下，由根目录 `.gitattributes` 通过 **Git LFS** 跟踪；
- `node_modules/` 与 `dist/` 一律不提交（见 `.gitignore`）。
