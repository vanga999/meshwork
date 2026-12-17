# Meshwork 跨端文件约定

TypeScript 实现见 src/shared/library.ts、src/shared/planner.ts、src/shared/apple.ts 和 src/runtime/library.ts，Swift 实现见 apple/Meshwork/Format.swift 与 Files.swift。共同样例位于 [fixtures/mobile.md](fixtures/mobile.md)。

## 文档

- UTF-8，单文件上限 1 MiB，不含 NUL。移动端每次扫描预算约 32 MiB、最多 4000 份文档和待办合计。跳过隐藏目录、node_modules、符号链接。文档库的 .meshwork 配置、桌面数据库、项目和执行历史均不写入。
- 正文后依次附加可选的 meshwork-title、meshwork-tags HTML 注释，值分别为 JSON 字符串与字符串数组。仅修改待办时保留页脚原文。普通文档显示自定义标题或文件名，32 位小写十六进制文件名的会议笔记使用首行一级标题。
- 图片为 assets/image-小写UUID.png，最大 20 MiB。按文档所在层级添加相应数量的 ../ 前缀。手写图片不包含可再次编辑的笔迹。
- 通过用户选择的目录和系统书签访问文件。每个窗口独立维护状态。打开、回到前台、下拉及前台每 45 秒刷新。写已有文件时在 NSFileCoordinator 内检查旧字节一致后原子替换。新文件使用排他创建。草稿保存在设备 Application Support，以库路径及文件路径的 SHA-256 区分。另存副本移除待办关联标记，避免重复 ID。

## 待办

- 独立任务为 Inbox/小写UUID.mwtask，内含一行 Markdown 勾选项和 mw 注释。id 与文件名一致。plan、due 为本地 yyyy-MM-dd，time 为 HH:mm 且必须有 plan。正文中的普通勾选项首次排期时生成 ID。忽略围栏代码块内的勾选项。
- 创建关联文档时先独占创建 Inbox 下的 Markdown，沿用待办 ID，复核原始字节一致后移除独立任务。两次操作间若出现冲突则保留两份并提示人工核对。
- Mac 的日历关联记录保留在本机数据库。meshwork://task/ 后的键独立于待办 ID。移动端不生成此类日程，也不根据日程标题自动合并任务。

## 会议笔记

新建路径使用 Calendar/ 加 SHA-256 的前 16 字节小写十六进制和 .md。输入为无空格 UTF-8 JSON 数组 [来源显示名, 事件键]，不转义斜线。来源显示名由账户标题、空格、中点、空格、日历标题组成。事件键优先采用外部标识，缺失时使用本机标识。重复或脱离系列的实例追加连字符和 occurrenceDate 的 Unix 整秒，缺失时使用开始时间。

同时查找旧版以本机 calendarIdentifier 计算的文件名，按文件名复用已移动的文件，不批量迁移。跨设备匹配依赖两端的来源显示名和事件标识一致。账户或日历改名、同名来源、旧版其他设备生成的文件、外部标识变化都可能造成重复或误匹配。冲突时请从文档列表核对。
