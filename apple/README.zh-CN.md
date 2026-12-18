# Meshwork 移动端

使用 Xcode 26 或更新版本打开 [Meshwork.xcodeproj](Meshwork.xcodeproj)。项目使用 SwiftUI、UIKit、EventKit 和 PencilKit，部署目标为 iOS / iPadOS 17。没有服务端依赖或 Agent 配置。

## 开始使用

1. 选择 Meshwork scheme 和模拟器，按 ⌘R。真机调试需要在 Signing & Capabilities 选择自己的开发团队，并按需修改 Bundle Identifier。仓库没有签名证书。
2. 在「今天」选择文件夹，指向 Mac 使用的 iCloud Drive/Meshwork。首次联调建议选择测试副本。目录授权保存在本机，失效后从设置重新选择。只选择文档库，应用会扫描所选目录及子目录。
3. 在设置中分别连接日历、提醒事项，按需关闭不展示的来源。授权后默认展示所有可读来源。创建日程时在系统编辑器里确认目标日历，跨设备同步需要选择已同步的账户。
4. 手机底部切换今天、日历和文档，右上角加号可建笔记、待办、日程或提醒。宽屏使用自适应分栏，加号在左侧导航底部。打开文档后，点展开按钮可专注阅读或编辑。手机阅读模式下从左边缘右滑返回。日历页新建待办默认安排在所选日期。今天页的全局加号默认生成未排期待办，页面内的「添加待办」按所选日期排期。左右滑动日期区可翻周或翻月，日历右上角可切换周视图与月视图。日期下的小圆点标示有待办或日程。
5. 点击日程文字打开系统编辑器，点击文档图标会直接打开或创建会议笔记，把标题和时间写入文档库。待办旁的文档图标可以新建或打开关联笔记。独立待办保留，新笔记正文为空。点击标题下的任务标识可查看排期。时钟用于排期，圆圈用于完成或撤销完成。收件箱可以找回已完成项。
6. 在笔记阅读模式点编辑。标题、待办、相册、手写、粘贴和相机工具将内容追加到文末。手写以 PNG 保存。任务行末的珊瑚色时钟代表隐藏的排期或关联数据。编辑时请保留在行末。日程笔记通过修改正文首行标题改名。
7. 约 750 毫秒空闲后自动保存。界面显示已保存指文件写入成功，不能保证其他设备已收到更新。冲突会保留原文件和本地草稿，可以另存无关联副本。离线只编辑已下载的文件，重新进入前台或下拉可刷新。

## 验证

从仓库根目录执行以下命令，Swift 文件测试使用临时目录，需能访问 macOS 文件协调服务。

```sh
swiftc apple/Meshwork/{Format,Files}.swift apple/Tests/Check.swift -o /tmp/meshwork-file-check
/tmp/meshwork-file-check
node --test --experimental-strip-types tests/mobile.test.ts tests/apple.test.ts
xcodebuild -project apple/Meshwork.xcodeproj -scheme Meshwork -configuration Debug -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build
xcodebuild -project apple/Meshwork.xcodeproj -scheme Meshwork -configuration Release -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO build
```

模拟器 Debug 可加启动参数 `-MeshworkSample`，使用临时目录且跳过文档库书签。附加 `-OpenNote` 打开示例会议记录，再附加 `-EditPreview` 演示编辑与自动保存。可组合使用 `-DocumentsPreview`、`-CalendarPreview`、`-WidePreview`（1194 × 834 布局）和 `-DarkPreview` 检查界面。去掉参数即可恢复正常启动。此模式仍使用模拟器的系统日历设置。

## 验收与限制

- 真机验证同一测试库的双方新增、移动、排期和离线重连。在两端分别修改同一文档后检查冲突处理。文件协调和写前比较只能检查当前设备已看到的版本，无法预防两个离线设备同时修改。发现 iCloud 未解决的冲突时暂停该文件读写。
- 在测试日历验证跨天、全天、重复会议和笔记复用。Mac 的自动日程同步只在一台 Mac 上开启。移动端将带 Meshwork 链接的日程折叠为只读列表。移动端清空排期后，Mac 同步时可能移除生成的日程。不同来源的权限和同步由系统控制。
- 提醒事项仅展示选定日到期、未完成的提醒，重复提醒只读。未实现无日期提醒浏览、桌面小组件、分享扩展和 App Intents。
- Markdown 阅读支持基本标题、行内样式、清单和 Meshwork 图片。复杂表格、代码块和多图混排行请在编辑模式核对。文件夹可筛选和新建，暂不支持批量移动或删除。全文搜索只覆盖已载入文档。
- [跨端文件约定](../specs/mobile.md) 记录兼容性边界。

## 同步头像与昵称

如果 Mac 已设置头像，建议先在 Mac 个人设置中勾选「将昵称和头像保存到当前文档库」并保存。手机和 iPad 打开同一 iCloud Drive 文档库，点头像进入「设置 → 个人资料」查看或修改。手机从照片中选图后自动居中裁剪，移除头像后显示昵称首字。未设置资料时使用人形图标。

资料文件为文档库根目录的 `meshwork.profile.json`。能访问此文件夹的人也可以读取昵称及头像。请避免多端同时编辑。日历授权和其他设备设置不会随资料同步。

## 收藏、最近与置顶

在 iPhone 或窄屏 iPad 的「文档」页展开「收藏」和「最近」。宽屏 iPad 在左侧栏显示这两组。最近文档按修改时间排列。点标题旁的图标选择或清除表情，点工具栏星标收藏。长按文档可收藏、取消收藏或在所属文件夹中置顶。进入该文件夹可查看置顶顺序。

「设置 → 文档展示数量」中可以分别选择 3、5、10 或 20 条。数量和折叠状态只保存在本机。收藏、图标和置顶写入文档库根目录的 `meshwork.shortcuts.json`，可访问此目录的人都能看到。打开同一 iCloud Drive 文档库后，下拉刷新可读取其他设备的更新。旧版 Mac 用户可在「个人设置 → 文档库」导入本机收藏、图标和置顶。请避免多端同时离线修改。
