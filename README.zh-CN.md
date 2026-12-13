# Meshwork

[English](README.md) · [设计文档](docs/design.zh-CN.md)

Meshwork 是一个桌面任务工作台，供人和 AI Agent 一起完成任务。选定项目工作目录后，可以使用 Codex 或 Claude Code 运行任务，也可以为项目选择可复用的本地工作流。任务卡集中记录各步骤的进度、决定和交付物。

## 运行本地桌面预览版

安装 Node.js 24.15 或更高版本、pnpm，以及你要使用的 Agent，可选支持 App Server 的近期 Codex CLI 或 Claude Code 2.1.259 及以上版本。使用原生连接时，在对应 CLI 中完成登录或凭据配置。

```sh
pnpm install
pnpm dev
```

1. 打开 **Projects**，选择 **New project**，指定一个已有工作目录并保存。工作流默认为 **Default agent**。
2. 在项目卡上选择 **Run task**，选定 Coding Agent 并输入目标。工作流结束后，任务进入 **Awaiting review**。在任务详情的 **Conversation** 里发返工意见，确认结果后点击 **Mark complete** 结束任务。
3. 需要编排时，在 **Bots → New workflow** 中用 **+** 添加任务所选 Agent、自定义 Bot 或人工决策节点。拖动节点调整布局，从输出端口拖到输入端口连线。保存后在 **Edit project** 中选择这套工作流。需要自定义角色和权限时，在 **Bots → New bot** 中定义 Bot。

在 **Agents** 可设置新任务的默认 Agent，并分别选择各 CLI 的可执行文件。进入 **Configure LLM**，可以填写 Base URL、模型和可选 API Key。Codex 使用 Responses API 基础地址，例如 `https://gateway.example.com/v1`。Claude Code 使用 Anthropic Messages API 基础地址，例如 `https://gateway.example.com`。Base URL 留空时使用对应 CLI 的原生连接。任务重试和返工沿用启动时记录的 Agent、模型和接口地址。自定义接口的 API Key 由系统凭据存储加密，并与对应地址绑定。

点击 **Add agent** 可以新增独立命名的 Codex 或 Claude Code 配置，也可以选择 **Custom command** 接入自己的可执行文件。命令参数每行一个，直接传给程序。程序以当前账户权限在任务工作目录运行，并负责按请求的权限访问工作区。

自定义命令从 stdin 读取一个 JSON 对象，其中包含 `version`（当前为 `1`）、`prompt`、`workspace` 和 `access`（`read-only` 或 `workspace-write`），以及可选的 `model`、`followUp`、`sessionId`。配置 Base URL 后还会收到 `endpoint.baseUrl` 和临时的 `endpoint.token`，访问该地址时把 token 作为 Bearer 凭据发送。命令向 stdout 返回一个 JSON 对象，包含 `summary`、`details` 和工作区相对路径数组 `files`。返回 `sessionId` 后，返工会把它传回命令。诊断信息写入 stderr，运行失败时返回非零退出码。

SQLite 数据库保存在 Electron 用户数据目录。步骤中断后可从任务卡发起重试。已有项目的步骤会迁移为本地工作流并自动关联原项目，任务历史会保留。

`pnpm build` 构建应用，`pnpm start` 启动已有构建，`pnpm test` 测试工作流交接与恢复。

## Bot 与本地项目

本地工作流可供多个项目选用。例如，在 Bots 页面编排代码审查 Bot 和人工验收步骤，再让两个项目选择这一工作流。任务使用各自项目的目录，并记录启动时的工作流与 Bot 版本。

依赖已满足的节点可并行执行。将多个分支连到同一个汇合节点，它会等所有上游完成，再使用各分支的结果继续处理。并行节点共用项目工作目录。此前保存的顺序工作流会在画布上显示为原顺序的连线。

## 规划中的团队项目

团队服务端可创建项目并分派给个人，集中管理仓库、文档、任务和交付物。团队项目可以拥有 Bot，工作流可以把步骤派给 Bot 或成员，并通过可配置的触发节点启动或继续任务。

例如，同一套代码审核流程可以接收 GitHub PR 或 GitLab MR 事件，触发节点可以选择多个仓库。流程派发 Codex 审核指定版本，将发现保存到项目里，也可以先交给成员确认，再由独立的步骤将报告发布回来源平台。其他流程也能通过手动触发或 Webhook 处理仓库之外的任务。

## 任务在哪里执行

桌面端在本机运行个人工作流。按团队部署设计，登记过的桌面或无界面 Linux 执行节点可以执行项目步骤，团队服务端负责协调项目任务并在账号之间同步上下文。Codex 使用执行机器上的登录态和工作区。

## 项目进度

首版聚焦本地个人工作流。团队协作、外部触发和无界面 Linux 执行节点是后续里程碑。架构和验收条件见[设计文档](docs/design.zh-CN.md)。

## 许可证

[MIT](LICENSE)

## 文档与 iCloud Drive

macOS 上新文档库默认使用 **iCloud Drive → Meshwork**，iCloud 不可用时使用本地 Documents。已选的文档库和非空本地库保留原位置。在 **Personal settings → Document library** 中点击 **Use iCloud Drive / Meshwork** 或 **Choose library** 切换，原有文件不会搬迁。选择的目录及其子目录中的 Markdown 会被读取，请避免选择整个云盘。

- 点击文件夹筛选旁的加号可新建多级目录。选中目录可重命名或删除空目录。
- **New note** 可选择目录或新建子目录。点击笔记标题上方的目录名可在库内移动笔记。**… → Daily note** 打开当天的 Daily 笔记。使用 `#联调` 这样的标签，配合文件夹筛选与正文搜索。
- 编辑会自动保存，也可以按 ⌘S 或 Ctrl+S。**Preview** 可查看 Markdown 和本地画板，不加载远程图片。
- **Drawing** 创建独立画板，通过 **… → Import drawing** 可导入 Excalidraw v2 文件的副本。每个画板最多 32 MiB，列表最多索引 2000 个画板，打开时才读取内容。画板自动保存，支持导出 PNG、SVG 和 .excalidraw。遇到版本冲突，请先导出 .excalidraw 保留修改。
- **Insert drawing** 在笔记光标处插入画板。点 **Done** 返回预览，点图可继续编辑。源文件与 PNG 预览保存在笔记同级的 assets 目录中，移动笔记时请一起移动。删除笔记会保留画板文件。
- 用 `- [ ] 跟进问题` 添加待办，**Open items** 汇总含未完成待办的文档。点行动项的 **New task** 检查目标并选择项目与 Agent，确认后才开始。执行状态与文档勾选相互独立。
- 重新进入文档页或点击刷新可读取磁盘变更。**Saved locally** 只表示本机保存。云端进度请查看 Finder。若检测到外部修改，可先另存副本再刷新比较。避免在两台设备上同时编辑同一文件。
- 当前支持单篇不超过 1 MiB 的 UTF-8 Markdown，每次加载最多 2000 篇、总计约 32 MiB。未下载的文件请在 Finder 下载后刷新。项目、凭据、聊天和执行数据库保留在本机。

## 今日、收件箱与个人日历

应用默认打开 **Today**，展示当天计划、到期或遗留的未完成事项，以及需要审批、验收和正在执行的任务。点击任务卡进入原有任务页。个人待办不需要绑定项目。

1. 在 **Inbox** 输入事项并按回车，或在任意文档写 Markdown 勾选项。未排期的事项进入 Unscheduled，All items 可查找已排期的事项。快速记录会在当前文档库的 Inbox 目录创建单独的 Markdown 文件，文件名包含日期、标题片段和短标识。
2. 点待办右侧时钟可设置计划日、当地开始时间和独立截止日。清空日期并保存即可回到收件箱。**Calendar** 月历按天展示未完成事项的标题与时间，计划和截止同一天只显示一次。选中日期后新增事项会安排到该日。计划不会到点自动运行任务。
3. 选择播放按钮，在弹窗中检查目标、项目及 Agent。只有确认后才会执行。为保留关联，排期或委托时会在勾选项末尾添加 HTML 注释，包含稳定 ID 及日期。复制待办时请去掉该注释，避免重复 ID。项目和执行历史只保留在当前设备。
4. 在任务页点 **Mark complete → Source item → Add reviewed summary**。确认摘要内容和目标文件后，点 **Append and complete** 将最近一条成功结果的摘要引用到原文，并勾选待办。写回会进入文档库的同步范围。也可以只验收任务，保留原待办。修改原文、移动文件或重复 ID 可能使回写不可用。

## 周视图与 Apple 服务（开发预览）

在 Calendar 选择 Week，点击星期查看当天安排。可以把未完成的本地计划拖到其他日期的整点格，拖到 Any 则清除时间。截止日期保持不变。需要设置分钟时，请用待办旁的 Schedule 按钮。

macOS 14 及以上可安装 Xcode Command Line Tools 并使用带 Node-API 头文件的 Node.js。退出其他 Meshwork 实例后，在仓库执行 `pnpm dev:apple`。脚本编译 EventKit 模块，在 dist/native 生成独立的本机临时签名开发包，不修改安装的 Electron。普通 `pnpm dev` 仍可使用本地计划与周视图。

- 点击侧栏底部的个人头像，在 Settings 的 Calendar & Reminders 中分别选择 Apple Calendar 和 Apple Reminders 的 Connect。系统会分别请求完整访问权限。授权后可分别勾选多个日历和提醒列表，点击 Save changes 后在 Today 和 Calendar 中按时间合并显示。Change sources 可调整已选来源，Disconnect 可断开对应服务，保存后生效。点击刷新可重新读取。
- 只有来源标识保存在本机。Disconnect 停止该来源的读取。需要撤销系统权限时，在 macOS 的「隐私与安全性」中操作。拒绝访问不影响本地计划。
- 点击 **Note** 可选择保存目录（默认 `Calendar/`），确认后将写入日程标题和时间，可能经 iCloud 同步。修改笔记标题会同步更新 Markdown 首行标题。旧日程笔记也显示在 `Calendar/` 下，原文件仍保留在 `Meetings/`。同一来源和事件实例复用同一文件。换设备、重建账户或来源标识变化可能导致无法自动匹配。已生成的笔记不随日程更新或断开而修改。
- 月视图展示可见日期的日程、未完成提醒和本地待办，每格默认显示前三条，选中日期可展开全部事项。原生模块从已选列表中按到期日筛选提醒，包括已完成的提醒。无日期的提醒不显示。
- 双击月历空白日期或点击 **New**。**Event** 和 **Reminder** 直接写入所选的可写日历或列表。选择 iCloud 来源可使用账户的跨设备同步。**Task** 和快速输入框只写入 Meshwork 文档库，不会创建 Apple 提醒。
- 双击月历中的可编辑条目，或在当天详情点 **Edit**，可以改期、修改标题与提醒时间或确认删除。重复日程只修改或删除当前一次。重复提醒的编辑和删除作用于该提醒及后续重复。只读来源和带参与人的邀请不提供编辑。已有系列规则请在 Apple 中调整。
- 在当天的 Apple Reminders 区域勾选完成，通过 **Show completed** 重新打开。保存、窗口重新获得焦点以及页面可见时每分钟刷新一次，外部修改以本机系统账户数据为准。若收到冲突提示，请保留输入，刷新后再编辑。

## 目标与复盘

1. 进入 **Targets → New target**。短期目标可以独立存在，也可以选择一个长期目标。填写成功标准，按需设置目标日和下次复盘日。短期默认七天后复盘，长期默认下个月同日。清空复盘日可关闭提醒。
2. 在 **Manage links** 关联笔记或文件夹。文件夹包含子目录，刷新后会纳入新增的 Markdown。同一篇笔记只展示一次。在 **Documents** 选中笔记或文件夹也能关联目标。解除关联会保留原文件与历史复盘。应用内移动笔记或改目录名会更新关联，外部移动后需重新关联。
3. **Today** 显示到期的进行中目标。点击进入目标并选择 **Write review**，记录判断、成果、阻碍和下一步，可引用笔记并安排下次复盘。补录历史只增加记录。引用打开最新原文，重要结论请写入复盘。通过 **Edit** 调整日期、暂停或结束目标。已达成和已终止的目标可在 **Archive** 中重新开启。
4. 目标和复盘按目标保存到当前文档库的 `.meshwork/targets/`，单个 JSON 文件最大 4 MiB。切换库后数据独立。请连同隐藏目录一起备份。iCloud 多设备同步尚未验证，避免同时编辑。
