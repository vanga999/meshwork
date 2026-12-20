import SwiftUI
import PDFKit

// Observe one-finger horizontal motion alongside PDFKit and UITextView's own gestures.
@MainActor private final class PageSwipe: NSObject, UIGestureRecognizerDelegate {
    var turn: (Int) -> Void = { _ in }

    func attach(to view: UIView) {
        let pan = UIPanGestureRecognizer(target: self, action: #selector(finish(_:)))
        pan.maximumNumberOfTouches = 1
        pan.allowedTouchTypes = [NSNumber(value: UITouch.TouchType.direct.rawValue)]
        pan.cancelsTouchesInView = false
        pan.delegate = self
        view.addGestureRecognizer(pan)
    }

    private func canTurn(_ view: UIView) -> Bool {
        if let pdf = view as? PDFView {
            return pdf.scaleFactor <= pdf.scaleFactorForSizeToFit * 1.02 && pdf.currentSelection?.string?.isEmpty != false
        }
        return (view as? UITextView)?.selectedRange.length == 0
    }

    func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool {
        guard let pan = gesture as? UIPanGestureRecognizer, let view = pan.view, canTurn(view) else { return false }
        let delta = pan.translation(in: view)
        return abs(delta.x) > abs(delta.y) * 1.5
    }

    func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
        true
    }

    @objc private func finish(_ pan: UIPanGestureRecognizer) {
        guard pan.state == .ended, let view = pan.view, canTurn(view) else { return }
        let distance = pan.translation(in: view)
        let speed = pan.velocity(in: view).x
        let flick = abs(distance.x) >= 30 && abs(speed) >= 500 && speed * distance.x > 0
        guard abs(distance.x) > abs(distance.y) * 1.5,
              flick || abs(distance.x) >= min(100, view.bounds.width * 0.18) else { return }
        turn(distance.x < 0 ? 1 : -1)
    }
}

private final class FittedPDF: PDFView {
    var lastSize = CGSize.zero
    var onSelection: ((String,Int) -> Void)?
    override func layoutSubviews() {
        super.layoutSubviews()
        if bounds.size != lastSize {
            lastSize = bounds.size
            autoScales = true
        }
    }
    @objc func changed() {
        let text = currentSelection?.string ?? ""
        let offset = (currentPage?.string as NSString?)?.range(of: text).location ?? 0
        onSelection?(text, offset == NSNotFound ? 0 : offset)
    }
}

private struct DocumentPage: UIViewRepresentable {
    let pdf: PDFDocument
    let page: Int
    let marks: [ReadingMark]
    let selected: (String,Int) -> Void

    let turn: (Int) -> Void
    func makeCoordinator() -> PageSwipe { PageSwipe() }
    func makeUIView(context: Context) -> FittedPDF {
        let view = FittedPDF()
        context.coordinator.attach(to: view)
        view.displayMode = .singlePage
        view.displaysPageBreaks = false
        view.backgroundColor = .secondarySystemBackground
        view.document = pdf
        view.autoScales = true
        NotificationCenter.default.addObserver(view, selector: #selector(FittedPDF.changed), name: .PDFViewSelectionChanged, object: view)
        return view
    }

    func updateUIView(_ view: FittedPDF, context: Context) {
        context.coordinator.turn = turn
        view.onSelection = selected
        guard let target = pdf.page(at: page - 1) else { return }
        if view.currentPage !== target {
            view.go(to: target)
            view.autoScales = true
        }
        let matches = marks.compactMap { mark -> PDFSelection? in
            guard let text = target.string as NSString? else { return nil }
            let range = text.range(of: mark.quote)
            guard range.location != NSNotFound else { return nil }
            let match = target.selection(for: range)
            match?.color = .systemYellow.withAlphaComponent(0.45)
            return match
        }
        view.highlightedSelections = matches
    }
}

private struct ReflowPage: UIViewRepresentable {
    let text: String
    let marks: [ReadingMark]
    let position: Double
    let selected: (String,Int) -> Void
    let turn: (Int) -> Void
    let moved: (Double) -> Void
    final class Delegate: NSObject, UITextViewDelegate {
        let swipe = PageSwipe()
        var parent: ReflowPage
        init(_ parent: ReflowPage) { self.parent = parent }
        func textViewDidChangeSelection(_ view: UITextView) {
            let range = view.selectedRange
            guard range.location != NSNotFound else { return }
            parent.selected((view.text as NSString).substring(with: range),range.location)
        }
        func scrollViewDidEndDecelerating(_ scrollView: UIScrollView) { remember(scrollView) }
        func scrollViewDidEndDragging(_ scrollView: UIScrollView, willDecelerate decelerate: Bool) {
            if !decelerate { remember(scrollView) }
        }
        func remember(_ view: UIScrollView) {
            let height = view.contentSize.height - view.bounds.height
            if height > 0 { parent.moved(min(1,max(0,view.contentOffset.y / height))) }
        }
    }
    func makeCoordinator() -> Delegate { Delegate(self) }
    func makeUIView(context: Context) -> UITextView {
        let view = UITextView()
        view.isEditable = false
        view.backgroundColor = .clear
        view.textContainerInset = UIEdgeInsets(top: 20, left: 16, bottom: 28, right: 16)
        context.coordinator.swipe.attach(to: view)
        view.delegate = context.coordinator
        return view
    }
    func updateUIView(_ view: UITextView, context: Context) {
        let previous = context.coordinator.parent
        context.coordinator.parent = self
        context.coordinator.swipe.turn = turn
        guard view.text != text || previous.marks != marks else { return }
        let style = NSMutableParagraphStyle()
        style.lineSpacing = 8
        let content = NSMutableAttributedString(string: text, attributes: [.foregroundColor: UIColor.label,
            .font: UIFont.preferredFont(forTextStyle: .body), .paragraphStyle: style])
        for mark in marks {
            let expected = NSRange(location: mark.offset, length: mark.quote.utf16.count)
            let raw = text as NSString
            let range = expected.location <= raw.length - expected.length && raw.substring(with: expected) == mark.quote
                ? expected : raw.range(of: mark.quote)
            if range.location != NSNotFound { content.addAttribute(.backgroundColor, value: UIColor.systemYellow.withAlphaComponent(0.4), range: range) }
        }
        view.attributedText = content
        DispatchQueue.main.async {
            view.layoutIfNeeded()
            view.contentOffset.y = position * max(0,view.contentSize.height - view.bounds.height)
        }
    }
}

struct BookReader: View {
    let files: Files
    @State var book: LibraryBook
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var phase
    @EnvironmentObject private var space: Workspace
    @State private var pdf: PDFDocument?
    @State private var pages = [String]()
    @State private var saving = false
    @State private var error: String?
    @State private var selection = ""
    @State private var offset = 0
    @State private var comment = ""
    @State private var annotating = false
    @State private var marksOpen = false
    @State private var slider: Double?
    @State private var deleting: LibraryBook?
    @State private var linked = false

    private var marks: [ReadingMark] { book.clips.filter { $0.page == book.page } }

    var body: some View {
        VStack(spacing: 0) {
            if let error {
                ContentUnavailableView("无法继续阅读", systemImage: "exclamationmark.triangle", description: Text(error))
            } else if let pdf {
                DocumentPage(pdf: pdf, page: book.page, marks: marks, selected: select, turn: swipe)
            } else if pages.indices.contains(book.page - 1) {
                ReflowPage(text: pages[book.page - 1], marks: marks, position: book.position ?? 0, selected: select, turn: swipe) { position in
                    update { $0.position = position }
                }.id(book.page).frame(maxWidth: 800)
            } else { Spacer(); ProgressView(); Spacer() }
            if !selection.isEmpty {
                Button("高亮与批注", systemImage: "highlighter") { annotating = true }.padding(8).disabled(saving)
            }
            HStack {
                Button { go(book.page - 1) } label: { Image(systemName: "chevron.left").frame(width: 40, height: 44) }
                    .keyboardShortcut(.leftArrow, modifiers: []).disabled(book.page <= 1)
                Slider(value: Binding(get: { slider ?? Double(book.page) }, set: { slider = $0 }),
                       in: 1...Double(max(2,book.count)), step: 1) { editing in
                    if !editing, let value = slider { slider = nil; go(Int(value)) }
                }.disabled(book.count == 1)
                Text("\(Int(slider ?? Double(book.page))) / \(book.count)").font(.caption.monospacedDigit()).fixedSize()
                Button { go(book.page + 1) } label: { Image(systemName: "chevron.right").frame(width: 40, height: 44) }
                    .keyboardShortcut(.rightArrow, modifiers: []).disabled(book.page >= book.count)
            }.padding(.horizontal, 8).disabled(saving || error != nil)
        }
        .navigationTitle(book.title).navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button("完成") { dismiss() }.disabled(saving) }
            ToolbarItemGroup(placement: .primaryAction) {
                Button { update { $0.later = $0.later != true } } label: { Image(systemName: book.later == true ? "bookmark.fill" : "bookmark") }.disabled(saving)
                Menu {
                    Button("摘录与批注 · \(book.clips.count)", systemImage: "highlighter") { marksOpen = true }
                    Button(book.read == true ? "标为未读" : "标为已读") { update { $0.read = $0.read != true } }
                    Button(book.star == true ? "取消收藏" : "收藏") { update { $0.star = $0.star != true } }
                    Button(book.archived == true ? "恢复到书架" : "归档") { update { $0.archived = $0.archived != true } }
                    Button("删除书籍", systemImage: "trash", role: .destructive) { deleting = book }
                    if let chapters = book.chapters {
                        Menu("目录") {
                            ForEach(chapters, id: \.first) { chapter in Button(chapter.title) { go(chapter.first) } }
                        }
                    }
                } label: { Image(systemName: "ellipsis.circle") }.disabled(saving || error != nil)
            }
        }
        .confirmBookDeletion($deleting, files: files) { dismiss() } failed: { space.message = $0 }
        .alert("添加高亮", isPresented: $annotating) {
            TextField("批注（可选）", text: $comment)
            Button("取消", role: .cancel) { comment = "" }
            Button("保存") {
                let mark = ReadingMark(page: book.page, quote: selection, comment: comment, offset: offset)
                if !mark.quote.isEmpty { update { $0.clips.append(mark) } }
                selection = ""; comment = ""
            }
        }
        .sheet(isPresented: $marksOpen) {
            NavigationStack {
                List {
                    ForEach(Array(book.clips.enumerated()), id: \.offset) { _, mark in
                        VStack(alignment: .leading, spacing: 8) {
                            Button("第 \(mark.page) 页 · \(mark.quote)") { marksOpen = false; go(mark.page) }
                            if !mark.comment.isEmpty { Text(mark.comment) }
                            Button("追加到阅读笔记") { Task { await append(mark) } }.buttonStyle(.borderless)
                        }
                    }
                }.navigationTitle("摘录与批注")
                    .overlay { if book.clips.isEmpty { Text("选择正文添加高亮或批注").foregroundStyle(.secondary) } }
                    .toolbar { Button("完成") { marksOpen = false } }
                    .alert("已追加到阅读笔记", isPresented: $linked) { Button("好") {} }
            }
        }
        .task {
            do {
                let data = try await files.bookData(book)
                if book.format == "PDF" {
                    guard let document = PDFDocument(data: data), document.pageCount == book.count, !document.isLocked else {
                        throw Problem.message("PDF 无法打开或页数不一致。")
                    }
                    pdf = document
                } else {
                    let content = try await ReadingParser().epub(data)
                    guard content.pages.count == book.count else { throw Problem.message("EPUB 分页已变化，请检查书籍版本。") }
                    pages = content.pages
                }
                update { _ in }
            } catch { self.error = error.localizedDescription }
        }
        .onChange(of: phase) { _, phase in
            if phase == .active && !saving {
                Task {
                    if let remote = try? await files.bookList().books.first(where: { $0.id == book.id }), !saving,
                       remote.revision != book.revision, remote.count == book.count { book = remote }
                }
            }
        }
    }

    private func select(_ text: String, _ start: Int) {
        DispatchQueue.main.async { selection = text; offset = start }
    }
    private func swipe(_ step: Int) {
        guard selection.isEmpty, !saving, !annotating, !marksOpen, slider == nil else { return }
        go(book.page + step)
    }
    private func go(_ page: Int) {
        guard page >= 1, page <= book.count else { return }
        selection = ""
        update { $0.page = page; $0.position = 0 }
    }
    private func update(_ edit: (inout LibraryBook) -> Void) {
        guard !saving, error == nil else { return }
        let previous = book
        var next = previous
        edit(&next)
        next.revision = uid()
        next.opened = Date.now.timeIntervalSince1970 * 1000
        book = next
        saving = true
        Task {
            do { try await files.updateBook(next, previous: previous.revision) }
            catch { self.error = error.localizedDescription; book = previous }
            saving = false
        }
    }
    private func append(_ mark: ReadingMark) async {
        let path = "Reading/" + book.id + ".md"
        let previous = space.documents.first { $0.path == path }
        let quote = "> " + mark.quote.replacingOccurrences(of: "\n", with: "\n> ")
        let link = "[↗ 原文 · \(mark.page)](meshwork://read/\(book.id)/\(mark.page))"
        let body = [previous?.body, quote, link, mark.comment].compactMap { $0 }.joined(separator: "\n\n")
        do {
            let text = try (previous ?? Note(path, "")).rendered(body, title: previous?.title ?? book.title)
            _ = try await space.save(path, text, original: previous?.raw)
            linked = true
        } catch { marksOpen = false; space.message = error.localizedDescription }
    }
}

extension View {
    func confirmBookDeletion(_ book: Binding<LibraryBook?>, files: Files, done: @escaping () -> Void, failed: @escaping (String) -> Void) -> some View {
        alert("删除书籍？", isPresented: Binding(get: { book.wrappedValue != nil }, set: { if !$0 { book.wrappedValue = nil } }),
              presenting: book.wrappedValue) { target in
            Button("移到最近删除", role: .destructive) {
                Task {
                    do { try await files.trashBook(target); done() }
                    catch { failed(error.localizedDescription) }
                }
            }
            Button("取消", role: .cancel) {}
        } message: { target in
            Text("「\(target.title)」的书库副本、进度和批注将一起移除，同步到同一文档库的设备。导入前的原文件和阅读笔记会保留。")
        }
    }
}
