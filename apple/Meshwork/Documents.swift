import SwiftUI
import PhotosUI
import CryptoKit

struct NoteActions: View {
    @EnvironmentObject var space: Workspace
    let note: Note
    private var path: String { note.path }

    var body: some View {
        let favorite = space.inventory.shortcuts.favorites.contains(path)
        let pinned = space.inventory.shortcuts.pins.contains(path)
        Button(favorite ? "取消收藏" : "收藏", systemImage: favorite ? "star.slash" : "star") {
            space.changeShortcuts { $0.toggle(\.favorites, path: path) }
        }.disabled(space.shortcutsBlocked)
        Button(pinned ? "取消置顶" : "在文件夹中置顶", systemImage: pinned ? "pin.slash" : "pin") {
            space.changeShortcuts { $0.toggle(\.pins, path: path) }
        }.disabled(space.shortcutsBlocked)
        Divider()
        Menu("移动到", systemImage: "folder") {
            ForEach([""] + space.inventory.selectableFolders.sorted(), id: \.self) { folder in
                Button(folder.isEmpty ? "根目录" : folder) { space.relocate(note, to: folder) }
                    .disabled(folder == note.folder)
            }
        }.disabled(space.dirty || space.shortcutsBlocked)
        Button("删除笔记", systemImage: "trash", role: .destructive) { space.deleting = note }
            .disabled(space.dirty || space.shortcutsBlocked)
    }
}

struct ShortcutGroups: View {
    @EnvironmentObject var space: Workspace
    @AppStorage("favoriteLimit") private var favoriteLimit = 5
    @AppStorage("recentLimit") private var recentLimit = 5
    @AppStorage("favoritesExpanded") private var favoritesExpanded = true
    @AppStorage("recentExpanded") private var recentExpanded = true
    var rail: Bool

    var body: some View {
        let notes = space.documents
        let paths = Dictionary(notes.map { ($0.path, $0) }, uniquingKeysWith: { first, _ in first })
        let favorites = space.inventory.shortcuts.favorites.compactMap { paths[$0] }
        VStack(alignment: .leading, spacing: 6) {
            if !notes.isEmpty {
                group("收藏", Array(favorites.prefix(max(0, favoriteLimit))), $favoritesExpanded)
                let recent = notes.lazy.filter(\.isRecentNote).prefix(max(0, recentLimit))
                if !recent.isEmpty { group("最近", Array(recent), $recentExpanded) }
            }
        }
    }

    func group(_ title: String, _ notes: [Note], _ expanded: Binding<Bool>) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Button { expanded.wrappedValue.toggle() } label: {
                HStack(spacing: 6) {
                    Text(title).font(.subheadline.weight(.semibold))
                    Image(systemName: expanded.wrappedValue ? "chevron.down" : "chevron.right").font(.caption2)
                    Spacer()
                }.foregroundStyle(rail ? MW.nav : MW.muted).padding(.horizontal, rail ? 12 : 0)
                    .frame(minHeight: 40).contentShape(Rectangle())
            }.buttonStyle(.plain)
            if expanded.wrappedValue {
                if notes.isEmpty {
                    Text("点按文档中的星标即可收藏").font(.caption).foregroundStyle(rail ? MW.nav : MW.muted)
                        .padding(.horizontal, rail ? 12 : 0)
                }
                ForEach(notes) { note in
                    let active = note.path == space.selected?.path
                    Button { space.open(note) } label: {
                        HStack(spacing: 9) {
                            if let icon = space.inventory.shortcuts.icons[note.path] { Text(icon).frame(width: 20) }
                            else { Image(systemName: note.meeting ? "calendar" : "doc.text").frame(width: 20) }
                            Text(note.title.isEmpty ? "无标题" : note.title).lineLimit(1)
                        }.font(.subheadline).padding(.horizontal, 12)
                            .frame(maxWidth: .infinity, minHeight: 42, alignment: .leading)
                            .foregroundStyle(rail ? (active ? .white : MW.nav) : (active ? MW.accent : MW.ink))
                            .background(active ? (rail ? Color.white.opacity(0.1) : MW.blush) : .clear, in: Capsule())
                            .contentShape(Rectangle())
                    }.buttonStyle(.plain).contextMenu { NoteActions(note: note) }
                }
            }
        }
    }
}

struct ShortcutIcon: View {
    @EnvironmentObject var space: Workspace
    let path: String
    @State private var choosing = false

    var body: some View {
        let icon = space.inventory.shortcuts.icons[path]
        Button { choosing = true } label: {
            Group {
                if let icon { Text(icon).font(.title2) }
                else { Image(systemName: "face.smiling").font(.title3).foregroundStyle(MW.muted) }
            }.frame(width: 44, height: 44)
        }.disabled(space.shortcutsBlocked).accessibilityLabel("文档图标")
            .popover(isPresented: $choosing) {
                VStack {
                    ScrollView {
                        LazyVGrid(columns: Array(repeating: GridItem(.fixed(44), spacing: 0), count: 6), spacing: 0) {
                            ForEach(Shortcuts.symbols, id: \.self) { symbol in
                                Button {
                                    choosing = false
                                    space.changeShortcuts { $0.icons[path] = symbol }
                                } label: {
                                    Text(symbol).font(.title2).frame(width: 44, height: 44)
                                        .background(symbol == icon ? MW.blush : .clear, in: RoundedRectangle(cornerRadius: 10))
                                }
                            }
                        }
                    }.frame(height: 286)
                    if icon != nil {
                        Button("移除图标") {
                            choosing = false
                            space.changeShortcuts { $0.icons[path] = nil }
                        }.frame(height: 44)
                    }
                }.padding(10).frame(width: 284).presentationCompactAdaptation(.popover)
            }
    }
}

struct NoteRow: View {
    @EnvironmentObject var space: Workspace
    var note: Note
    var compact = false
    private var metadata: some View {
        HStack(spacing: 6) {
            Text(stamp(note.modified, Calendar.current.isDateInToday(note.modified) ? "HH:mm" : "MM/dd"))
                .fixedSize()
            if !note.folder.isEmpty { Text("·"); Text(note.folder).lineLimit(1) }
        }
    }

    private var tagList: some View {
        HStack(spacing: 6) {
            ForEach(note.tags.indices.prefix(3), id: \.self) { index in
                Text("#" + note.tags[index]).lineLimit(1)
            }
        }.foregroundStyle(MW.green)
    }

    var body: some View {
        let current = space.selected?.path == note.path
        Button { space.open(note) } label: {
            HStack(alignment: .top, spacing: 12) {
                Group {
                    if let icon = space.inventory.shortcuts.icons[note.path] { Text(icon).font(.title3) }
                    else { Image(systemName: note.meeting ? "calendar" : "doc.text").font(.system(size: 16, weight: .medium)) }
                }
                    .foregroundStyle(note.meeting ? MW.accent : MW.muted)
                    .frame(width: 34, height: 36)
                    .background(note.meeting ? MW.blush : MW.raised, in: RoundedRectangle(cornerRadius: 10))
                VStack(alignment: .leading, spacing: 5) {
                    Text(note.title.isEmpty ? "无标题" : note.title).font(.body.weight(.semibold))
                        .foregroundStyle(current ? MW.accent : MW.ink).lineLimit(2)
                    let excerpt = compact ? "" : Note.listSummary(note.body)
                    if !excerpt.isEmpty {
                        Text(excerpt).lineLimit(2).font(.subheadline).foregroundStyle(MW.muted)
                    }
                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 6) { metadata; tagList }
                        VStack(alignment: .leading, spacing: 4) {
                            metadata
                            if !note.tags.isEmpty { tagList }
                        }
                    }.font(.caption).foregroundStyle(MW.muted)
                }.frame(maxWidth: .infinity, alignment: .leading)
                if space.inventory.shortcuts.pins.contains(note.path) {
                    Image(systemName: "pin.fill").font(.caption).foregroundStyle(MW.muted)
                }
                if space.inventory.shortcuts.favorites.contains(note.path) {
                    Image(systemName: "star.fill").font(.caption).foregroundStyle(.orange)
                }
                if compact { Image(systemName: "chevron.right").font(.caption).foregroundStyle(MW.muted).padding(.top, 10) }
            }.multilineTextAlignment(.leading).padding(.vertical, compact ? 9 : 14)
                .padding(.horizontal, 9).background(current ? MW.blush : .clear, in: RoundedRectangle(cornerRadius: 12))
                .padding(.horizontal, -9).contentShape(Rectangle())
        }.buttonStyle(.plain).contextMenu { NoteActions(note: note) }
    }
}

struct DocumentFilters {
    var query = ""
    var folder = "*"
    var tag = ""
}

struct Documents: View {
    @EnvironmentObject var space: Workspace
    @Binding var filters: DocumentFilters
    var showShortcuts: Bool
    private var query: String { filters.query }
    private var folder: String { filters.folder }
    private var tag: String { filters.tag }
    var body: some View {
        let filtered = space.documents.filter { note in
            (folder == "*" || note.folder == folder) && (tag.isEmpty || note.tags.contains(tag)) &&
            (query.isEmpty || ([note.title,note.body,note.path] + note.tags).contains { $0.localizedCaseInsensitiveContains(query) })
        }
        let scope = folder == "*" ? "" : folder
        let pinned = space.inventory.shortcuts.pins
        let matches = Dictionary(filtered.filter { $0.folder == scope }.map { ($0.path, $0) }, uniquingKeysWith: { first, _ in first })
        let first = pinned.compactMap { matches[$0] }
        let paths = Set(first.map(\.path))
        let notes = first + filtered.filter { !paths.contains($0.path) }
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                PaneTitle(title: "文档", subtitle: "\(notes.count) 篇") {
                    IconAction(name: "新建笔记", icon: "square.and.pencil", filled: true) { space.dialog = .note }
                        .disabled(space.files == nil || space.dirty)
                }
                LibraryStatus()
                if space.files != nil {
                    HStack {
                        Image(systemName: "magnifyingglass").foregroundStyle(MW.muted)
                        TextField("搜索标题、正文和标签", text: $filters.query).submitLabel(.search)
                        if !query.isEmpty {
                            IconAction(name: "清空", icon: "xmark.circle.fill") { filters.query = "" }
                        }
                    }.padding(.leading, 14).frame(minHeight: 45).background(MW.raised, in: RoundedRectangle(cornerRadius: 13))
                    HStack {
                        Menu {
                            Picker("文件夹", selection: $filters.folder) {
                                Text("全部文件夹").tag("*")
                                Text("根目录").tag("")
                                ForEach(space.inventory.selectableFolders.sorted(), id: \.self) { Text($0).tag($0) }
                            }
                        } label: { filterLabel("folder", folder == "*" ? "文件夹" : folder.isEmpty ? "根目录" : folder, folder != "*") }
                        Menu {
                            Picker("标签", selection: $filters.tag) {
                                Text("全部标签").tag("")
                                ForEach(Set(space.documents.flatMap(\.tags)).sorted(), id: \.self) { Text($0).tag($0) }
                            }
                        } label: { filterLabel("tag", tag.isEmpty ? "标签" : tag, !tag.isEmpty) }
                    }
                    if showShortcuts && query.isEmpty && folder == "*" && tag.isEmpty && !notes.isEmpty {
                        ShortcutGroups(rail: false)
                        GroupTitle(title: "全部文档", count: notes.count)
                    }
                    LazyVStack(alignment: .leading, spacing: 0) {
                        ForEach(notes) { note in
                            SectionLine()
                            NoteRow(note: note)
                        }
                        if notes.isEmpty {
                            Text("没有匹配的文档").foregroundStyle(MW.muted).padding(.top, 24)
                            if !query.isEmpty || folder != "*" || !tag.isEmpty {
                                Button("清除筛选") { filters = DocumentFilters() }.padding(.vertical)
                            }
                        }
                    }
                }
            }.padding(20)
        }.scrollDismissesKeyboard(.interactively)
    }

    func filterLabel(_ icon: String, _ name: String, _ active: Bool) -> some View {
        HStack {
            Image(systemName: icon)
            Text(name).lineLimit(1)
            Spacer()
            Image(systemName: "chevron.down").font(.caption2)
        }.font(.subheadline.weight(.medium)).padding(.horizontal, 13).frame(minHeight: 42)
            .foregroundStyle(active ? MW.accent : MW.ink)
            .background(active ? MW.blush : MW.canvas, in: Capsule())
            .overlay(Capsule().stroke(MW.line))
    }
}

struct NewNote: View {
    @EnvironmentObject var space: Workspace
    @Environment(\.dismiss) var dismiss
    @State private var title = ""
    @State private var folder = "Quick Notes"
    @State private var custom = ""
    @State private var saving = false
    @FocusState private var entering: Bool
    var body: some View {
        EntryPanel(title: "新建笔记", action: "创建笔记",
                   disabled: saving || space.dirty || (folder == ".new" && custom.isEmpty),
                   commit: create) {
            TextField("笔记标题", text: $title).font(.title3.weight(.medium)).focused($entering)
            SectionLine()
            HStack {
                Label("保存到", systemImage: "folder")
                Spacer()
                Picker("目录", selection: $folder) {
                    Text("根目录").tag("")
                    ForEach(Set(space.inventory.selectableFolders + ["Quick Notes"]).sorted(), id: \.self) { Text($0).tag($0) }
                    Text("新建文件夹").tag(".new")
                }.labelsHidden()
            }
            if folder == ".new" { TextField("文件夹名称", text: $custom) }
        }.onAppear { entering = true }
    }

    func create() {
        saving = true
        Task {
            defer { saving = false }
            do {
                let name = title.trimmingCharacters(in: .whitespacesAndNewlines)
                let parent = folder == ".new" ? custom : folder
                let path = (parent.isEmpty ? "" : parent + "/") + uid() + ".md"
                let raw = try Note(path, "").rendered("", title: name.isEmpty ? stamp(.now,"yyyy-MM-dd HH:mm") : name)
                let note = try await space.save(path, raw)
                space.open(note)
                dismiss()
            } catch { space.message = error.localizedDescription }
        }
    }
}

struct Draft: Equatable, Codable {
    var title: String
    var text: String
    var tags: String
    init(_ note: Note) {
        title = note.title
        text = note.body
        tags = note.tags.joined(separator: ", ")
    }
    static func labels(_ tags: String) -> [String] {
        var seen = Set<String>()
        return tags.components(separatedBy: CharacterSet(charactersIn: ",，"))
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty && seen.insert($0).inserted }
    }
    static func toggling(_ tag: String, in tags: String) -> String {
        let current = labels(tags)
        let next = current.contains(tag) ? current.filter { $0 != tag } : current + [tag]
        return next.joined(separator: ", ")
    }

    func render(_ note: Note) throws -> String {
        let values = Self.labels(tags)
        return try note.rendered(text, title: title == note.title || note.meeting ? nil : title, labels: values == note.tags ? nil : values)
    }
}

struct TagEditor: View {
    @Binding var tags: String
    let available: [String]
    @Binding var query: String

    // Keep a tag available for undo even after autosave removes its last use.
    @State private var sessionTags = Set<String>()

    private func add(_ value: String) {
        tags = Draft.labels(tags + "," + value).joined(separator: ", ")
        query = ""
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Image(systemName: "tag").foregroundStyle(MW.muted)
                TextField("添加标签", text: $query)
                    .submitLabel(.done).autocorrectionDisabled()
                    .onSubmit { add(query) }
                    .onChange(of: query) { _, value in
                        if value.last == "," || value.last == "，" { add(value) }
                    }
                if !query.isEmpty {
                    Button("添加") { add(query) }
                }
            }
            let chosen = Set(Draft.labels(tags))
            let options = sessionTags.union(available).union(chosen).sorted()
            let matches = options.filter { query.isEmpty || $0.localizedCaseInsensitiveContains(query) }
            if !matches.isEmpty {
                ScrollView(.horizontal) {
                    LazyHStack(spacing: 8) {
                        ForEach(matches, id: \.self) { tag in
                            let selected = chosen.contains(tag)
                            Button {
                                sessionTags.insert(tag)
                                tags = Draft.toggling(tag, in: tags)
                                query = ""
                            } label: {
                                HStack(spacing: 5) {
                                    Image(systemName: selected ? "checkmark" : "plus")
                                        .font(.caption.bold()).frame(width: 15)
                                    Text(tag).lineLimit(1)
                                }
                                .font(.subheadline.weight(.medium))
                                .foregroundStyle(selected ? MW.paper : MW.ink)
                                .padding(.horizontal, 12).frame(minHeight: 32)
                                .background(selected ? MW.accent : MW.raised, in: Capsule())
                                .frame(minHeight: 44).contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel(tag)
                            .accessibilityAddTraits(selected ? .isSelected : [])
                            .accessibilityHint(selected ? "轻点取消选择" : "轻点选择")
                        }
                    }
                }.scrollIndicators(.hidden).fixedSize(horizontal: false, vertical: true)
            }
        }.font(.subheadline)
    }
}

struct Editor: View {
    @EnvironmentObject var space: Workspace
    @Environment(\.scenePhase) var scene
    let wide: Bool
    @Binding var focus: Bool
    let note: Note
    @State private var base: Note
    @State private var draft: Draft
    @State private var edit: Bool
    @State private var tagQuery = ""
    @State private var source = false
    @State private var saving = false
    @State private var failure = ""
    @State private var photo: PhotosPickerItem?
    @State private var camera = false
    @State private var drawing = false
    @State private var discard = false
    @State private var adding = false
    @State private var restored = false
    @State private var saveJob: Task<Void,Never>?

    init(note: Note, wide: Bool, focus: Binding<Bool>) {
        self.wide = wide
        _focus = focus
        self.note = note
        _base = State(initialValue: note)
        _draft = State(initialValue: Draft(note))
        _edit = State(initialValue: note.body.isEmpty)
    }

    @ViewBuilder private var taskOrigin: some View {
        if let id = base.taskDocumentID {
            let matches = space.inventory.notes.filter { $0.standalone && $0.filename == id + ".mwtask" }
            if matches.count == 1, let note = matches.first, let item = note.tasks.first, let schedule = item.schedule {
                let detail = [schedule.plan, schedule.time, schedule.due.map { "截止 " + $0 }, item.done ? "已完成" : "未完成"]
                    .compactMap { $0 }.joined(separator: " · ")
                Button { sourceTask = RowTask(note: note, item: item) } label: {
                    Label("任务 · " + detail, systemImage: "checklist")
                }.font(.caption).disabled(space.dirty || saving)
                    .sheet(item: $sourceTask) { row in NavigationStack { TaskForm(row: row) }.errors() }
            } else {
                Label("任务 · 来源任务暂不可用", systemImage: "checklist").font(.caption).foregroundStyle(.secondary)
            }
        }
    }
    @State private var sourceTask: RowTask?

    var recovery: URL {
        let path = (space.files?.root.path ?? "") + "/" + note.path
        let hash = SHA256.hash(data: Data(path.utf8)).map { String(format:"%02x",$0) }.joined()
        return URL.applicationSupportDirectory.appendingPathComponent("draft-" + hash)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 4) {
                IconAction(name: "返回", icon: wide ? "xmark" : "chevron.left", filled: true) {
                    space.selected = nil
                }.disabled(space.dirty || saving || adding).padding(.leading, -5)
                ViewThatFits(in: .horizontal) {
                    Text(base.folder.isEmpty ? "文档" : base.folder).fixedSize()
                    Image(systemName: "folder")
                    Color.clear.frame(width: 0, height: 0)
                }.font(.subheadline).foregroundStyle(MW.muted)
                Spacer()
                if base.meeting && (edit || !base.body.hasPrefix("# ")) { ShortcutIcon(path: base.path) }
                let favorite = space.inventory.shortcuts.favorites.contains(base.path)
                IconAction(name: favorite ? "取消收藏" : "收藏", icon: favorite ? "star.fill" : "star") {
                    space.changeShortcuts { $0.toggle(\.favorites, path: base.path) }
                }.foregroundStyle(favorite ? Color.orange : MW.ink).disabled(space.shortcutsBlocked)
                Menu {
                    NoteActions(note: base)
                } label: {
                    Image(systemName: "ellipsis.circle").frame(width: 40, height: 44)
                }.accessibilityLabel("笔记操作").disabled(saving || adding)
                if wide {
                    IconAction(name: focus ? "显示列表" : "专注阅读", icon: focus ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right") {
                        focus.toggle()
                    }
                }
                Button {
                    if edit {
                        if !tagQuery.isEmpty {
                            draft.tags = Draft.labels(draft.tags + "," + tagQuery).joined(separator: ", ")
                            tagQuery = ""
                            space.dirty = draft != Draft(base)
                        }
                        Task { await persist(); if !space.dirty { edit = false } }
                    }
                    else { edit = true }
                } label: {
                    Text(edit ? "完成" : "编辑").font(.subheadline.weight(.semibold)).fixedSize()
                        .padding(.horizontal, 12).frame(height: 34)
                        .background(edit ? MW.ink : MW.blush, in: Capsule())
                        .foregroundStyle(edit ? MW.paper : MW.accent).frame(minHeight: 44)
                }.buttonStyle(.plain).disabled(saving || adding)
            }
            SectionLine().padding(.bottom, 8)
            if !failure.isEmpty {
                Text(failure).font(.caption).foregroundStyle(.red)
                HStack {
                    Button("另存副本") { Task { await persist(copy: true) } }
                    Button("重试") { failure = ""; Task { await persist() } }.disabled(restored)
                    Button("放弃草稿", role: .destructive) { discard = true }
                        .confirmationDialog("确定放弃本机未保存的修改？", isPresented: $discard) {
                            Button("放弃草稿", role: .destructive) { reset() }
                        }
                }.disabled(saving)
            }
            if edit {
                if !base.meeting {
                    HStack(spacing: 4) {
                        ShortcutIcon(path: base.path)
                        TextField("标题", text: $draft.title).font(.title2.bold())
                    }
                }
                taskOrigin
                TagEditor(tags: $draft.tags, available: Set(space.documents.flatMap(\.tags)).sorted(), query: $tagQuery)
                Divider()
                MarkdownField(text: $draft.text, source: source) {
                    space.message = "时钟保存了待办关联，请在阅读模式中修改排期，或只编辑待办文字。"
                }.id(source)
                ScrollView(.horizontal) {
                    HStack(spacing: 2) {
                        Button(source ? "样式编辑" : "Markdown 源码", systemImage: source ? "textformat" : "chevron.left.forwardslash.chevron.right") { source.toggle() }
                        Button("标题", systemImage: "textformat.size") { draft.text += "\n## " }
                        Button("待办", systemImage: "checklist") { draft.text += "\n- [ ] " }
                        PhotosPicker(selection: $photo, matching: .images) { Label("插图", systemImage: "photo") }
                        Button("手写", systemImage: "pencil.tip") { drawing = true }
                        PasteButton(supportedContentTypes: [.image]) { providers in
                            guard let provider = providers.first else { return }
                            adding = true
                            provider.loadObject(ofClass: UIImage.self) { value, _ in
                                Task { @MainActor in await append(value as? UIImage) }
                            }
                        }.buttonBorderShape(.circle)
                        if UIImagePickerController.isSourceTypeAvailable(.camera) {
                            Button("拍照", systemImage: "camera") { camera = true }
                        }
                        Spacer()
                        Text(adding ? "导入中" : saving ? "保存中" : space.dirty ? "未保存" : "已保存").font(.caption).foregroundStyle(.secondary)
                    }.labelStyle(.iconOnly).buttonStyle(EditorToolStyle()).disabled(adding)
                }.scrollIndicators(.hidden).fixedSize(horizontal: false, vertical: true)
                    .padding(4).background(MW.raised, in: RoundedRectangle(cornerRadius: 16))
            } else {
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        if !base.meeting {
                            HStack(spacing: 4) {
                                ShortcutIcon(path: base.path)
                                Text(draft.title).font(.title.bold())
                            }
                        }
                        taskOrigin
                        if !draft.tags.isEmpty { Text(draft.tags).font(.caption).foregroundStyle(.secondary) }
                        MarkdownReader(note: base)
                    }.frame(maxWidth: .infinity, alignment: .leading)
                }
            }
        }
        .padding(.horizontal, wide ? 28 : 20).padding(.vertical, 14)
        .frame(maxWidth: 820, maxHeight: .infinity, alignment: .top)
        .simultaneousGesture(DragGesture(minimumDistance: 25).onEnded { gesture in
            if !wide && !edit && !space.dirty && !saving && !adding &&
                gesture.startLocation.x < 24 && gesture.translation.width > 75 &&
                gesture.translation.width > abs(gesture.translation.height) * 2 {
                space.selected = nil
            }
        })
        .onAppear {
            #if DEBUG && targetEnvironment(simulator)
            if ProcessInfo.processInfo.arguments.contains("-MeshworkSample") && ProcessInfo.processInfo.arguments.contains("-EditPreview") {
                edit = true
                let rich = #"A <span style="color:#de3c36;font-weight:bold">PM</span>，<span style="background-color:#2972f480;font-style:italic;text-decoration:underline line-through">进度</span>。"#
                assert(Note.listSummary(rich) == "A PM，进度。")
                assert(String(NoteStyle.reading(rich).characters) == Note.listSummary(rich))
                let inline = NSMutableAttributedString(attributedString: MarkdownCodec.display(rich))
                assert(inline.string == Note.listSummary(rich))
                assert(MarkdownCodec.markdown(inline) == rich)
                inline.replaceCharacters(in: NSRange(location: 2, length: 2), with: "APM")
                assert(MarkdownCodec.markdown(inline) == rich.replacingOccurrences(of: "PM", with: "APM"))
                assert(MarkdownCodec.display(rich, source: true).string == rich)
                let fixture = Note("tags.md", "标签测试")
                var test = Draft(fixture)
                test.tags = Draft.toggling("现场", in: test.tags)
                guard let saved = try? test.render(fixture) else { assertionFailure("保存标签失败"); return }
                let reopened = Note(fixture.path, saved)
                assert(reopened.tags == ["现场"])
                test.tags = Draft.toggling("现场", in: Draft(reopened).tags)
                guard let removed = try? test.render(reopened) else { assertionFailure("取消标签失败"); return }
                assert(Note(fixture.path, removed).tags.isEmpty)
                if note.meeting { draft.tags = "现场" }
                let sample = draft.text + "\n**重点** · *强调* · ~~过期~~ · [链接](https://example.org) · `code`\n- 清单\n> 引用\n  ~~~swift\n**原文**\n  ~~~\n![图](../assets/test.png)"
                for input in [sample, sample.replacingOccurrences(of: "\n", with: "\r\n")] {
                    for source in [true, false] {
                        let shown = MarkdownCodec.display(input, source: source)
                        assert(MarkdownCodec.markdown(shown).utf8.elementsEqual(input.utf8))
                        assert(shown.string.contains("**重点**") == source)
                        let edited = NSMutableAttributedString(attributedString: shown)
                        edited.replaceCharacters(in: (shown.string as NSString).range(of: "重点"), with: "结论")
                        assert(MarkdownCodec.markdown(edited) == input.replacingOccurrences(of: "重点", with: "结论"))
                    }
                }
                draft.text = MarkdownCodec.markdown(MarkdownCodec.display(draft.text)) + "\n已记录现场意见。"
            }
            #endif
            guard let data = try? Data(contentsOf: recovery), let pending = try? JSONDecoder().decode(Draft.self, from: data), pending != Draft(note) else { return }
            draft = pending
            edit = true
            restored = true
            failure = "已恢复未保存草稿，请另存副本以保留两个版本。"
        }
        .onChange(of: note.raw) { _, _ in
            if !space.dirty { base = note; draft = Draft(note) }
        }
        .onChange(of: draft) { _, value in
            saveJob?.cancel()
            space.dirty = saving || value != Draft(base)
            if space.dirty {
                cache()
                if failure.isEmpty {
                    saveJob = Task {
                        try? await Task.sleep(for: .milliseconds(750))
                        if !Task.isCancelled { await persist() }
                    }
                }
            } else if !saving {
                failure = ""
                restored = false
                try? FileManager.default.removeItem(at: recovery)
            }
        }
        .onChange(of: scene) { _, phase in
            if phase != .active { Task { await persist() } }
        }
        .onChange(of: photo) { _, item in
            guard let item else { return }
            adding = true
            Task {
                let bytes = try? await item.loadTransferable(type: Data.self)
                await append(bytes.flatMap { UIImage(data: $0) })
                photo = nil
            }
        }
        .sheet(isPresented: $camera) { Camera { image in camera = false; adding = true; Task { await append(image) } } }
        .sheet(isPresented: $drawing) { Sketch { image in drawing = false; adding = true; Task { await append(image) } } }
    }

    func cache() {
        do {
            try FileManager.default.createDirectory(at: recovery.deletingLastPathComponent(), withIntermediateDirectories: true)
            try JSONEncoder().encode(draft).write(to: recovery, options: [.atomic,.completeFileProtection])
        } catch { space.message = "本地草稿保存失败 · " + error.localizedDescription }
    }

    func reset() {
        try? FileManager.default.removeItem(at: recovery)
        failure = ""
        restored = false
        space.dirty = false
        draft = Draft(base)
        Task { await space.refresh() }
    }

    func persist(copy: Bool = false) async {
        guard !saving, copy || (space.dirty && failure.isEmpty && !restored) else { return }
        let value = draft
        saving = true
        defer { saving = false }
        do {
            let path = copy ? (base.folder.isEmpty ? "" : base.folder + "/") + uid() + ".md" : base.path
            if !copy { try base.checkTaskLinks(value.text) }
            var raw = try value.render(base)
            if copy {
                raw = raw.replacing(#/ <!--mw:\{[^{}]*\}-->/#, with: "")
                raw = try Note(path, raw).rendered(Note(path, raw).body, title: value.title + " 副本")
            }
            let saved = try await space.save(path, raw, original: copy ? nil : base.raw)
            if draft == value {
                try? FileManager.default.removeItem(at: recovery)
                space.dirty = false
                space.selected = saved
                failure = ""
                restored = false
            }
            if !copy { base = saved }
            if draft != value && !copy {
                space.dirty = true
                Task { await persist() }
            }
        } catch { failure = error.localizedDescription; cache() }
    }

    func append(_ image: UIImage?) async {
        defer { adding = false }
        do {
            guard let data = image?.pngData(), let files = space.files else { throw Problem.message("图片读取失败") }
            let path = try await files.addImage(data)
            let prefix = String(repeating: "../", count: note.path.components(separatedBy: "/").count - 1)
            draft.text += "\n![图片](\(prefix)\(path))\n"
        } catch { space.message = error.localizedDescription }
    }
}

struct MarkdownReader: View {
    @State private var linkedBook: LibraryBook?
    @State private var linkedArticle: ReadingArticle?
    @EnvironmentObject var space: Workspace
    let note: Note
    var body: some View {
        let lines = note.body.components(separatedBy: "\n")
        let tasks = Dictionary(uniqueKeysWithValues: note.tasks.map { ($0.line,$0) })
        LazyVStack(alignment: .leading, spacing: 8) {
            ForEach(lines.indices, id: \.self) { i in
                let line = lines[i]
                if let task = tasks[i] {
                    TaskRow(row: RowTask(note: note, item: task), inline: true)
                } else if let match = line.firstMatch(of: #/!\[[^\]]*\]\((?:\.\.\/)*(assets\/image-[a-f0-9-]+\.png)\)/#) {
                    Attachment(path: String(match.1))
                } else if line.hasPrefix("# ") {
                    HStack(spacing: 4) {
                        if i == 0 && note.meeting { ShortcutIcon(path: note.path) }
                        Text(NoteStyle.reading(String(line.dropFirst(2)))).font(.title.bold())
                    }
                }
                else if line.hasPrefix("## ") { Text(NoteStyle.reading(String(line.dropFirst(3)))).font(.title3.bold()).padding(.top, 6) }
                else if line.isEmpty { Color.clear.frame(height: 2) }
                else { Text(NoteStyle.reading(line)).lineSpacing(6).textSelection(.enabled) }
            }
        }
        .environment(\.openURL, OpenURLAction { url in
            guard url.scheme == "meshwork", url.host == "read" else { return .systemAction }
            guard url.pathComponents.count == 3, let page = Int(url.lastPathComponent), let files = space.files else { return .discarded }
            let id = url.pathComponents[1]
            Task {
                do {
                    if var book = try await files.bookList().books.first(where: { $0.id == id }),
                       page >= 1 && page <= book.count {
                        book.page = page
                        book.position = 0
                        linkedBook = book
                    } else if let clip = space.documents.compactMap(ReadingArticle.webClip).first(where: { $0.noteID == id }) {
                        linkedArticle = clip
                    } else { space.message = "本机没有该来源，请检查同步状态或打开原文链接。" }
                } catch { space.message = error.localizedDescription }
            }
            return .handled
        })
        .fullScreenCover(item: $linkedBook) { book in
            if let files = space.files { NavigationStack { BookReader(files: files, book: book) }.errors() }
        }
        .fullScreenCover(item: $linkedArticle) { article in
            NavigationStack { ArticleReader(article: article, bookmarked: false, toggle: nil) }
        }
    }
}

struct Attachment: View {
    @EnvironmentObject var space: Workspace
    var path: String
    @State private var image: UIImage?
    var body: some View {
        Group {
            if let image { Image(uiImage: image).resizable().scaledToFit() }
            else { Label("图片未下载或不可用", systemImage: "photo") }
        }.task(id: path) {
            if let data = try? await space.files?.image(path) { image = UIImage(data: data) }
        }
    }
}

struct Camera: UIViewControllerRepresentable {
    @Environment(\.dismiss) var dismiss
    let receive: (UIImage) -> Void
    class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let parent: Camera
        init(_ parent: Camera) { self.parent = parent }
        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { parent.dismiss() }
        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey:Any]) {
            if let photo = info[.originalImage] as? UIImage { parent.receive(photo) }
            else { parent.dismiss() }
        }
    }
    func makeCoordinator() -> Coordinator { Coordinator(self) }
    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = context.coordinator
        return picker
    }
    func updateUIViewController(_ controller: UIImagePickerController, context: Context) {}
}
