import Foundation

@main struct Check {
    static func require(_ condition: Bool, _ name: String) throws {
        guard condition else { throw Problem.message(name) }
    }

    static func rejects(_ name: String, _ work: () async throws -> Void) async throws {
        do { try await work() } catch { return }
        throw Problem.message(name)
    }

    static func main() async {
        do { try await check(); print("Meshwork mobile compatibility and file checks passed") }
        catch { print("FAILED:", error); exit(1) }
    }

    static func check() async throws {
        let link = "[蟒蛇绞和达斯绞](https://example.org/video_(1)?q=" + String(repeating:"a", count:200) + ")"
        try require(Note.listSummary(link + " 后续") == "蟒蛇绞和达斯绞 后续", "link summary")
        try require(Note.listSummary("## 抱单腿摔\n- **头内侧**抱单腿\n- 头外侧") == "抱单腿摔 头内侧抱单腿 头外侧", "list summary")
        try require(Note.listSummary("- [ ] 启动消费 <!--mw:{\"id\":\"test\"}-->\n- [x] ~~完成~~") == "启动消费 完成", "task summary")
        try require(Note.listSummary("# 标题\n> 1. `x_y` 与 *强调*\n> 2. 2 < 3") == "x_y 与 强调 2 < 3", "quote summary")
        let fixture = try String(contentsOfFile: "specs/fixtures/mobile.md", encoding: .utf8)
        for text in [fixture, fixture.replacingOccurrences(of: "\n", with: "\r\n")] {
            let n = Note("A.md",text)
            try require(n.title == "工厂-A" && n.tags == ["现场","EAP"], "footers")
            try require(n.tasks.count == 2 && n.tasks[0].title == "设备验证" && n.tasks[1].done,"task parsing")
            try require(n.tasks[0].schedule?.time == "09:30","schedule")
            try n.checkTaskLinks(n.body + "\n记录")
            try await rejects("lost task marker") { try n.checkTaskLinks("empty") }
            let toggled = try n.rendered(n.tasks[0].changed(n.body))
            try require(toggled.utf8.elementsEqual(text.replacingOccurrences(of:"[ ] 设备",with:"[x] 设备").utf8), "toggle preserves bytes")
            let updated = try n.tasks[0].changed(n.body,schedule: Schedule(id: n.tasks[0].schedule!.id, plan:"2026-12-18"))
            let rescheduled = Note("A.md",try n.rendered(updated))
            try require(rescheduled.tasks.first?.schedule?.plan == "2026-12-18" && rescheduled.tags == n.tags, "reschedule")
            let edited = Note("A.md",try n.rendered(n.body,title:"A-<",labels:["设备"]))
            try require(edited.title == "A-<" && edited.tags == ["设备"] && edited.body == n.body,"metadata edit")
        }
        try require(try meetingFile("iCloud · 工作","abc/1") == "de0e99d0a68ad22c1107be7f7c94851f.md","meeting hash")
        try require(Todo.parse("- [ ] a <!--mw:{\"id\":\"bad\"}-->")[0].schedule == nil,"unknown markers")
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(uid())
        let fm = FileManager.default
        try fm.createDirectory(at: dir, withIntermediateDirectories:false)
        defer { try? fm.removeItem(at: dir) }
        let store = Files(dir)
        let source = "https://example.org/feed"
        let marker = ReadKey(feed: source, key: "article")
        _ = try await store.feeds {
            $0.sources.append(Subscription(url: source, title: "测试", group: "新闻"))
            $0.read.insert(marker)
        }
        let index = try await store.feeds()
        try require(index.read.contains(marker) && index.sources.first?.group == "新闻", "reading index round trip")
        var book = LibraryBook(format: "PDF", title: "阅读测试", author: "作者", count: 3)
        let bytes = Data("%PDF-test".utf8)
        try await store.importBook(book, data: bytes)
        try require(try await store.bookData(book) == bytes, "preserve original bytes")
        let revision = book.revision
        book.revision = uid()
        book.page = 2
        book.clips = [ReadingMark(page: 2, quote: "摘录", comment: "批注", offset: 5)]
        try await store.updateBook(book, previous: revision)
        try await rejects("stale reading position") { try await store.updateBook(book, previous: revision) }
        let savedBooks = try await store.bookList()
        try require(savedBooks.books.first?.page == 2 && savedBooks.books.first?.clips == book.clips, "progress and annotations")
        var invalid = book
        invalid.id = "../test"
        try await rejects("invalid book path") { _ = try await store.bookData(invalid) }
        if let output = ProcessInfo.processInfo.environment["MESHWORK_READING_FIXTURE"] {
            let target = URL(fileURLWithPath: output)
            for path in ["Books","meshwork.rss.json"] {
                try fm.copyItem(at: dir.appendingPathComponent(path), to: target.appendingPathComponent(path))
            }
        }
        try await rejects("trash provider failure") {
            try await store.trashBook(book) { _ in throw Problem.message("failed") }
        }
        try require(try await store.bookData(book) == bytes, "rollback book trash")
        let trash = dir.appendingPathComponent("test-trash")
        try await store.trashBook(book) { try fm.moveItem(at: $0, to: trash) }
        try require(try await store.bookList().books.isEmpty, "delete book")
        for path in [book.metadata, book.path] {
            try fm.moveItem(at: trash.appendingPathComponent((path as NSString).lastPathComponent), to: dir.appendingPathComponent(path))
        }
        try require(try await store.bookList().books.first?.clips == book.clips, "recover book annotations")
        let shortcutURL = dir.appendingPathComponent(Shortcuts.filename)
        let sample = try Data(contentsOf: URL(fileURLWithPath: "specs/fixtures/meshwork.shortcuts.json"))
        try sample.write(to: shortcutURL)
        var marks = try await store.scan().shortcuts
        try require(marks.icons["旅行/路线.md"] == "🗺️" && marks.pins == ["工作.md"], "read desktop shortcuts")
        marks.toggle(\.favorites, path: "工作.md")
        marks.toggle(\.pins, path: "图.excalidraw")
        marks.toggle(\.pins, path: "旅行/路线.md")
        marks.icons["工作.md"] = nil
        let changed = try await store.saveShortcuts(marks, original: sample)
        try require(try await store.scan().shortcuts == marks && marks.favorites == ["旅行/路线.md"] &&
                    marks.pins == ["旅行/路线.md","图.excalidraw","工作.md"], "mobile shortcut round trip")
        try await rejects("shortcut stale") { _ = try await store.saveShortcuts(marks, original: sample) }
        try await rejects("shortcut overwrite") { _ = try await store.saveShortcuts(marks, original: nil) }
        try Data("broken".utf8).write(to: shortcutURL)
        try require(try await store.scan().shortcutsUnavailable, "unreadable shortcuts")
        try await rejects("malformed shortcut overwrite") { _ = try await store.saveShortcuts(marks, original: changed) }
        try fm.removeItem(at: shortcutURL)
        _ = try await store.saveShortcuts(marks, original: nil)
        marks.toggle(\.favorites, path: "工作.md")
        marks.icons["工作.md"] = "⭐"
        _ = try await store.saveShortcuts(marks, original: Data(contentsOf: shortcutURL))
        let photo = "![图](assets/image-" + uid() + ".png)"
        let originalNote = try await store.save("工作.md", text: photo + "\n" + fixture)
        try fm.createDirectory(at: dir.appendingPathComponent("工程/计划"), withIntermediateDirectories: true)
        try await rejects("stale move") { _ = try await store.relocate(Note("工作.md", ""), folder: "工程") }
        try await rejects("stale delete") { _ = try await store.relocate(Note("工作.md", ""), folder: nil) }
        try await rejects("same destination") { _ = try await store.relocate(originalNote, folder: "") }
        try await rejects("invalid destination") { _ = try await store.relocate(originalNote, folder: "../") }
        guard let moved = try await store.relocate(originalNote, folder: "工程/计划") else { throw Problem.message("move") }
        let movedScan = try await store.scan()
        try require(moved.path == "工程/计划/工作.md" && moved.tags == originalNote.tags &&
                    moved.raw == originalNote.raw.replacingOccurrences(of: "(assets/", with: "(../../assets/") &&
                    movedScan.notes.count == 1 && movedScan.shortcuts.pins.contains(moved.path) &&
                    movedScan.shortcuts.favorites.contains(moved.path) && movedScan.shortcuts.icons[moved.path] == "⭐","move metadata")
        guard let restored = try await store.relocate(moved, folder: "") else { throw Problem.message("move back") }
        try require(restored.raw == originalNote.raw, "move round trip")
        _ = try await store.relocate(restored, folder: nil)
        let deleted = try await store.scan()
        try require(deleted.notes.isEmpty && !deleted.shortcuts.favorites.contains(restored.path) &&
                    !deleted.shortcuts.pins.contains(restored.path) && deleted.shortcuts.icons[restored.path] == nil, "trash")
        let profileURL = dir.appendingPathComponent(LibraryIdentity.filename)
        let fixtureData = try Data(contentsOf: URL(fileURLWithPath: "specs/fixtures/meshwork.profile.json"))
        try fixtureData.write(to: profileURL)
        let original = try LibraryIdentity(raw: fixtureData)
        try require(original.nickname == "测试用户" && original.avatar != nil, "read desktop avatar")
        try require(try await store.scan().identity == original, "library profile scan")
        let updated = try LibraryIdentity(name: " 新昵称 ", image: nil)
        try await store.saveIdentity(updated, original: original)
        try require(try await store.scan().identity == updated && updated.nickname == "新昵称", "remove avatar")
        try await rejects("profile conflict") { try await store.saveIdentity(original, original: original) }
        try await rejects("profile duplicate") { try await store.saveIdentity(original, original: nil) }
        try await rejects("profile invalid") { _ = try LibraryIdentity(name: " ", image: nil) }
        try Data("invalid".utf8).write(to: profileURL)
        try require(try await store.scan().profileUnavailable, "invalid profile must not block documents")
        try await rejects("invalid profile overwrite") { try await store.saveIdentity(original, original: nil) }
        let path = "Demo/A.md"
        _ = try await store.save(path,text:fixture)
        try await rejects("overwritten") { _ = try await store.save(path,text:"lost") }
        _ = try await store.save(path,text:"mac",original:fixture)
        try await rejects("stale write") { _ = try await store.save(path,text:"stale",original:fixture) }
        try await rejects("path escape") { _ = try await store.save("../bad.md",text:"") }
        try await rejects("size limit") { _ = try await store.save("big.md",text:String(repeating:"a",count:1048577)) }
        try fm.createSymbolicLink(at: dir.appendingPathComponent("link"),withDestinationURL:dir)
        try await rejects("symlink") { _ = try await store.save("link/bad.md",text:"") }
        let s = Schedule(tags: ["现场","EAP--01"])
        _ = try await store.save("Inbox/" + s.id + ".mwtask",text:"- [ ] 验证 <!--mw:" + (try s.markerJSON()) + "-->\n")
        let scan = try await store.scan()
        try require(scan.notes.count == 2 && scan.notes.first(where: { $0.path == path })?.body == "mac","scan after conflict")
        try require(scan.notes.first(where: \.standalone)?.tasks.first?.schedule == s,"standalone")
        let taskSource = scan.notes.first(where: \.standalone)!
        let task = taskSource.tasks[0]
        try require(taskSource.tags.isEmpty && task.matches("#eap") && task.matches("现场") && task.matches("验证") && !task.matches("MES"), "task tag scope and search")
        var movedTask = s
        movedTask.plan = "2026-12-22"
        let updatedTask = try task.changed(taskSource.body, schedule: movedTask)
        try require(Todo.parse(updatedTask).first?.schedule == movedTask && !updatedTask.contains("EAP--01"), "reschedule with escaped tags")
        movedTask.tags = nil
        let cleared = try task.changed(updatedTask, schedule: movedTask)
        try require(Todo.parse(cleared).first?.schedule == movedTask, "remove task tags")
        try await rejects("invalid task tag") { _ = try Schedule(tags: ["#invalid"]).markerJSON() }
        let promoted = try await store.promote(taskSource)
        let next = try await store.scan()
        try require(promoted.tags == s.tags && promoted.title == "验证" && promoted.body.isEmpty && promoted.taskDocumentID == s.id &&
                    next.notes.first(where: \.standalone)?.tasks.first?.schedule == s && next.notes.count == 3, "link standalone")
        let editedDocument = try await store.save(promoted.path, text: promoted.rendered("- [ ] 跟进", title: "讨论纪要", labels: ["笔记"]), original: promoted.raw)
        let reopened = try await store.promote(next.notes.first(where: \.standalone)!)
        try require(reopened.tags == ["笔记"] && reopened.raw == editedDocument.raw && reopened.tasks.count == 1 && reopened.title == "讨论纪要", "open linked document")

        let before = try await store.scan()
        let attachment = try await store.addImage(Data([1, 2, 3]))
        let nested = try await store.save("training/assets/nested/info.md", text: "仍可读取")
        for folder in ["assert/cache", "training/Assets/screens", "training/my-assets", "training/assertions"] {
            try fm.createDirectory(at: dir.appendingPathComponent(folder), withIntermediateDirectories: true)
        }
        let after = try await store.scan()
        let added = Set(after.selectableFolders).subtracting(before.selectableFolders)
        try require(added == ["training", "training/my-assets", "training/assertions"], "hide only attachment trees")
        try require(after.notes.contains { $0.path == nested.path }, "keep notes inside attachment trees")
        try require(try await store.image(attachment) == Data([1, 2, 3]), "keep attachment access")
    }
}
