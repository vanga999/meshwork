#if DEBUG && targetEnvironment(simulator)
import UIKit
import PDFKit

@MainActor func readingDemo(_ files: Files) async throws {
    if ProcessInfo.processInfo.arguments.contains("-LiveReadingFeed") {
        _ = try await files.feeds { $0.sources = [Subscription(url: "https://blog.google/technology/ai/rss/", title: "Google AI", group: nil)] }
    }
    let parser = ReadingParser()
    let feed: FeedResult = try await parser.parse("return JSON.stringify(ReadingParser.parseFeed(input,sourceURL,()=>''))",
        text: "<rss><channel><title>技术</title><item><guid>one</guid><title>调度系统</title><description>示例</description></item></channel></rss>", url: "https://example.org/feed")
    assert(feed.items.first?.key == "one")
    let draft: ReadingArticle = try await parser.parse("return JSON.stringify(ReadingParser.extract(input,sourceURL))",
        text: "<h1 id='activity-name'>工程笔记</h1><div id='js_content'><p>文章正文</p></div>", url: "https://mp.weixin.qq.com/s/demo")
    assert(draft.body == "文章正文")
    let path = "Reading/Articles/" + uid() + ".md"
    let clip = try await files.save(path, text: Note(path,"").rendered("<https://example.org/demo>\n2026-01-01T00:00:00Z\n> 技术周刊\n\n> 文章正文", title: draft.title))
    assert(ReadingArticle.webClip(clip)?.body == draft.body)
    let input = FileManager.default.temporaryDirectory.appendingPathComponent("sample.epub")
    if let data = try? Data(contentsOf: input) {
        let ebook = try await parser.epub(data)
        try await files.importBook(LibraryBook(format: "EPUB", title: ebook.title, author: ebook.author,
                                               chapters: ebook.chapters, count: ebook.pages.count), data: data)
    }
    let renderer = UIGraphicsPDFRenderer(bounds: CGRect(x: 0, y: 0, width: 500, height: 700))
    let data = renderer.pdfData { context in
        for n in 1...3 {
            context.beginPage()
            "阅读与批注  ·  \(n)".draw(at: CGPoint(x: 32, y: 50), withAttributes: [.font: UIFont.boldSystemFont(ofSize: 32)])
            "从同一份文档库继续阅读。".draw(at: CGPoint(x: 32, y: 130), withAttributes: [.font: UIFont.systemFont(ofSize: 20)])
        }
    }
    var book = LibraryBook(format: "PDF", title: "跨设备阅读", author: "Meshwork", count: 3)
    try await files.importBook(book, data: data)
    let revision = book.revision
    book.page = 2
    book.revision = uid()
    try await files.updateBook(book, previous: revision)
}
#endif
