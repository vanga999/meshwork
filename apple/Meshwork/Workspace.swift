import SwiftUI
import UniformTypeIdentifiers

@MainActor final class Workspace: ObservableObject {
    @Published var files: Files?
    @Published var inventory = Inventory()
    @Published var message: String?
    @Published var selected: Note?
    @Published var busy = false
    @Published var dirty = false
    @Published var picking = false
    @Published var dialog: Sheet?
    var planNew = false
    @Published var day = Date()
    private var generation = 0
    var documents: [Note] { inventory.notes.filter { !$0.standalone } }

    @Published var savingShortcuts = false
    var shortcutsBlocked: Bool { busy || savingShortcuts || inventory.shortcutsUnavailable }

    @Published var deleting: Note?
    @Published var relocating = false

    func relocate(_ note: Note, to folder: String?) {
        guard let store = files, !dirty, !shortcutsBlocked else { return }
        relocating = true
        busy = true
        generation += 1
        Task {
            defer { relocating = false }
            do {
                let moved = try await store.relocate(note, folder: folder)
                if selected?.path == note.path { selected = moved }
                inventory.notes.removeAll { $0.path == note.path }
                if let moved { inventory.notes.insert(moved, at: 0) }
            } catch { message = error.localizedDescription }
            busy = false
            await refresh()
        }
    }

    func changeShortcuts(_ edit: (inout Shortcuts) -> Void) {
        guard let store = files, !shortcutsBlocked else { return }
        var next = inventory.shortcuts
        edit(&next)
        let original = inventory.shortcutData
        savingShortcuts = true
        Task {
            defer { savingShortcuts = false }
            do {
                let data = try await store.saveShortcuts(next, original: original)
                guard files === store else { return }
                generation += 1
                inventory.shortcuts = next
                inventory.shortcutData = data
            } catch {
                guard files === store else { return }
                message = error.localizedDescription
                await refresh()
            }
        }
    }

    func restore() async {
        #if DEBUG && targetEnvironment(simulator)
        if ProcessInfo.processInfo.arguments.contains("-MeshworkSample") {
            do {
                let root = FileManager.default.temporaryDirectory.appendingPathComponent(uid())
                try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
                let store = Files(root)
                let item = Schedule(plan: stamp(.now), time: "14:00")
                let body = "# 产线联调评审\n\n## 会议结论\n\n本周先验证<span style=\"color:#de3c36;font-weight:bold\">设备断网</span>后的<span style=\"color:#45b076;font-weight:bold\">恢复流程</span>。Check the <span style=\"color:#2972f4;font-weight:bold\">recovery plan</span> again.\n\n## 跟进事项\n\n- [ ] 整理现场联调清单 <!--mw:" + (try json(item)) + "-->\n- [x] 确认参会人员\n"
                let sample = try await store.save("Calendar/" + (try meetingFile("Demo","1")), text: body)
                let todo = Schedule(plan: stamp(.now), time: "09:30", tags: ["EAP", "异常恢复"])
                _ = try await store.save("Inbox/" + todo.id + ".mwtask", text: "- [ ] 补充断网恢复用例 <!--mw:" + (try todo.markerJSON()) + "-->\n")
                let summary = try Note("demo.md", "").rendered("[设备交接记录](https://example.org/notes?id=123)\n## 交接要点\n- [ ] 核对**设备状态**\n- 记录时间", title: "现场交接记录", labels: ["联调", "现场", "设备", "验收"])
                _ = try await store.save("Quick Notes/demo.md", text: summary)
                var sampleMarks = Shortcuts()
                sampleMarks.favorites = [sample.path]
                sampleMarks.pins = ["Quick Notes/demo.md"]
                sampleMarks.icons = [sample.path:"🎯", "Quick Notes/demo.md":"📝"]
                _ = try await store.saveShortcuts(sampleMarks, original: nil)
                if ProcessInfo.processInfo.arguments.contains("-ProfilePreview") {
                    let identity = try LibraryIdentity(name: "示例用户", image: nil)
                    try await store.saveIdentity(identity, original: nil)
                    dialog = .settings
                }
                if ProcessInfo.processInfo.arguments.contains("-ReadingPreview") { try await readingDemo(store) }
                files = store
                inventory = try await store.scan()
                if ProcessInfo.processInfo.arguments.contains("-OpenNote") { open(sample) }
            } catch { message = error.localizedDescription }
            return
        }
        #endif
        guard let data = UserDefaults.standard.data(forKey: "library") else { return }
        do {
            var stale = false
            let url = try URL(resolvingBookmarkData: data, options: [], bookmarkDataIsStale: &stale)
            try await connect(url)
        } catch { message = "请重新选择文档库。\(error.localizedDescription)" }
    }

    func connect(_ url: URL) async throws {
        guard !dirty else { return }
        busy = true
        defer { busy = false }
        let store = Files(url)
        let snapshot = try await store.scan()
        let bookmark = try url.bookmarkData(options: .minimalBookmark, includingResourceValuesForKeys: nil, relativeTo: nil)
        generation += 1
        UserDefaults.standard.set(bookmark, forKey: "library")
        selected = nil
        files = store
        inventory = snapshot
    }

    func refresh() async {
        guard let files, !busy else { return }
        generation += 1
        let expected = generation
        do {
            let next = try await files.scan()
            guard expected == generation else { return }
            inventory = next
            if let selected, !dirty {
                self.selected = next.notes.first { $0.path == selected.path }
            }
        } catch { message = error.localizedDescription }
    }

    func save(_ path: String, _ text: String, original: String? = nil) async throws -> Note {
        guard let files else { throw Problem.message("请先选择文档库") }
        let saved = try await files.save(path, text: text, original: original)
        guard self.files === files else { throw Problem.message("文档库已切换") }
        generation += 1
        inventory.notes.removeAll { $0.path == path }
        inventory.notes.insert(saved, at: 0)
        if selected?.path == path && !dirty { selected = saved }
        return saved
    }

    func saveIdentity(_ value: LibraryIdentity, original: LibraryIdentity?, store: Files) async throws {
        guard files === store else { throw Problem.message("文档库已切换。") }
        try await store.saveIdentity(value, original: original)
        guard files === store else { return }
        generation += 1
        inventory.identity = value
        inventory.profileUnavailable = false
    }

    func open(_ note: Note) {
        guard !dirty else { message = "当前文档尚未保存，请先保存或另存副本。"; return }
        selected = note
    }

    func change(_ note: Note, _ item: Todo, schedule: Schedule? = nil) async throws {
        let updated = try note.rendered(item.changed(note.body, schedule: schedule))
        _ = try await save(note.path, updated, original: note.raw)
    }
}

enum Page: String, CaseIterable, Identifiable {
    case today = "今天", calendar = "日历", documents = "文档", reading = "阅读"
    var id: Self { self }
    var symbol: String {
        switch self {
        case .today: "sun.max"
        case .calendar: "calendar"
        case .documents: "doc.text"
        case .reading: "book"
        }
    }
}

enum Sheet: Identifiable {
    case task, note, event, reminder, settings, inbox
    var id: Self { self }
}

@main struct MeshworkApp: App {
    var body: some Scene {
        WindowGroup { WorkspaceScene() }
    }
}

struct WorkspaceScene: View {
    @StateObject private var space = Workspace()
    @StateObject private var agenda = Agenda()
    @Environment(\.scenePhase) private var scene

    var body: some View {
        Group {
            #if DEBUG && targetEnvironment(simulator)
            if ProcessInfo.processInfo.arguments.contains("-WidePreview") {
                GeometryReader { proxy in
                    Home().frame(width: 1194, height: 834)
                        .scaleEffect(min(proxy.size.width / 1194, proxy.size.height / 834), anchor: .topLeading)
                }.background(MW.frame)
            } else { Home() }
            #else
            Home()
            #endif
        }
        .environmentObject(space)
        .environmentObject(agenda)
        #if DEBUG && targetEnvironment(simulator)
        .transformEnvironment(\.colorScheme) { scheme in
            if ProcessInfo.processInfo.arguments.contains("-DarkPreview") { scheme = .dark }
        }
        #endif
        .task { await space.restore() }
        .task(id: scene) {
            guard scene == .active else { return }
            repeat {
                await space.refresh()
                try? await Task.sleep(for: .seconds(45))
            } while !Task.isCancelled
        }
    }
}

private struct SidebarTags: View {
    @EnvironmentObject var space: Workspace
    @AppStorage("sidebarTagsExpanded") private var expanded = true
    @Binding var page: Page
    @Binding var filters: DocumentFilters
    let compact: Bool

    private func select(_ tag: String) {
        let clear = page == .documents && filters.tag == tag
        page = .documents
        filters = DocumentFilters(tag: clear ? "" : tag)
    }

    var body: some View {
        let counts = space.documents.reduce(into: [String:Int]()) { counts, note in
            for tag in Set(note.tags) { counts[tag, default: 0] += 1 }
        }
        let tags = counts.keys.sorted { $0.localizedCompare($1) == .orderedAscending }
        let current = page == .documents ? filters.tag : ""
        Group {
            if !tags.isEmpty && compact {
                Menu {
                    Button("全部文档") { select("") }
                    ForEach(tags, id: \.self) { tag in
                        Button {
                            select(tag)
                        } label: {
                            Label("\(tag)  (\(counts[tag, default: 0]))", systemImage: tag == current ? "checkmark" : "tag")
                        }
                    }
                } label: {
                    Image(systemName: current.isEmpty ? "tag" : "tag.fill")
                        .foregroundStyle(current.isEmpty ? MW.nav : MW.coral)
                        .frame(width: 44, height: 44)
                }.accessibilityLabel("标签")
            } else if !tags.isEmpty {
                LazyVStack(alignment: .leading, spacing: 0) {
                    Button { expanded.toggle() } label: {
                        HStack(spacing: 6) {
                            Text("标签").font(.subheadline.weight(.semibold))
                            Image(systemName: expanded ? "chevron.down" : "chevron.right").font(.caption2)
                            Spacer()
                        }.padding(.horizontal, 12).frame(minHeight: 40).contentShape(Rectangle())
                    }
                    if expanded {
                        ForEach(tags, id: \.self) { tag in
                            let active = current == tag
                            Button { select(tag) } label: {
                                HStack(spacing: 9) {
                                    Image(systemName: active ? "tag.fill" : "tag")
                                        .frame(width: 20).foregroundStyle(active ? MW.coral : MW.nav)
                                    Text(tag).lineLimit(1)
                                    Spacer(minLength: 0)
                                    Text(counts[tag, default: 0], format: .number).font(.caption.monospacedDigit())
                                }.font(.subheadline).padding(.horizontal, 12).frame(minHeight: 42)
                                    .foregroundStyle(active ? .white : MW.nav)
                                    .background(active ? Color.white.opacity(0.105) : .clear, in: Capsule())
                                    .contentShape(Rectangle())
                            }.accessibilityAddTraits(active ? .isSelected : [])
                        }
                    }
                }.buttonStyle(.plain)
            }
        }
        #if DEBUG && targetEnvironment(simulator)
        .onAppear {
            let args = ProcessInfo.processInfo.arguments
            if args.contains("-MeshworkSample"), args.contains("-TagPreview"), current.isEmpty, let first = tags.first {
                select(first)
            }
        }
        #endif
    }
}

struct Home: View {
    @EnvironmentObject var space: Workspace
    @EnvironmentObject var agenda: Agenda
    @State private var selection = Page.today
    @State private var focus = false
    @State private var selectedDate = Date()
    @State private var month = true
    @State private var filters = DocumentFilters()
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        GeometryReader { geo in
            let wide = geo.size.width >= 740
            let expanded = geo.size.width >= 1060
            let reading = space.selected != nil
            let full = reading && (!wide || focus)
            HStack(spacing: 0) {
                if wide && !full { rail(expanded: expanded) }
                VStack(spacing: 0) {
                    if !wide && !full {
                        HStack(spacing: 0) {
                            Brand()
                            Spacer()
                            IconAction(name: "收件箱", icon: "tray") { space.dialog = .inbox }
                            ProfileButton()
                            create(compact: true)
                        }.foregroundStyle(MW.nav).padding(.leading, 14).padding(.trailing, 3)
                            .padding(.bottom, 4)
                    }
                    HStack(spacing: wide ? 10 : 0) {
                        if !full {
                            Group {
                                switch selection {
                                case .reading:
                                    if let files = space.files {
                                        ReadingHome(files: files).id(ObjectIdentifier(files))
                                    } else {
                                        ContentUnavailableView {
                                            Label("阅读", systemImage: "book")
                                        } description: {
                                            Text("选择 Mac 使用的 iCloud Drive / Meshwork 文档库。")
                                        } actions: {
                                            Button("选择文档库") { space.picking = true }
                                        }
                                    }
                                case .documents: Documents(filters: $filters, showShortcuts: !expanded)
                                case .today, .calendar: Planner(today: selection == .today, selected: $selectedDate, month: $month)
                                }
                            }
                            .refreshable { await space.refresh(); agenda.revision += 1 }
                            .paperPanel()
                            .frame(width: wide && (selection != .reading || reading) ? min(420, geo.size.width * 0.42) : nil)
                        }
                        if let note = space.selected {
                            Editor(note: note, wide: wide, focus: $focus).id(note.path).paperPanel()
                                .transition(.move(edge: .trailing))
                        } else if wide && selection != .reading {
                            if selection == .documents {
                                VStack(spacing: 16) {
                                    Image(systemName: "doc.text").font(.largeTitle).foregroundStyle(MW.accent)
                                    Text("选择一篇文档").font(.title3.bold())
                                    Button("新建笔记", systemImage: "square.and.pencil") { space.dialog = .note }
                                        .buttonStyle(.bordered).buttonBorderShape(.capsule).disabled(space.files == nil)
                                }.paperPanel()
                            } else {
                                Inbox(embedded: true).paperPanel()
                            }
                        }
                    }
                    if !wide && !full {
                        HStack(spacing: 4) {
                            ForEach(Page.allCases) { page in navItem(page, caption: true, rail: false) }
                        }.padding(.horizontal, 7).padding(.top, 9).padding(.bottom, 5)
                    }
                }
            }
            .padding(.horizontal, wide ? 10 : 6).padding(.vertical, wide ? 10 : 3)
            .animation(reduceMotion ? nil : .easeInOut(duration: 0.2), value: full)
        }
        .disabled(space.relocating)
        .alert("删除笔记？", isPresented: Binding(get: { space.deleting != nil }, set: { if !$0 { space.deleting = nil } }), presenting: space.deleting) { note in
            Button("删除", role: .destructive) { space.relocate(note, to: nil) }
            Button("取消", role: .cancel) {}
        } message: { note in
            Text("「\(note.title)」及其中的 \(note.tasks.count) 条待办将从文档库移除。此操作会同步到使用同一云端文档库的设备。")
        }
        .background(MW.frame.ignoresSafeArea())
        #if DEBUG && targetEnvironment(simulator)
        .onAppear {
            let args = ProcessInfo.processInfo.arguments
            if args.contains("-DocumentsPreview") { selection = .documents }
            if args.contains("-ReadingPreview") { selection = .reading }
            if args.contains("-CalendarPreview") { selection = .calendar }
        }
        #endif
        .tint(MW.accent)
        .onChange(of: !filters.tag.isEmpty && !space.documents.contains { $0.tags.contains(filters.tag) }) { _, missing in
            if missing { filters.tag = "" }
        }
        .onChange(of: space.selected?.path) { _, next in if next == nil { focus = false } }
        .fileImporter(isPresented: $space.picking, allowedContentTypes: [.folder]) { result in
            Task {
                do { try await space.connect(result.get()) }
                catch { space.message = error.localizedDescription }
            }
        }
        .sheet(item: $space.dialog) { action in
            NavigationStack {
                switch action {
                case .task: TaskForm()
                case .note: NewNote()
                case .settings: Settings()
                case .inbox: Inbox()
                case .event: EventForm(day: space.day)
                case .reminder: ReminderForm(day: space.day)
                }
            }.errors().tint(MW.accent).presentationDragIndicator(.visible)
        }
        .errors()
    }

    func rail(expanded: Bool) -> some View {
        VStack(alignment: expanded ? .leading : .center, spacing: 6) {
            Brand(expanded: expanded).padding(.horizontal, 12).frame(height: 58)
            ForEach(Page.allCases) { page in navItem(page, caption: expanded, rail: true) }
            if space.selected != nil || selection == .documents {
                Button { space.dialog = .inbox } label: {
                    HStack {
                        Image(systemName: "tray").frame(width: 22)
                        if expanded { Text("收件箱") }
                    }.padding(.horizontal, 12).frame(height: 44)
                }
            }
            if space.files != nil {
                if expanded {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 6) {
                            ShortcutGroups(rail: true)
                            SidebarTags(page: $selection, filters: $filters, compact: false)
                        }
                    }.scrollIndicators(.hidden)
                } else {
                    SidebarTags(page: $selection, filters: $filters, compact: true)
                }
            }
            Spacer(minLength: 8)
            create(compact: false)
            ProfileButton(expanded: expanded)
        }.foregroundStyle(MW.nav).frame(width: expanded ? 175 : 52)
            .padding(.trailing, 10)
    }

    func navItem(_ page: Page, caption: Bool, rail: Bool) -> some View {
        let active = page == selection
        return Button {
            if page == .reading && space.selected != nil {
                guard !space.dirty else { space.message = "请先保存当前文档。"; return }
                space.selected = nil
            }
            selection = page
        } label: {
            HStack(spacing: rail ? 12 : 6) {
                Image(systemName: page == .today ? "sun.max.fill" : page.symbol)
                    .font(.system(size: 17, weight: .medium)).frame(width: 20)
                    .foregroundStyle(active || page == .today ? MW.coral : MW.nav)
                if caption {
                    Text(page.rawValue).font(.subheadline.weight(active ? .semibold : .regular))
                        .foregroundStyle(active ? Color.white : MW.nav).lineLimit(1).minimumScaleFactor(0.75)
                }
            }.padding(.horizontal, rail ? 12 : 2)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: rail && caption ? .leading : .center)
                .background(active ? Color.white.opacity(0.105) : .clear, in: Capsule())
                .contentShape(Rectangle())
        }.buttonStyle(.plain).accessibilityLabel(page.rawValue).accessibilityAddTraits(active ? .isSelected : [])
    }

    func create(compact: Bool) -> some View {
        Menu {
            Button("新建笔记", systemImage: "square.and.pencil") { space.dialog = .note }.disabled(space.files == nil || space.dirty)
            Button("添加待办", systemImage: "checklist") { space.planNew = selection == .calendar; space.dialog = .task }.disabled(space.files == nil)
            Button("新建日程", systemImage: "calendar") { if selection != .calendar { space.day = .now }; space.dialog = .event }
            Button("添加提醒", systemImage: "bell") { if selection != .calendar { space.day = .now }; space.dialog = .reminder }
        } label: {
            Image(systemName: "plus").font(.system(size: compact ? 17 : 21, weight: .semibold))
                .foregroundStyle(MW.frame)
                .frame(width: compact ? 30 : 44, height: compact ? 30 : 44)
                .background(MW.coral, in: Circle())
                .frame(width: 44, height: 44).contentShape(Rectangle())
        }.accessibilityLabel("快速创建")
    }
}

struct LibraryStatus: View {
    @EnvironmentObject var space: Workspace
    var body: some View {
        if space.busy { ProgressView("正在打开文档库") }
        else if space.files == nil {
            Button { space.picking = true } label: {
                HStack(spacing: 12) {
                    Image(systemName: "folder.badge.plus").foregroundStyle(MW.accent)
                        .frame(width: 38, height: 38).background(MW.blush, in: RoundedRectangle(cornerRadius: 11))
                    VStack(alignment: .leading, spacing: 3) {
                        Text("打开文档库").font(.headline)
                        Text("选择 iCloud Drive 或本机文件夹").font(.caption).foregroundStyle(MW.muted)
                    }
                    Spacer()
                    Image(systemName: "chevron.right").font(.caption).foregroundStyle(MW.muted)
                }.padding(12).background(MW.canvas, in: RoundedRectangle(cornerRadius: 14))
                    .overlay(RoundedRectangle(cornerRadius: 14).stroke(MW.line))
            }.buttonStyle(.plain)
        } else if !space.inventory.unavailable.isEmpty {
            DisclosureGroup("下载中或不可用 · \(space.inventory.unavailable.count)") {
                ForEach(space.inventory.unavailable, id: \.self) { Text($0).font(.caption) }
            }
        }
    }
}

struct ErrorAlert: ViewModifier {
    @EnvironmentObject var space: Workspace
    func body(content: Content) -> some View {
        content.alert("Meshwork", isPresented: Binding(get: { space.message != nil }, set: { if !$0 { space.message = nil } })) {
            Button("好") { space.message = nil }
        } message: { Text(space.message ?? "") }
    }
}
extension View {
    func errors() -> some View { modifier(ErrorAlert()) }
}
