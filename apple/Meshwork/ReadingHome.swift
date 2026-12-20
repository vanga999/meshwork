import SwiftUI
import UniformTypeIdentifiers
import PDFKit

private enum ReadingTab: String, CaseIterable {
    case books = "书架", feeds = "订阅", clips = "网页剪藏", later = "稍后阅读"
}

private enum ReadingSheet: Identifiable {
    case book(LibraryBook), article(ReadingArticle), subscribe, clip
    var id: String {
        switch self {
        case .book(let book): book.id
        case .article(let article): article.id
        case .subscribe: "subscribe"
        case .clip: "clip"
        }
    }
}

struct ReadingHome: View {
    @EnvironmentObject var space: Workspace
    @Environment(\.scenePhase) private var phase
    let files: Files
    @State private var tab = ReadingTab.books
    @State private var books = [LibraryBook]()
    @State private var feeds = FeedIndex()
    @State private var articles = [ReadingArticle]()
    @State private var later = [ReadingArticle]()
    @State private var sheet: ReadingSheet?
    @State private var deleting: LibraryBook?
    @State private var importing = false
    @State private var busy = false
    @State private var query = ""
    @State private var source = ""
    @State private var archived = false
    @State private var unread = false
    @State private var warning: String?
    @State private var refreshID = 0
    private var laterKey: String { "reading.later." + files.root.path }
    private var clips: [ReadingArticle] { space.documents.compactMap(ReadingArticle.webClip) }

    private var shownBooks: [LibraryBook] {
        books.filter { book in
            let visible = tab == .later ? book.later == true && book.archived != true : (book.archived == true) == archived
            return visible && (query.isEmpty || (book.title + book.author).localizedCaseInsensitiveContains(query))
        }
    }

    private var shownArticles: [ReadingArticle] {
        let values: [ReadingArticle]
        switch tab {
        case .books: values = []
        case .clips: values = clips
        case .later:
            values = later.compactMap { ref in
                if ref.noteID != nil { return clips.first { $0.id == ref.id } }
                return articles.first { $0.id == ref.id } ?? ref
            }
        case .feeds:
            values = articles.filter { item in
                (source.isEmpty || item.feed == source) && (!unread || item.mark.map { !feeds.read.contains($0) } == true)
            }
        }
        return values.filter { query.isEmpty || ($0.title + $0.author + $0.body).localizedCaseInsensitiveContains(query) }
    }

    var body: some View {
        VStack(spacing: 12) {
            HStack {
                Text("阅读").font(.title.bold())
                Spacer()
                if busy { ProgressView() }
                controls
            }
            Picker("阅读分类", selection: $tab) {
                ForEach(ReadingTab.allCases, id: \.self) { Text($0.rawValue) }
            }.pickerStyle(.segmented)
            HStack(spacing: 6) {
                Image(systemName: "magnifyingglass").foregroundStyle(MW.muted)
                TextField("搜索" + tab.rawValue, text: $query)
                if !query.isEmpty { Button { query = "" } label: { Image(systemName: "xmark.circle.fill") } }
            }.padding(10).background(MW.raised, in: RoundedRectangle(cornerRadius: 12))
            if let warning {
                Text(warning).foregroundStyle(MW.accent).font(.footnote).frame(maxWidth: .infinity, alignment: .leading)
            }
            ScrollView {
                if tab == .books || tab == .later { shelf }
                if tab != .books { articleRows }
                if !busy && (tab != .books && tab != .later || shownBooks.isEmpty) && shownArticles.isEmpty {
                    ContentUnavailableView(emptyTitle, systemImage: tab == .books ? "books.vertical" : "newspaper",
                         description: Text(emptyHint)).padding(.top, 45)
                }
            }.refreshable { await space.refresh(); await load() }
        }
        .padding(.horizontal, 16).padding(.top, 10)
        .task {
            if let data = UserDefaults.standard.data(forKey: laterKey) {
                later = (try? JSONDecoder().decode([ReadingArticle].self, from: data)) ?? []
            }
            await load()
            #if DEBUG && targetEnvironment(simulator)
            let args = ProcessInfo.processInfo.arguments
            if args.contains("-MeshworkSample") && args.contains("-ReadingPreview") {
                if let first = books.first(where: { args.contains("-Open" + $0.format) }) { sheet = .book(first) }
                if args.contains("-ShowClips") { tab = .clips }
                if args.contains("-LiveReadingFeed") { tab = .feeds }
            }
            #endif
        }
        .task(id: tab) {
            guard tab == .feeds else { return }
            while !Task.isCancelled {
                do { try await Task.sleep(for: .seconds(900)) } catch { return }
                if phase == .active && sheet == nil && !busy { await load() }
            }
        }
        .onChange(of: tab) { _, next in
            query = ""; warning = nil
            if next != .feeds { articles = [] }
            Task { await load() }
        }
        .onChange(of: phase) { _, value in
            if value == .active && sheet == nil { Task { await load() } }
        }
        .confirmBookDeletion($deleting, files: files) {
            Task { await load(fetch: false) }
        } failed: { warning = $0 }
        .fileImporter(isPresented: $importing, allowedContentTypes: [.pdf, UTType(filenameExtension: "epub") ?? .data]) { result in
            if case let .success(url) = result { Task { await addBook(url) } }
        }
        .fullScreenCover(item: $sheet, onDismiss: { Task { await load(fetch: false) } }) { action in
            NavigationStack {
                switch action {
                case .book(let book):
                    BookReader(files: files, book: book)
                case .article(let article):
                    ArticleReader(article: article, bookmarked: later.contains { $0.id == article.id }, toggle: { toggle(article) })
                case .subscribe:
                    ReadingCapture(subscription: true) { result in
                        feeds = try await files.feeds { index in
                            index.sources.removeAll { $0.url == result.source.url }
                            index.sources.append(result.source)
                        }
                        source = result.source.url
                        articles.removeAll { $0.feed == source }
                        articles.insert(contentsOf: result.items, at: 0)
                    }
                case .clip:
                    ReadingCapture(subscription: false) { _ in }
                }
            }.tint(MW.accent).errors()
        }
    }

    private var emptyTitle: String {
        if !query.isEmpty { return "未找到匹配内容" }
        switch tab {
        case .books: return archived ? "没有已归档的书" : "书架为空"
        case .feeds: return "暂无文章"
        case .later: return "稍后阅读为空"
        case .clips: return "保存值得重读的文章"
        }
    }
    private var emptyHint: String {
        switch tab {
        case .books: "导入 PDF、EPUB，或下拉刷新同步的书架。"
        case .feeds: "添加 HTTPS 订阅源或下拉刷新。"
        case .later: "在书籍或文章中点按书签。"
        case .clips: "点按右上角加号，粘贴文章链接。"
        }
    }

    @ViewBuilder private var controls: some View {
        switch tab {
        case .books:
            Button { archived.toggle() } label: { Image(systemName: archived ? "archivebox.fill" : "archivebox") }
                .accessibilityLabel(archived ? "返回书架" : "已归档").frame(width: 40)
            IconAction(name: "导入书籍", icon: "plus", filled: true) { importing = true }.disabled(busy)
        case .feeds:
            Menu {
                Toggle("仅未读", isOn: $unread)
                Picker("订阅源", selection: $source) {
                    Text("全部订阅").tag("")
                    ForEach(feeds.sources) { Text($0.title).tag($0.url) }
                }
                if !source.isEmpty {
                    Button("取消订阅", role: .destructive) {
                        let url = source
                        Task {
                            do {
                                feeds = try await files.feeds { $0.sources.removeAll { $0.url == url } }
                                articles.removeAll { $0.feed == url }
                                source = ""
                            } catch { warning = error.localizedDescription }
                        }
                    }
                }
            } label: { Image(systemName: "line.3.horizontal.decrease.circle").frame(width: 44, height: 44) }
            IconAction(name: "添加订阅", icon: "plus", filled: true) { sheet = .subscribe }.disabled(busy)
        case .clips:
            IconAction(name: "剪藏文章", icon: "plus", filled: true) { sheet = .clip }
        case .later: EmptyView()
        }
    }

    private var shelf: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 132, maximum: 190), spacing: 16)], spacing: 20) {
            ForEach(shownBooks) { book in
                Button { sheet = .book(book) } label: {
                    VStack(alignment: .leading, spacing: 7) {
                        ZStack {
                            Rectangle().fill(MW.raised).aspectRatio(0.72, contentMode: .fit)
                            if let cover = book.cover, let data = Data(base64Encoded: String(cover.dropFirst(23))),
                               let image = UIImage(data: data) {
                                Image(uiImage: image).resizable().scaledToFit()
                            } else {
                                VStack(spacing: 12) {
                                    Image(systemName: "book").font(.title)
                                    Text(book.title).font(.headline).lineLimit(4).multilineTextAlignment(.center)
                                }.padding().foregroundStyle(MW.accent)
                            }
                        }.clipShape(RoundedRectangle(cornerRadius: 10))
                        Text(book.title).font(.subheadline.bold()).lineLimit(1)
                        Text("\(book.format) · \(book.page) / \(book.count)").font(.caption).foregroundStyle(MW.muted)
                        ProgressView(value: Double(book.page), total: Double(book.count))
                    }
                }.buttonStyle(.plain)
                .contextMenu {
                    Button("删除书籍", systemImage: "trash", role: .destructive) { deleting = book }
                }
            }
        }
    }

    private var articleRows: some View {
        LazyVStack(alignment: .leading, spacing: 0) {
            ForEach(shownArticles) { article in
                Button {
                    sheet = .article(article)
                    if let mark = article.mark {
                        Task {
                            do { feeds = try await files.feeds { $0.read.insert(mark) } }
                            catch { warning = error.localizedDescription }
                        }
                    }
                } label: {
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            if let mark = article.mark, !feeds.read.contains(mark) { Circle().fill(MW.accent).frame(width: 7, height: 7) }
                            Text(article.title).font(.headline).lineLimit(2)
                        }
                        Text(article.author.isEmpty ? (article.feed ?? article.url ?? "") : article.author).font(.caption).foregroundStyle(MW.muted).lineLimit(1)
                        if !article.body.isEmpty { Text(String(article.body.prefix(150))).font(.subheadline).lineLimit(2).foregroundStyle(MW.muted) }
                    }.padding(.vertical, 14).frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
                }.buttonStyle(.plain)
                Divider()
            }
        }
    }

    private func toggle(_ article: ReadingArticle) {
        if later.contains(where: { $0.id == article.id }) { later.removeAll { $0.id == article.id } }
        else { later.insert(article.reference, at: 0) }
        UserDefaults.standard.set(try? JSONEncoder().encode(later), forKey: laterKey)
    }

    @MainActor private func load(fetch: Bool = true) async {
        refreshID += 1
        let token = refreshID
        busy = true
        defer { if token == refreshID { busy = false } }
        do {
            let result = try await files.bookList()
            guard token == refreshID else { return }
            books = result.books
            warning = result.skipped.isEmpty ? nil : "有 \(result.skipped.count) 本书的信息尚未下载或格式异常。"
        } catch { warning = error.localizedDescription }
        guard tab == .feeds else { return }
        do {
            let state = try await files.feeds()
            guard token == refreshID else { return }
            feeds = state
            if !feeds.sources.contains(where: { $0.url == source }) { source = "" }
            guard fetch else { return }
            let parser = ReadingParser()
            var next = [ReadingArticle]()
            for subscription in state.sources {
                guard token == refreshID, !Task.isCancelled else { return }
                do { next += try await parser.feed(subscription.url).items }
                catch {
                    guard token == refreshID else { return }
                    next += articles.filter { $0.feed == subscription.url }
                    warning = "\(subscription.title) 刷新失败，\(error.localizedDescription)"
                }
                guard token == refreshID else { return }
                articles = next.sorted { ($0.date ?? 0) > ($1.date ?? 0) }
            }
            if state.sources.isEmpty { articles = [] }
        } catch { warning = error.localizedDescription }
    }

    @MainActor private func addBook(_ url: URL) async {
        busy = true
        defer { busy = false }
        do {
            let access = url.startAccessingSecurityScopedResource()
            defer { if access { url.stopAccessingSecurityScopedResource() } }
            let data = try await Task.detached {
                guard let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize, size <= 200 << 20 else {
                    throw Problem.message("书籍不能超过 200 MiB。")
                }
                return try Data(contentsOf: url)
            }.value
            let title = url.deletingPathExtension().lastPathComponent
            let book: LibraryBook
            if url.pathExtension.lowercased() == "epub" {
                let epub = try await ReadingParser().epub(data)
                book = LibraryBook(format: "EPUB", title: epub.title.isEmpty ? title : epub.title, author: epub.author,
                                   chapters: epub.chapters, count: epub.pages.count)
            } else {
                guard let pdf = PDFDocument(data: data), pdf.pageCount > 0, !pdf.isLocked else { throw Problem.message("无法打开 PDF。") }
                let image = pdf.page(at: 0)?.thumbnail(of: CGSize(width: 220, height: 320), for: .mediaBox)
                let cover = image?.jpegData(compressionQuality: 0.75).map { "data:image/jpeg;base64," + $0.base64EncodedString() }
                book = LibraryBook(format: "PDF", title: title, author: "", cover: cover, count: pdf.pageCount)
            }
            guard space.files === files else { throw Problem.message("文档库已切换。") }
            try await files.importBook(book, data: data)
            archived = false
            await load()
        } catch { space.message = error.localizedDescription }
    }
}
