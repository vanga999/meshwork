# Meshwork

[English](README.md) · [使用指南](docs/guide.zh-CN.md) · [设计文档](docs/design.zh-CN.md) · [MIT](LICENSE)

Meshwork 是一个本地优先的桌面工作台。你可以把 Markdown 笔记里的一条待办交给 Codex 或 Claude Code，在本地项目中执行，验收后把结果写回原笔记。

## 核心能力

- **个人计划**。在收件箱快速记录待办，在今天和日历中安排时间，用目标和复盘跟踪长期进展。
- **本地笔记**。用 Markdown 保存文字、截图和画板。笔记可以转发给单个 Bot 或群聊，讨论后再决定如何执行。
- **任务验收**。在任务卡中查看执行过程和交付物，提出修改意见，确认结果后再标记完成。
- **可视化工作流**。把多个 Agent、并行分支和人工审批组合成一套流程，在不同项目中复用。

## 快速运行

安装 Node.js 24.15+ 和 pnpm，然后在仓库根目录运行以下命令。

```sh
pnpm install
pnpm dev
```

笔记和个人计划无需配置 Agent。要运行 AI 任务，请安装并登录支持 App Server 的 Codex CLI 或 Claude Code 2.1.259+。在 **Projects** 中选择本地项目目录，点击 **Run task** 即可开始。

## 开发

Meshwork 使用 Electron、React、TypeScript 和 SQLite。界面位于 [src/renderer](src/renderer)，主进程位于 [src/main](src/main)，任务执行和数据存储位于 [src/runtime](src/runtime)。

| 命令 | 用途 |
| --- | --- |
| `pnpm typecheck` | 检查 TypeScript 类型 |
| `pnpm test` | 运行自动化测试 |
| `pnpm build` | 检查类型并构建应用 |
| `pnpm start` | 启动已有构建 |
| `pnpm dev:apple` | 构建并启动支持 Apple 日历和提醒事项的 macOS 版本 |

Apple 集成需要 macOS 14+、Xcode Command Line Tools 和 Node-API 头文件。详见[配置指南](docs/guide.zh-CN.md#周视图与-apple-服务开发预览)。
