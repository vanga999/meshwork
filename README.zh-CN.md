# Meshwork

[English](README.md) · [使用指南](docs/guide.zh-CN.md) · [设计文档](docs/design.zh-CN.md) · [MIT](LICENSE)

Meshwork 是一个本地优先的桌面工作台。你可以把 Markdown 笔记里的一条待办交给 Codex 或 Claude Code，在本地项目中执行，验收后把结果写回原笔记。

![今天视图并排展示当天计划、日历事件、收件箱和最近笔记](docs/screenshots/today-zh.png)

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

笔记和个人计划无需配置 Agent。要运行 AI 任务，请安装并登录支持 App Server 的 Codex CLI 或 Claude Code 2.1.259+。在「项目」中选择本地项目目录，点击「运行任务」 即可开始。

## 从笔记创建任务

以下图的「城市漫步指南」为例，在文档下方找到「检查地图链接」，点击旁边的 **新建任务**。确认项目和任务说明后再运行。你也可以给常用笔记加上图标和星标，直接从侧边栏的「收藏」打开。

![城市漫步指南的 Markdown 正文、收藏星标和待办事项旁的新建任务按钮](docs/screenshots/documents-zh.png)

## macOS 刘海面板

将指针移到内置屏幕顶部中央，就能查看下一场会议和待办事项。点击 **快速写笔记**，可以随手记下想法或粘贴截图。

<img src="docs/screenshots/notch-zh.png" width="432" alt="刘海面板显示编辑例会倒计时、两条待办和快速写笔记入口">

*以上截图使用示例笔记、任务和日程。*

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
