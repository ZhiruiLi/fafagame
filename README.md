# fafagame

Godot 4 + C# 游戏工程。根目录用 Node.js / npm 只管理**工具脚本与 git hook**，游戏本身在 `game/` 下，Godot 引擎二进制不进 git、由脚本自动下载。

## 前置要求

| 工具 | 版本 | 用途 |
| --- | --- | --- |
| Node.js | >= 20 | 跑工具脚本、npm、husky |
| .NET SDK | 8.0+ | 编译 C#（Godot .NET 版必需）：https://dotnet.microsoft.com/download |
| git | 任意近期版本 | 版本控制与 hook |
| Git LFS | >= 3.0 | 管理 `.glb`、`.png`、`.ogg` 等二进制美术与音频资产（首次克隆后执行 `git lfs install`） |

Godot 引擎**不用手动安装**，下一步脚本会自动下载。

## 快速开始

```bash
npm install     # 安装 husky 并注册 git hook（prepare 脚本自动执行）
npm run setup   # 下载固定版本 Godot 到 tools/godot/（已 gitignore，约 90 MB）
npm run editor  # 打开 Godot 编辑器（工程在 game/）
npm run welcome # 打开欢迎界面（继续游戏 / 新游戏）
npm run run     # 跳过欢迎界面，直接进入游戏
npm run build   # dotnet build game/Fafagame.csproj
npm run check   # 仓库/环境自检
dotnet test tests/Fafagame.Sim.Tests
```

`npm run welcome` 先打开欢迎界面：有存档可以继续，新游戏会清掉现有进度。`npm run run` 跳过这个界面，有存档就接着玩，没有就从第一天开始。WASD 移动，鼠标指向格子，左键或 `E` 使用当前工具。`1` 到 `4` 切换锄头、水壶、钓竿、空手。走到帐篷上按 `E` 睡觉。`I` 打开背包吃东西。调试构建按 `F1` 打开调试面板。

## 目录布局

```text
.
├── package.json            # npm 工具脚本入口 + husky（根目录仅做工具层）
├── .husky/pre-commit       # 提交前检查（husky 管理）
├── game/                   # Godot 工程根（project.godot 所在目录）
│   ├── project.godot
│   ├── Fafagame.csproj     # Godot.NET.Sdk 版本须与 tools/godot-version.json 一致
│   ├── Fafagame.sln
│   ├── scenes/main.tscn    # 主场景
│   └── scripts/Main.cs     # C# 入口脚本
└── tools/
    ├── godot-version.json  # 固定的 Godot 版本（单一事实来源）
    ├── godot/              # 引擎下载目录，已 gitignore（仅 .gitkeep 进 git）
    └── scripts/
        ├── setup-godot.mjs # 下载并校验引擎（幂等，--force 强制重装）
        ├── godot.mjs       # 引擎启动包装：透传参数给 Godot 二进制
        ├── check.mjs       # 结构/环境自检
        └── pre-commit.mjs  # hook 逻辑：拦截引擎二进制、大文件等误提交
```

## npm 脚本

| 命令 | 说明 |
| --- | --- |
| `npm run setup` | 下载固定版本 Godot（.NET 版）到 `tools/godot/<version>/`，带 SHA512 校验；已装则跳过 |
| `npm run setup:force` | 强制重新下载/解压引擎 |
| `npm run editor` | 用下载的引擎打开编辑器 |
| `npm run welcome` | 打开欢迎界面，选择继续游戏或新游戏 |
| `npm run run` | 跳过欢迎界面直接进入；有存档就读取，没有就新开一局 |
| `npm run godot -- <args>` | 透传任意参数给 Godot，如 `npm run godot -- --headless --export-release ...` |
| `npm run build` | `dotnet build` 编译 C# |
| `npm run check` | 自检：版本一致性、git 是否误跟踪引擎文件、本地工具是否齐备 |
| `npm run precommit` | 手动跑一次提交前检查（hook 内部也是调它） |

## git hook

用 [husky](https://typicode.github.io/husky/) 管理：`npm install` 后 `prepare` 脚本会自动启用 `.husky/` 下的 hook，无需手动配置。

当前 `pre-commit` 做四件事（逻辑在 `tools/scripts/pre-commit.mjs`）：

1. 拦截 `tools/godot/`、`node_modules/`、`.godot/`、`bin/obj` 等本应被 ignore 的文件被误提交；
2. 拦截超过 10 MB 的暂存文件（防二进制误入库，大资源请走 Git LFS 或单独评审）；
3. 暂存了 `.cs` 且本机有 dotnet 时，跑 `dotnet format --verify-no-changes`；
4. 检查 `game/` 里每个 `.cs`、`.gd`、`.gdshader` 旁边的 `.uid` 已生成且已暂存。漏交、只改了工作区、或删了脚本却留着 `.uid`，提交都会失败。`obj/`、`bin/`、`.godot/` 里的 `.uid` 不在此列。

临时跳过一次 hook：`git commit --no-verify`（请勿用它提交引擎二进制）。

## 升级 Godot 版本

1. 改 `tools/godot-version.json` 的 `version`；
2. 同步改 `game/Fafagame.csproj` 里的 `Godot.NET.Sdk/<版本>`（`npm run check` 会校验两者一致）；
3. 跑 `npm run setup:force` 重新下载。

引擎版本固定是为了全队与 CI 可复现，不要改成本地全局安装的 Godot 路径。

## 给 Codex 和 Cursor

协作规则在根目录 `AGENTS.md`。设计文档在 `docs/design/`，美术资产规范与需求清单在 `docs/art/`。流程技能在 `.agents/skills/`，Codex 和 Cursor 都会读这个目录，克隆仓库就能用。不要把同一份技能复制到 `.cursor/skills/`。

## 约定

- 引擎二进制、`.godot/` 导入缓存、`bin/obj`、`node_modules/` 一律不提交（见 `.gitignore`）；
- 模型（`.glb`）、图片（`.png` / `.webp`）、音频（`.ogg` / `.wav`）、字体（`.ttf` / `.otf`）等二进制游戏资产统一放在 `game/Assets/`，由根目录 `.gitattributes` 通过 **Git LFS** 跟踪；
- 提交前 hook 不依赖已下载的引擎或 dotnet，缺失时只跳过对应检查，不阻塞提交。
