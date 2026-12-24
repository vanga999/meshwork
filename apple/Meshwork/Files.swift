import Foundation
import ImageIO

struct LibraryIdentity: Equatable {
    static let filename = "meshwork.profile.json"
    static let prefix = "data:image/png;base64,"
    let nickname: String
    let avatar: Data?
    let raw: Data

    init(raw: Data) throws {
        guard raw.count <= 160_000,
              let object = try JSONSerialization.jsonObject(with: raw) as? [String:Any],
              Set(object.keys) == ["nickname", "avatar"],
              let name = (object["nickname"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
              !name.isEmpty, name.utf16.count <= 48 else { throw Problem.message("昵称限 1 至 48 个字符。") }
        nickname = name
        self.raw = raw
        if object["avatar"] is NSNull { avatar = nil; return }
        guard let value = object["avatar"] as? String, value.count <= 150_000, value.hasPrefix(Self.prefix),
              let bytes = Data(base64Encoded: String(value.dropFirst(Self.prefix.count))),
              bytes.starts(with: [137,80,78,71,13,10,26,10]),
              let source = CGImageSourceCreateWithData(bytes as CFData, nil),
              let info = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString:Any],
              info[kCGImagePropertyPixelWidth] as? Int == 160, info[kCGImagePropertyPixelHeight] as? Int == 160,
              CGImageSourceCreateImageAtIndex(source, 0, nil) != nil else { throw Problem.message("头像格式无效。") }
        avatar = bytes
    }

    init(name: String, image: Data?) throws {
        var object: [String:Any] = ["nickname":name.trimmingCharacters(in: .whitespacesAndNewlines), "avatar":NSNull()]
        if let image { object["avatar"] = Self.prefix + image.base64EncodedString() }
        try self.init(raw: JSONSerialization.data(withJSONObject: object, options: [.withoutEscapingSlashes,.sortedKeys]))
    }
}

struct Shortcuts: Codable, Equatable {
    static let filename = "meshwork.shortcuts.json"
    static let symbols = ["⭐","📍","🗺️","🚀","💡","🎯","📌","🔥","❤️","✨","✅","🔖",
                          "📚","📖","📝","🗓️","📊","📈","💼","💻","🛠️","⚙️","🧪","🧩",
                          "🏠","🌱","🌏","☀️","🌙","☕","🎨","🎵","📷","✈️","🏃","🎁",
                          "🏭","🤖","🦾","🏗️","🧱","🧰",
                          "🔧","🔩","🪛","🔌","🔋","⚡",
                          "🖥️","⌨️","🖱️","💾","🗄️","🌐",
                          "📡","🛰️","🧠","🐛","🔒","🔑",
                          "📁","🗂️","📋","📄","📎","✏️",
                          "💬","🗣️","👥","🤝","📣","📞",
                          "📅","⏰","⏳","⏱️","🔔","🏁",
                          "🟢","🟡","🔴","⚠️","❌","🚧",
                          "🔍","🧭","🧮","📉","💰","🧾",
                          "🎓","🏆","🥇","🧬","🔬","🔭",
                          "📦","🚚","🚗","🚲","🚆","🚢",
                          "🏔️","🏝️","⛺","🌈","☁️","❄️",
                          "🌲","🌵","🌻","🍀","🍁","🌸",
                          "🐶","🐱","🐼","🦊","🐳","🦋",
                          "🍎","🍔","🍜","🍰","🍵","🍺",
                          "🎧","🎤","🎬","🎮","🎸","🎹",
                          "⚽","🏀","🏋️","🏊","🧘","🩺",
                          "😀","😎","🤔","👍","🎉","💎"]
    var version = 1
    var favorites = [String]()
    var pins = [String]()
    var icons = [String:String]()

    static func decode(_ data: Data) throws -> Shortcuts {
        let value = try JSONDecoder().decode(Self.self, from: data)
        guard let object = try JSONSerialization.jsonObject(with: data) as? [String:Any],
              object.count == 4, value.version == 1,
              Set(value.favorites).count == value.favorites.count, Set(value.pins).count == value.pins.count,
              value.icons.values.allSatisfy(symbols.contains),
              (value.favorites + Array(value.icons.keys)).allSatisfy({ $0.lowercased().hasSuffix(".md") }),
              value.pins.allSatisfy({ $0.lowercased().hasSuffix(".md") || $0.lowercased().hasSuffix(".excalidraw") }),
              (value.favorites + value.pins + Array(value.icons.keys)).allSatisfy({ path in
                  path.utf16.count <= 1024 && !path.contains("\\") &&
                  path.components(separatedBy: "/").allSatisfy { !$0.isEmpty && !$0.hasPrefix(".") }
              }) else { throw Problem.message("文档快捷方式格式无效。") }
        return value
    }

    mutating func toggle(_ key: WritableKeyPath<Shortcuts,[String]>, path: String) {
        if self[keyPath: key].contains(path) { self[keyPath: key].removeAll { $0 == path } }
        else { self[keyPath: key].insert(path, at: 0) }
    }
}

struct Inventory {
    var shortcuts = Shortcuts()
    var shortcutData: Data?
    var shortcutsUnavailable = false
    var identity: LibraryIdentity?
    var profileUnavailable = false
    var notes = [Note]()
    var selectableFolders = [String]()
    var unavailable = [String]()
}

actor Files {
    let root: URL
    private let fm = FileManager.default
    private let scoped: Bool
    private let limit = 1024 * 1024

    init(_ url: URL) {
        root = url
        scoped = url.startAccessingSecurityScopedResource()
    }
    deinit { if scoped { root.stopAccessingSecurityScopedResource() } }

    func location(_ path: String, create: Bool = false) throws -> URL {
        var url = root
        let parts = path.components(separatedBy: "/")
        guard path.utf16.count <= 1024, !parts.contains(where: {
            $0.isEmpty || $0.hasPrefix(".") || $0 == "node_modules" || $0.contains(":") || $0.contains("\\") ||
            $0.rangeOfCharacter(from: .controlCharacters) != nil || $0.trimmingCharacters(in: .whitespacesAndNewlines) != $0
        }) else {
            throw Problem.message("无效路径")
        }
        for (i, part) in parts.enumerated() {
            url.appendPathComponent(part)
            if create && i < parts.count - 1 && !fm.fileExists(atPath: url.path) {
                try fm.createDirectory(at: url, withIntermediateDirectories: false)
            }
            if (try? fm.destinationOfSymbolicLink(atPath: url.path)) != nil {
                throw Problem.message("不支持符号链接")
            }
        }
        return url
    }

    func coordinated<T>(_ url: URL, writing: Bool, _ block: @escaping (URL) throws -> T) throws -> T {
        var error: NSError?
        var result: Result<T,Error>?
        let coordinator = NSFileCoordinator()
        let access: (URL) -> Void = { current in result = Result { try block(current) } }
        if writing {
            coordinator.coordinate(writingItemAt: url, options: [], error: &error, byAccessor: access)
        } else {
            coordinator.coordinate(readingItemAt: url, options: [], error: &error, byAccessor: access)
        }
        if let result { return try result.get() }
        throw error ?? CocoaError(.fileReadUnknown) as NSError
    }

    func read(_ url: URL, bytes: Int) throws -> Data {
        let info = try url.resourceValues(forKeys: [.fileSizeKey,.isRegularFileKey,.ubiquitousItemHasUnresolvedConflictsKey])
        guard info.isRegularFile == true, info.ubiquitousItemHasUnresolvedConflicts != true, (info.fileSize ?? 0) <= bytes else {
            throw Problem.message("文件过大、存在冲突或不可读")
        }
        let data = try Data(contentsOf: url)
        guard data.count <= bytes else { throw Problem.message("文件过大") }
        return data
    }

    func scan() throws -> Inventory {
        var result = Inventory()
        do {
            if let data = try readShortcuts() {
                result.shortcuts = try Shortcuts.decode(data)
                result.shortcutData = data
            }
        } catch {
            result.shortcutsUnavailable = true
            result.unavailable.append(Shortcuts.filename)
        }
        do { result.identity = try readIdentity() }
        catch { result.profileUnavailable = true }
        var remaining = 32 * limit
        let keys: Set<URLResourceKey> = [.isDirectoryKey,.isSymbolicLinkKey,.contentModificationDateKey,.ubiquitousItemDownloadingStatusKey]
        func visit(_ folder: URL, prefix: String, selectable: Bool = true) throws {
            let urls = try fm.contentsOfDirectory(at: folder, includingPropertiesForKeys: Array(keys))
            for url in urls {
                let name = url.lastPathComponent
                let path = prefix + name
                do {
                    if name.hasPrefix(".") {
                        if name.hasSuffix(".md.icloud") || name.hasSuffix(".mwtask.icloud") {
                            let target = folder.appendingPathComponent(String(name.dropFirst().dropLast(7)))
                            try? fm.startDownloadingUbiquitousItem(at: target)
                            result.unavailable.append(path)
                        }
                        continue
                    }
                    let info = try url.resourceValues(forKeys: keys)
                    if info.isSymbolicLink == true || name == "node_modules" { continue }
                    if info.isDirectory == true {
                        // Hide attachment trees from pickers, but still index any notes inside.
                        let visible = selectable && !["assets", "assert"].contains(name.lowercased())
                        if visible { result.selectableFolders.append(path) }
                        try visit(url, prefix: path + "/", selectable: visible)
                        continue
                    }
                    guard name.lowercased().hasSuffix(".md") || name.hasSuffix(".mwtask") else { continue }
                    guard remaining > 0 && result.notes.count < 4000 else {
                        result.unavailable.append(path)
                        continue
                    }
                    if info.ubiquitousItemDownloadingStatus == .notDownloaded {
                        try? fm.startDownloadingUbiquitousItem(at: url)
                        result.unavailable.append(path)
                        continue
                    }
                    let data = try coordinated(url, writing: false) { try self.read($0, bytes: self.limit) }
                    guard let raw = String(data: data, encoding: .utf8), !raw.contains("\0") else { throw Problem.message("编码无效") }
                    let note = Note(path, raw, modified: info.contentModificationDate ?? .distantPast)
                    if note.standalone && (note.tasks.count != 1 || note.tasks.first?.schedule?.id != String(name.dropLast(7))) {
                        throw Problem.message("待办格式无效")
                    }
                    result.notes.append(note)
                    remaining -= data.count
                } catch { result.unavailable.append(path) }
            }
        }
        try visit(root, prefix: "")
        result.notes.sort { $0.modified > $1.modified }
        return result
    }

    private func readShortcuts() throws -> Data? {
        let url = try location(Shortcuts.filename)
        let pending = root.appendingPathComponent("." + Shortcuts.filename + ".icloud")
        if fm.fileExists(atPath: pending.path) {
            try? fm.startDownloadingUbiquitousItem(at: url)
            throw Problem.message("正在下载文档快捷方式。")
        }
        guard fm.fileExists(atPath: url.path) else { return nil }
        if try url.resourceValues(forKeys: [.ubiquitousItemDownloadingStatusKey]).ubiquitousItemDownloadingStatus == .notDownloaded {
            try? fm.startDownloadingUbiquitousItem(at: url)
            throw Problem.message("正在下载文档快捷方式。")
        }
        return try coordinated(url, writing: false) { try self.read($0, bytes: self.limit) }
    }

    func saveShortcuts(_ value: Shortcuts, original: Data?) throws -> Data {
        let data = try JSONEncoder().encode(value)
        guard data.count <= limit, try Shortcuts.decode(data) == value else { throw Problem.message("文档快捷方式文件过大。") }
        let changed = Problem.message("文档快捷方式已在其他位置更改，请刷新后重试。")
        guard try readShortcuts() == original else { throw changed }
        let url = try location(Shortcuts.filename)
        try coordinated(url, writing: true) { current in
            let pending = self.root.appendingPathComponent("." + Shortcuts.filename + ".icloud")
            guard !self.fm.fileExists(atPath: pending.path) else { throw changed }
            if let original {
                guard try self.read(current, bytes: self.limit) == original else { throw changed }
                try data.write(to: current, options: .atomic)
            } else {
                try data.write(to: current, options: .withoutOverwriting)
            }
        }
        return data
    }

    private func readIdentity() throws -> LibraryIdentity? {
        let url = try location(LibraryIdentity.filename)
        let placeholder = root.appendingPathComponent("." + LibraryIdentity.filename + ".icloud")
        if fm.fileExists(atPath: placeholder.path) {
            try? fm.startDownloadingUbiquitousItem(at: url)
            throw Problem.message("正在下载个人资料。")
        }
        guard fm.fileExists(atPath: url.path) else { return nil }
        if try url.resourceValues(forKeys: [.ubiquitousItemDownloadingStatusKey]).ubiquitousItemDownloadingStatus == .notDownloaded {
            try? fm.startDownloadingUbiquitousItem(at: url)
            throw Problem.message("正在下载个人资料。")
        }
        return try coordinated(url, writing: false) {
            try LibraryIdentity(raw: self.read($0, bytes: 160_000))
        }
    }

    func saveIdentity(_ identity: LibraryIdentity, original: LibraryIdentity?) throws {
        let url = try location(LibraryIdentity.filename)
        guard try readIdentity() == original else { throw Problem.message("资料已变化，请刷新后重新编辑。") }
        try coordinated(url, writing: true) { current in
            if let original {
                guard try self.read(current, bytes: 160_000) == original.raw else {
                    throw Problem.message("资料已变化，请刷新后重新编辑。")
                }
                try identity.raw.write(to: current, options: .atomic)
            } else {
                try identity.raw.write(to: current, options: .withoutOverwriting)
            }
        }
    }

    func save(_ path: String, text: String, original: String? = nil) throws -> Note {
        guard path.lowercased().hasSuffix(".md") || path.hasSuffix(".mwtask"),
              !text.contains("\0"), text.utf8.count <= limit else { throw Problem.message("请使用 1 MiB 以内的 Markdown 或待办文件。") }
        let url = try location(path, create: original == nil)
        try coordinated(url, writing: true) { current in
            if let original {
                guard try self.read(current, bytes: self.limit) == Data(original.utf8) else {
                    throw Problem.message("文件已在其他位置修改。已保留原文件，请另存副本。")
                }
                try Data(text.utf8).write(to: current, options: .atomic)
            } else {
                let placeholder = current.deletingLastPathComponent().appendingPathComponent("." + current.lastPathComponent + ".icloud")
                guard !self.fm.fileExists(atPath: placeholder.path) else { throw Problem.message("请等待 iCloud 下载完成。") }
                try Data(text.utf8).write(to: current, options: .withoutOverwriting)
            }
        }
        return Note(path, text)
    }

    // A nil destination sends the note to the provider's trash. Never fall back to permanent deletion.
    func relocate(_ note: Note, folder: String?) throws -> Note? {
        guard note.path.lowercased().hasSuffix(".md") else { throw Problem.message("只能操作笔记。") }
        let source = try location(note.path)
        let marks = try readShortcuts()
        var shortcuts = try marks.map(Shortcuts.decode) ?? Shortcuts()
        let coordinator = NSFileCoordinator()
        var error: NSError?
        var result: Result<Note?,Error>?
        func verify(_ current: URL) throws {
            guard current.standardizedFileURL == source.standardizedFileURL,
                  try read(current, bytes: limit) == Data(note.raw.utf8) else {
                throw Problem.message("笔记已变化，请刷新后重试。")
            }
        }
        if let folder {
            let path = (folder.isEmpty ? "" : folder + "/") + note.filename
            let target = try location(path)
            let prefix = String(repeating: "../", count: note.path.split(separator: "/").count - 1)
            let next = String(repeating: "../", count: path.split(separator: "/").count - 1)
            let raw = note.raw.replacing(#/(!\[[^\]\r\n]*\]\()((?:\.\.\/)*)(assets\/image-[a-f0-9-]+\.png)\)/#) { m in
                m.2 == prefix ? "\(m.1)\(next)\(m.3))" : String(m.0)
            }
            guard raw.utf8.count <= limit else { throw Problem.message("移动后笔记超过 1 MiB。") }
            coordinator.coordinate(writingItemAt: source, options: .forMoving, writingItemAt: target, options: [], error: &error) { from, to in
                result = Result {
                    try verify(from)
                    let pending = to.deletingLastPathComponent().appendingPathComponent("." + note.filename + ".icloud")
                    guard !fm.fileExists(atPath: to.path), !fm.fileExists(atPath: pending.path) else {
                        throw Problem.message("目标文件夹已有同名文件。")
                    }
                    if raw == note.raw {
                        try fm.moveItem(at: from, to: to)
                    } else {
                        try Data(raw.utf8).write(to: to, options: .withoutOverwriting)
                        do { try fm.removeItem(at: from) }
                        catch { throw Problem.message("新文件已保存，原文件未移除，请检查两份笔记。") }
                    }
                    coordinator.item(at: from, didMoveTo: to)
                    return Note(path, raw, modified: note.modified)
                }
            }
        } else {
            coordinator.coordinate(writingItemAt: source, options: .forDeleting, error: &error) { current in
                result = Result {
                    try verify(current)
                    try fm.trashItem(at: current, resultingItemURL: nil)
                    return nil
                }
            }
        }
        guard let result else { throw error ?? CocoaError(.fileWriteUnknown) as NSError }
        let moved = try result.get()
        let previous = shortcuts
        for key in [\Shortcuts.favorites, \.pins] {
            shortcuts[keyPath: key] = shortcuts[keyPath: key].compactMap { path in
                if path == note.path { return moved?.path }
                return path == moved?.path ? nil : path
            }
        }
        let icon = shortcuts.icons.removeValue(forKey: note.path)
        if let moved { shortcuts.icons[moved.path] = icon }
        if shortcuts != previous {
            do { _ = try saveShortcuts(shortcuts, original: marks) }
            catch { throw Problem.message("笔记操作已完成，但快捷方式未更新。请刷新并检查收藏和置顶。") }
        }
        return moved
    }

    func promote(_ note: Note) throws -> Note {
        guard note.standalone, note.tasks.count == 1, let task = note.tasks.first,
              let id = task.schedule?.id, note.filename == id + ".mwtask" else {
            throw Problem.message("待办来源无效")
        }
        let source = try location(note.path)
        guard try coordinated(source, writing: false, { try self.read($0, bytes: self.limit) }) == Data(note.raw.utf8)
        else { throw Problem.message("待办已变化，请刷新。") }
        let inventory = try scan()
        let matches = inventory.notes.filter { $0.taskDocumentID == id }
        guard matches.count <= 1 else { throw Problem.message("该任务关联了多篇文档，请检查文档库。") }
        if let existing = matches.first { return existing }
        let name = "task-\(id).md"
        guard !inventory.unavailable.contains(where: { $0.hasSuffix(name) || $0.hasSuffix(name + ".icloud") })
        else { throw Problem.message("请等待 iCloud 下载完成。") }
        var title = task.title
        while title.utf16.count > 1024 { title.removeLast() }
        return try save("Inbox/" + name, text: note.rendered("", title: title, labels: task.schedule?.tags ?? []))
    }

    func addImage(_ data: Data) throws -> String {
        guard data.count <= 20 * limit else { throw Problem.message("图片不能超过 20 MiB") }
        let path = "assets/image-" + uid() + ".png"
        try coordinated(location(path, create: true), writing: true) { try data.write(to: $0, options: .withoutOverwriting) }
        return path
    }

    func image(_ path: String) throws -> Data {
        guard path.wholeMatch(of: #/assets\/image-[a-f0-9-]+\.png/#) != nil else { throw Problem.message("图片路径无效") }
        return try coordinated(location(path), writing: false) { try self.read($0, bytes: self.limit * 20) }
    }
}
