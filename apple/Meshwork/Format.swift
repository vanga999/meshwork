import Foundation
import CryptoKit

enum Problem: LocalizedError {
    case message(String)
    var errorDescription: String? { if case .message(let message) = self { return message }; return nil }
}

func uid() -> String { UUID().uuidString.lowercased() }

func stamp(_ date: Date, _ format: String = "yyyy-MM-dd") -> String {
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.calendar = Calendar(identifier: .gregorian)
    f.dateFormat = format
    return f.string(from: date)
}

func dateValue(_ value: String, _ format: String = "yyyy-MM-dd") -> Date? {
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.calendar = Calendar(identifier: .gregorian)
    f.dateFormat = format
    guard let date = f.date(from: value), stamp(date, format) == value else { return nil }
    return date
}

func json<T: Encodable>(_ value: T) throws -> String {
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.withoutEscapingSlashes, .sortedKeys]
    return String(decoding: try encoder.encode(value), as: UTF8.self)
}

func meetingFile(_ calendar: String, _ occurrence: String) throws -> String {
    SHA256.hash(data: Data(try json([calendar, occurrence]).utf8)).prefix(16)
        .map { String(format: "%02x", $0) }.joined() + ".md"
}

private func validTag(_ tag: String) -> Bool {
    tag.utf16.count <= 64 && tag.wholeMatch(of: #/[\p{L}\p{N}_-][\p{L}\p{M}\p{N}_ -]*/#) != nil
}

struct Schedule: Codable, Equatable {
    var id = uid()
    var plan: String?
    var due: String?
    var time: String?
    var tags: [String]?

    func markerJSON() throws -> String {
        guard tags?.allSatisfy(validTag) != false else {
            throw Problem.message("标签限 64 字，可用文字、数字、空格、下划线和连字符。")
        }
        return (try json(self)).replacingOccurrences(of: "--", with: "\\u002d\\u002d")
    }

    static func parse(_ raw: String) -> Schedule? {
        let data = Data(raw.utf8)
        guard let fields = try? JSONSerialization.jsonObject(with: data) as? [String:Any],
              Set(fields.keys).isSubset(of: ["id","plan","time","due","tags"]),
              !fields.values.contains(where: { $0 is NSNull }),
              let s = try? JSONDecoder().decode(Self.self, from: data), UUID(uuidString: s.id) != nil,
              s.tags?.allSatisfy(validTag) != false,
              [s.plan,s.due].compactMap({ $0 }).allSatisfy({ dateValue($0) != nil }),
              s.time == nil || (s.plan != nil && dateValue(s.time ?? "", "HH:mm") != nil)
        else { return nil }
        return s
    }
}

struct Todo: Identifiable {
    let line: Int
    let prefix: String
    let done: Bool
    let title: String
    let schedule: Schedule?
    var tagLine: String { (schedule?.tags ?? []).map { "#" + $0 }.joined(separator: "  ") }

    func matches(_ query: String) -> Bool {
        let term = query.trimmingCharacters(in: .whitespacesAndNewlines)
        return term.isEmpty || title.localizedCaseInsensitiveContains(term) || tagLine.localizedCaseInsensitiveContains(term)
    }
    var id: Int { line }

    static func parse(_ body: String) -> [Todo] {
        var fence = ""
        var items = [Todo]()
        for (i, raw) in body.components(separatedBy: "\n").enumerated() {
            let line = raw.trimmingCharacters(in: .newlines)
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            if trimmed.hasPrefix("~~~") || trimmed.hasPrefix("```") {
                let code = String(trimmed.prefix { $0 == trimmed.first })
                if fence.isEmpty { fence = code }
                else if code.hasPrefix(fence), code == trimmed { fence = "" }
                continue
            }
            guard fence.isEmpty, let match = line.firstMatch(of: #/^(\s*[-*+] \[)([ xX])\]\s+(.+)/#) else { continue }
            var title = String(match.3).trimmingCharacters(in: .whitespaces)
            var schedule: Schedule?
            if let m = title.firstMatch(of: #/ <!--mw:(\{[^{}]*\})-->$/#),
               let s = Schedule.parse(String(m.1)) {
                title = String(title[..<m.range.lowerBound]).trimmingCharacters(in: .whitespaces)
                schedule = s
            }
            if !title.isEmpty {
                items.append(Todo(line: i, prefix: String(match.1), done: match.2 != " ", title: title, schedule: schedule))
            }
        }
        return items
    }

    func changed(_ body: String, schedule new: Schedule? = nil) throws -> String {
        var lines = body.components(separatedBy: "\n")
        guard lines.indices.contains(line), lines[line].hasPrefix(prefix) else { throw Problem.message("待办已变化，请重新打开。") }
        if let new {
            var text = lines[line]
            if schedule != nil, let r = text.range(of: " <!--mw:", options: .backwards) {
                text = String(text[..<r.lowerBound]) + String(text.reversed().prefix { $0.isWhitespace }.reversed())
            }
            let suffix = String(text.reversed().prefix { $0.isWhitespace }.reversed())
            lines[line] = String(text.dropLast(suffix.count)) + " <!--mw:" + (try new.markerJSON()) + "-->" + suffix
        } else {
            lines[line] = prefix + (done ? " " : "x") + lines[line].dropFirst(prefix.count + 1)
        }
        return lines.joined(separator: "\n")
    }
}

struct Note: Identifiable {
    let path: String
    let raw: String
    var modified: Date
    var body: String
    var custom: String?
    var tags = [String]()
    let tasks: [Todo]
    var id: String { path }
    var folder: String { (path as NSString).deletingLastPathComponent }
    var filename: String { (path as NSString).lastPathComponent }
    var standalone: Bool { path.hasSuffix(".mwtask") }
    var taskDocumentID: String? {
        guard let match = filename.wholeMatch(of: #/task-([a-f0-9-]{36})\.md/#),
              UUID(uuidString: String(match.1)) != nil else { return nil }
        return String(match.1)
    }
    // Match desktop recentNotes: legacy Inbox task captures are not documents.
    var isRecentNote: Bool {
        if standalone { return false }
        guard custom == nil, tags.isEmpty,
              let match = path.wholeMatch(of: #/Inbox\/[0-9]{4}-[0-9]{2}-[0-9]{2} [^\/]+ ([a-f0-9]{8})\.md/#),
              !body.trimmingCharacters(in: .whitespacesAndNewlines).contains("\n"),
              let id = tasks.first?.schedule?.id else { return true }
        return !id.hasPrefix(match.1)
    }
    var meeting: Bool { filename.wholeMatch(of: #/[0-9a-f]{32}\.md/#) != nil }
    var title: String {
        if standalone { return tasks.first?.title ?? filename }
        if meeting, body.hasPrefix("# ") { return String(body.dropFirst(2).prefix { !$0.isNewline }) }
        return custom ?? (filename as NSString).deletingPathExtension
    }

    init(_ path: String, _ raw: String, modified: Date = .now) {
        self.path = path
        self.raw = raw
        self.modified = modified
        var text = raw
        if let m = text.firstMatch(of: #/\R<!--meshwork-tags: (\[[^\r\n]*\])-->\R?\z/#),
           let tags = try? JSONDecoder().decode([String].self, from: Data(m.1.utf8)) {
            self.tags = tags
            text.removeSubrange(m.range)
        }
        if let m = text.firstMatch(of: #/\R<!--meshwork-title: ("[^\r\n]*")-->\R?\z/#),
           let title = try? JSONDecoder().decode(String.self, from: Data(m.1.utf8)) {
            custom = title
            text.removeSubrange(m.range)
        }
        body = text
        tasks = Todo.parse(text)
    }

    // Markdown block boundaries are attributes, not spaces in the character view.
    static func listSummary(_ body: String) -> String {
        let source = String(body.prefix(4096))
            .replacing(#/^# [^\r\n]*\R/#, with: "")
            .replacing(#/(?m)^([ \t]*(?:[-*+]|[0-9]+[.)])[ \t]+)\[[ xX]\][ \t]+/#) { String($0.1) }
            .replacing(#/ <!--mw:\{[^{}]*\}-->/#, with: "")
            .replacing(#/<span style="[^"\r\n]+">([^\r\n]*?)<\/span>/#) { String($0.1) }
        guard let parsed = try? AttributedString(markdown: source) else { return "" }
        var result = ""
        var block: Int?
        for run in parsed.runs {
            let id = run.presentationIntent?.components.first?.identity
            if id != block {
                result += " "
                block = id
            }
            result += String(parsed[run.range].characters)
        }
        return String(result.split(whereSeparator: \.isWhitespace).joined(separator: " ").prefix(100))
    }

    func rendered(_ text: String, title: String? = nil, labels: [String]? = nil) throws -> String {
        if title == nil && labels == nil { return text + raw.dropFirst(body.count) }
        var result = text
        let eol = raw.contains("\r\n") ? "\r\n" : "\n"
        if let name = title ?? custom {
            guard name.utf16.count <= 1024, !name.contains(where: \.isNewline) else { throw Problem.message("标题过长或含换行。") }
            let encoded = try json(name).replacingOccurrences(of: "-", with: "\\u002d").replacingOccurrences(of: "<", with: "\\u003c")
            result += eol + "<!--meshwork-title: " + encoded + "-->" + eol
        }
        let values = labels ?? tags
        if !values.isEmpty {
            guard values.allSatisfy(validTag) else {
                throw Problem.message("标签限 64 字，可用文字、数字、空格、下划线和连字符。")
            }
            result += eol + "<!--meshwork-tags: " + (try json(values)).replacingOccurrences(of: "--", with: "\\u002d\\u002d") + "-->" + eol
        }
        return result
    }

    func checkTaskLinks(_ updated: String) throws {
        let before = tasks.compactMap { $0.schedule?.id }.sorted()
        let after = Todo.parse(updated).compactMap { $0.schedule?.id }.sorted()
        guard before == after else {
            throw Problem.message("待办的时钟标记必须保留在原待办行末。请修正后重试，或另存无关联副本。")
        }
    }
}
