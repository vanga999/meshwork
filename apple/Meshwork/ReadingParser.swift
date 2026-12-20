import Foundation
import WebKit
import PDFKit

struct ReflowBook: Decodable {
    var title: String, author: String, pages: [String], chapters: [BookChapter]
}

struct ReadingArticle: Codable, Identifiable {
    var title: String, author: String, body: String
    var url: String?
    var feed: String?, key: String?
    var date: Double?
    var noteID: String?
    var id: String { noteID ?? (feed ?? "") + "\n" + (key ?? url ?? title) }
    var mark: ReadKey? {
        guard let feed, let key else { return nil }
        return ReadKey(feed: feed, key: key)
    }
    var reference: ReadingArticle {
        var result = self
        result.body = ""
        return result
    }
    static func webClip(_ note: Note) -> ReadingArticle? {
        guard note.folder == "Reading/Articles" else { return nil }
        let id = String(note.filename.dropLast(3))
        let lines = note.body.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n")
        guard UUID(uuidString: id) != nil, lines.count >= 5, lines[0].hasPrefix("<"), lines[0].hasSuffix(">") else { return nil }
        let url = String(lines[0].dropFirst().dropLast())
        func unquote(_ s: String) -> String { s.hasPrefix("> ") ? String(s.dropFirst(2)) : s }
        return ReadingArticle(title: note.title, author: unquote(lines[2]), body: lines.dropFirst(4).map(unquote).joined(separator: "\n"),
                              url: url, date: note.modified.timeIntervalSince1970 * 1000, noteID: id)
    }
}

struct FeedResult: Decodable {
    var source: Subscription
    var items: [ReadingArticle]
}

func readingURL(_ text: String) -> URL? {
    guard let url = URL(string: text.trimmingCharacters(in: .whitespacesAndNewlines)),
          url.scheme?.lowercased() == "https", url.user == nil, url.password == nil,
          url.port == nil || url.port == 443, let host = url.host?.lowercased(),
          host.wholeMatch(of: #/[a-z0-9.-]+\.[a-z]{2,}/#) != nil,
          !["local","localhost","lan","home","internal","arpa"].contains(String(host.split(separator: ".").last ?? "")) else { return nil }
    return url
}

private final class ArticleRequest: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(readingURL(request.url?.absoluteString ?? "") == nil ? nil : request)
    }

    static func fetch(_ source: String) async throws -> String {
        guard let url = readingURL(source) else { throw Problem.message("请输入公开的 HTTPS 链接。") }
        let config = URLSessionConfiguration.ephemeral
        config.urlCache = nil
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        config.timeoutIntervalForResource = 20
        let session = URLSession(configuration: config, delegate: ArticleRequest(), delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        let (bytes, response) = try await session.bytes(from: url)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw Problem.message("无法访问原文或订阅源。") }
        var data = Data()
        for try await byte in bytes {
            guard data.count < 8 << 20 else { throw Problem.message("网页超过 8 MiB。") }
            data.append(byte)
        }
        guard let text = String(data: data, encoding: .utf8) else { throw Problem.message("无法解码网页。") }
        return text
    }
}

// Reuse desktop pagination and feed keys. Only packaged code runs in WebKit.
// HTML and compressed data are arguments, never executed or loaded as a page.
@MainActor final class ReadingParser {
    private let engine: WKWebView
    init() {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        engine = WKWebView(frame: .zero, configuration: configuration)
    }

    func parse<T: Decodable>(_ expression: String, text: String, url: String = "") async throws -> T {
        guard let file = Bundle.main.url(forResource: "ReadingParser", withExtension: "txt") else {
            throw Problem.message("缺少阅读解析组件。")
        }
        let code = try String(contentsOf: file, encoding: .utf8)
        let setup = """
        if (!document.querySelector('meta')) {
            const meta = document.createElement('meta')
            meta.httpEquiv = "Content-Security-Policy"
            meta.content = "default-src 'none'; base-uri 'none'"
            document.head.appendChild(meta)
        }
        """
        let result = try await engine.callAsyncJavaScript(setup + "\n" + code + "\n" + expression,
            arguments: ["input":text, "sourceURL":url], in: nil, contentWorld: .defaultClient)
        guard let string = result as? String else { throw Problem.message("无法解析内容。") }
        return try JSONDecoder().decode(T.self, from: Data(string.utf8))
    }

    func epub(_ data: Data) async throws -> ReflowBook {
        guard data.count <= 64 << 20 else { throw Problem.message("移动端暂支持 64 MiB 以内的 EPUB。") }
        return try await parse("""
            const {pages,title,author,chapters} = ReadingParser.epub(Uint8Array.from(atob(input), c=>c.charCodeAt(0)))
            return JSON.stringify({pages,title,author,chapters})
            """, text: data.base64EncodedString())
    }

    func feed(_ source: String) async throws -> FeedResult {
        let text = try await ArticleRequest.fetch(source)
        return try await parse("return JSON.stringify(ReadingParser.parseFeed(input,sourceURL,()=>''))", text: text, url: source)
    }

    func article(_ source: String) async throws -> ReadingArticle {
        let text = try await ArticleRequest.fetch(source)
        var article: ReadingArticle = try await parse("return JSON.stringify(ReadingParser.extract(input,sourceURL))", text: text, url: source)
        guard !article.body.isEmpty else { throw Problem.message("无法提取正文，请手动粘贴。") }
        article.url = source
        return article
    }
}

extension Workspace {
    func clipArticle(_ article: ReadingArticle) async throws {
        guard let url = article.url, readingURL(url) != nil, !article.body.isEmpty, !article.title.isEmpty else {
            throw Problem.message("请填写 HTTPS 链接、标题和正文。")
        }
        guard !documents.contains(where: { ReadingArticle.webClip($0)?.url == url }) else {
            throw Problem.message("文章已在网页剪藏中。")
        }
        let path = "Reading/Articles/" + uid() + ".md"
        let author = article.author.components(separatedBy: .newlines).joined(separator: " ")
        let quoted = article.body.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: .newlines).joined(separator: "\n> ")
        let text = "<\(url)>\n\(Date.now.ISO8601Format())\n> \(author)\n\n> \(quoted)"
        _ = try await save(path, Note(path, "").rendered(text, title: article.title))
    }
}
