import Foundation

struct ReadingMark: Codable, Hashable {
    var page: Int, quote: String, comment: String, offset: Int
}

struct BookChapter: Codable {
    var path: String, title: String, first: Int, offsets: [Int]
}

struct LibraryBook: Codable, Identifiable {
    var version = 1
    var id = uid(), revision = uid()
    var format: String, title: String, author: String
    var date = Date.now.timeIntervalSince1970 * 1000
    var opened: Double?
    var cover: String?
    var chapters: [BookChapter]?
    var position: Double?
    var page = 1
    var count: Int
    var read: Bool?, later: Bool?, star: Bool?, archived: Bool?, tags: String?
    var clips = [ReadingMark]()

    var path: String { "Books/\(id)." + format.lowercased() }
    var metadata: String { "Books/\(id).book.json" }
    func validate() throws {
        guard version == 1, UUID(uuidString: id) != nil, UUID(uuidString: revision) != nil,
              ["PDF","EPUB"].contains(format), (1...9_999_999).contains(count), page >= 1, page <= count,
              title.utf16.count <= 4096, author.utf16.count <= 4096,
              clips.allSatisfy({ $0.page >= 1 && $0.page <= count && $0.offset >= 0 &&
                  $0.quote.utf16.count <= 10000 && $0.comment.utf16.count <= 50000 }) else {
            throw Problem.message("书籍格式或页码无效。")
        }
    }
}

struct Subscription: Codable, Identifiable {
    var url: String, title: String, group: String?
    var id: String { url }
}
struct ReadKey: Hashable, Codable {
    var feed: String, key: String
}
struct FeedIndex: Codable {
    var version = 1
    var sources = [Subscription]()
    var read = Set<ReadKey>()
}

extension Files {
    private func availableReadingFile(_ path: String) throws -> URL? {
        let url = try location(path)
        let manager = FileManager.default
        let placeholder = url.deletingLastPathComponent().appendingPathComponent("." + url.lastPathComponent + ".icloud")
        if manager.fileExists(atPath: placeholder.path) {
            try? manager.startDownloadingUbiquitousItem(at: url)
            throw Problem.message("请在「文件」中下载 \(path) 后重试。")
        }
        guard manager.fileExists(atPath: url.path) else { return nil }
        if try url.resourceValues(forKeys: [.ubiquitousItemDownloadingStatusKey]).ubiquitousItemDownloadingStatus == .notDownloaded {
            try? manager.startDownloadingUbiquitousItem(at: url)
            throw Problem.message("正在下载 \(path)，请稍后刷新。")
        }
        return url
    }

    func bookList() throws -> (books: [LibraryBook], skipped: [String]) {
        let directory = try location("Books")
        guard FileManager.default.fileExists(atPath: directory.path) else { return ([],[]) }
        var books = [LibraryBook](), skipped = [String]()
        for name in try FileManager.default.contentsOfDirectory(atPath: directory.path) {
            if name.hasSuffix(".book.json.icloud") {
                try? FileManager.default.startDownloadingUbiquitousItem(at: directory.appendingPathComponent(String(name.dropFirst().dropLast(7))))
                skipped.append(name)
                continue
            }
            guard name.hasSuffix(".book.json") else { continue }
            do {
                guard let url = try availableReadingFile("Books/" + name) else { continue }
                let data = try coordinated(url, writing: false) { try self.read($0, bytes: 2 << 20) }
                let book = try JSONDecoder().decode(LibraryBook.self, from: data)
                try book.validate()
                guard book.metadata == "Books/" + name else { throw Problem.message("书籍标识不一致") }
                books.append(book)
            } catch { skipped.append(name) }
        }
        return (books.sorted { ($0.opened ?? $0.date) > ($1.opened ?? $1.date) }, skipped)
    }

    func bookData(_ book: LibraryBook) throws -> Data {
        try book.validate()
        guard let url = try availableReadingFile(book.path) else { throw Problem.message("书籍文件尚未同步，请稍后刷新。") }
        return try coordinated(url, writing: false) { try self.read($0, bytes: 200 << 20) }
    }

    func importBook(_ book: LibraryBook, data: Data) throws {
        try book.validate()
        let metadata = try JSONEncoder().encode(book)
        guard metadata.count <= 2 << 20, !data.isEmpty, data.count <= 200 << 20,
              try availableReadingFile(book.metadata) == nil, try availableReadingFile(book.path) == nil else {
            throw Problem.message("书籍已存在或文件过大。")
        }
        let url = try location(book.path, create: true)
        let info = try location(book.metadata)
        try coordinated(url, writing: true) { try data.write(to: $0, options: .withoutOverwriting) }
        do { try coordinated(info, writing: true) { try metadata.write(to: $0, options: .withoutOverwriting) } }
        catch {
            try? coordinated(url, writing: true) { file in
                if try self.read(file, bytes: 200 << 20) == data { try FileManager.default.removeItem(at: file) }
            }
            throw error
        }
    }

    func updateBook(_ value: LibraryBook, previous: String) throws {
        try value.validate()
        guard let url = try availableReadingFile(value.metadata) else { throw Problem.message("未找到书籍信息。") }
        try coordinated(url, writing: true) { file in
            let data = try self.read(file, bytes: 2 << 20)
            let old = try JSONDecoder().decode(LibraryBook.self, from: data)
            guard old.id == value.id, old.version == 1, old.revision == previous, previous != value.revision,
                  old.count == value.count, old.format == value.format else {
                throw Problem.message("其他设备已修改这本书。请重新打开书籍后再试。")
            }
            var object = try JSONSerialization.jsonObject(with: data) as? [String:Any] ?? [:]
            let updates = try JSONSerialization.jsonObject(with: JSONEncoder().encode(value)) as? [String:Any] ?? [:]
            object.merge(updates) { _, new in new }
            let bytes = try JSONSerialization.data(withJSONObject: object)
            guard bytes.count <= 2 << 20 else { throw Problem.message("批注文件过大。") }
            try bytes.write(to: file, options: .atomic)
        }
    }

    func feeds(_ edit: ((inout FeedIndex) -> Void)? = nil) throws -> FeedIndex {
        let path = "meshwork.rss.json"
        let found = try availableReadingFile(path)
        if found == nil && edit == nil { return FeedIndex() }
        let url = try location(path)
        return try coordinated(url, writing: edit != nil) { file in
            var index = FeedIndex()
            if FileManager.default.fileExists(atPath: file.path) {
                index = try JSONDecoder().decode(FeedIndex.self, from: self.read(file, bytes: 16 << 20))
                guard index.version == 1 else { throw Problem.message("不支持的订阅文件版本。") }
            }
            if let edit {
                edit(&index)
                let data = try JSONEncoder().encode(index)
                guard data.count <= 16 << 20 else { throw Problem.message("订阅记录过大。") }
                try data.write(to: file, options: found == nil ? .withoutOverwriting : .atomic)
            }
            return index
        }
    }
}

extension Files {
    // Keep the source and its sidecar together in the provider's Recently Deleted folder.
    func trashBook(_ book: LibraryBook, trash: @escaping (URL) throws -> Void = {
        try FileManager.default.trashItem(at: $0, resultingItemURL: nil)
    }) throws {
        try book.validate()
        guard let metadata = try availableReadingFile(book.metadata),
              let file = try availableReadingFile(book.path) else { throw Problem.message("请先下载完整书籍。") }
        let coordinator = NSFileCoordinator()
        var failure: NSError?
        var result: Result<Void,Error>?
        coordinator.coordinate(writingItemAt: metadata, options: .forMoving,
                               writingItemAt: file, options: .forMoving, error: &failure) { info, data in
            result = Result {
                let manager = FileManager.default
                let raw = try self.read(info, bytes: 2 << 20)
                let record = try JSONDecoder().decode(LibraryBook.self, from: raw)
                let values = try data.resourceValues(forKeys: [.isRegularFileKey,.isSymbolicLinkKey,.ubiquitousItemHasUnresolvedConflictsKey])
                guard info.standardizedFileURL == metadata.standardizedFileURL, data.standardizedFileURL == file.standardizedFileURL,
                      record.id == book.id, record.format == book.format, record.revision == book.revision,
                      values.isRegularFile == true, values.isSymbolicLink != true, values.ubiquitousItemHasUnresolvedConflicts != true else {
                    throw Problem.message("书籍已变化或存在冲突，请刷新后重试。")
                }
                let stage = file.deletingLastPathComponent().appendingPathComponent("Meshwork Book " + uid())
                try manager.createDirectory(at: stage, withIntermediateDirectories: false)
                var moved = [(URL,URL)]()
                do {
                    for item in [info,data] {
                        let target = stage.appendingPathComponent(item.lastPathComponent)
                        try manager.moveItem(at: item, to: target)
                        moved.append((item,target))
                    }
                    try trash(stage)
                } catch {
                    for (old,new) in moved.reversed() {
                        do { try manager.moveItem(at: new, to: old) }
                        catch { throw Problem.message("请在 Books/\(stage.lastPathComponent) 检查未还原的文件。") }
                    }
                    if (try? manager.contentsOfDirectory(atPath: stage.path).isEmpty) == true { try? manager.removeItem(at: stage) }
                    throw error
                }
            }
        }
        if let result { return try result.get() }
        throw failure ?? CocoaError(.fileWriteUnknown) as NSError
    }
}
