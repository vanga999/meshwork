import SwiftUI

struct ReadingCapture: View {
    let subscription: Bool
    let added: (FeedResult) async throws -> Void
    @EnvironmentObject private var space: Workspace
    @Environment(\.dismiss) private var dismiss
    @State private var link = ""
    @State private var title = ""
    @State private var author = ""
    @State private var text = ""
    @State private var busy = false
    @State private var problem: String?

    var body: some View {
        Form {
            Section(subscription ? "HTTPS 订阅地址" : "文章链接") {
                TextField("https://", text: $link).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                Button(subscription ? "添加订阅" : "提取正文") { Task { await fetch() } }.disabled(busy || link.isEmpty)
                if busy { ProgressView() }
            }
            if let problem { Text(problem).foregroundStyle(MW.accent) }
            if !subscription {
                Section("预览或手动填写") {
                    TextField("标题", text: $title)
                    TextField("作者或公众号", text: $author)
                    TextEditor(text: $text).frame(minHeight: 240)
                }
                Text("文字和来源将保存至文档库的 Reading/Articles。").font(.footnote)
            }
        }
        .navigationTitle(subscription ? "添加订阅" : "剪藏文章").navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
            if !subscription {
                ToolbarItem(placement: .confirmationAction) {
                    Button("保存") {
                        busy = true
                        Task {
                            defer { busy = false }
                            do {
                                try await space.clipArticle(ReadingArticle(title: title, author: author, body: text, url: link))
                                dismiss()
                            } catch { problem = error.localizedDescription }
                        }
                    }.disabled(busy || title.isEmpty || text.isEmpty || link.isEmpty)
                }
            }
        }
    }

    private func fetch() async {
        busy = true
        problem = nil
        defer { busy = false }
        do {
            guard var components = URLComponents(string: link.trimmingCharacters(in: .whitespacesAndNewlines)) else { throw Problem.message("无效网址") }
            components.fragment = nil
            guard let source = readingURL(components.string ?? "") else { throw Problem.message("请输入 HTTPS 地址。") }
            link = source.absoluteString
            if subscription {
                let result = try await ReadingParser().feed(link)
                try await added(result)
                dismiss()
            } else {
                let article = try await ReadingParser().article(link)
                title = article.title
                author = article.author
                text = article.body
            }
        } catch { problem = subscription ? "订阅失败，请检查 RSS、Atom 或 JSON Feed 地址。" : "无法提取，请复制原文并在下方手动填写。" }
    }
}

struct ArticleReader: View {
    @State var article: ReadingArticle
    @State var bookmarked: Bool
    let toggle: (() -> Void)?
    @EnvironmentObject private var space: Workspace
    @Environment(\.dismiss) private var dismiss
    @State private var busy = false
    @State private var saved = false
    @State private var problem: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                Text(article.title).font(.title.bold())
                Text(article.author).font(.subheadline).foregroundStyle(.secondary)
                if let problem { Text(problem).foregroundStyle(MW.accent) }
                if busy { ProgressView() }
                Text(article.body).font(.body).lineSpacing(7).textSelection(.enabled)
                if let url = readingURL(article.url ?? "") { Link("打开原文 ↗", destination: url) }
            }.frame(maxWidth: 720, alignment: .leading).padding(20)
        }
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button("完成") { dismiss() } }
            ToolbarItemGroup(placement: .primaryAction) {
                if article.feed != nil && article.url != nil {
                    Button("全文") { Task { await load() } }.disabled(busy)
                    Button(saved ? "已剪藏" : "剪藏") {
                        Task {
                            await load()
                            guard problem == nil else { return }
                            do { try await space.clipArticle(article); saved = true }
                            catch { problem = error.localizedDescription }
                        }
                    }.disabled(busy || saved)
                }
                if let toggle { Button { toggle(); bookmarked.toggle() } label: {
                    Image(systemName: bookmarked ? "bookmark.fill" : "bookmark")
                }.accessibilityLabel("稍后阅读") }
            }
        }
        .task { if article.body.isEmpty { await load() } }
    }

    private func load() async {
        busy = true
        problem = nil
        defer { busy = false }
        do {
            if let url = article.url {
                let result = try await ReadingParser().article(url)
                if result.body.count > article.body.count { article.body = result.body }
            } else if let feed = article.feed {
                let result = try await ReadingParser().feed(feed)
                guard let match = result.items.first(where: { $0.key == article.key }) else { throw Problem.message("订阅源已不含此条目。") }
                article.body = match.body
            }
        } catch { problem = "暂时无法获取全文，请检查网络或打开原文。" }
    }
}
