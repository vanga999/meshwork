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

    func restore() async {
        #if DEBUG && targetEnvironment(simulator)
        if ProcessInfo.processInfo.arguments.contains("-MeshworkSample") {
            do {
                let root = FileManager.default.temporaryDirectory.appendingPathComponent(uid())
                try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
                let store = Files(root)
                let item = Schedule(plan: stamp(.now), time: "14:00")
                let body = "# 产线联调评审\n\n## 会议结论\n\n本周先验证设备断网后的恢复流程。\n\n## 跟进事项\n\n- [ ] 整理现场联调清单 <!--mw:" + (try json(item)) + "-->\n- [x] 确认参会人员\n"
                let sample = try await store.save("Calendar/" + (try meetingFile("Demo","1")), text: body)
                let todo = Schedule(plan: stamp(.now), time: "09:30")
                _ = try await store.save("Inbox/" + todo.id + ".mwtask", text: "- [ ] 补充断网恢复用例 <!--mw:" + (try json(todo)) + "-->\n")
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
    case today = "今天", calendar = "日历", documents = "文档"
    var id: Self { self }
    var symbol: String {
        switch self {
        case .today: "sun.max"
        case .calendar: "calendar"
        case .documents: "doc.text"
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
        Home()
            #if DEBUG && targetEnvironment(simulator)
            .transformEnvironment(\.horizontalSizeClass) { size in
                if ProcessInfo.processInfo.arguments.contains("-WidePreview") { size = .regular }
            }
                #endif
                .environmentObject(space)
                .environmentObject(agenda)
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

struct Home: View {
    @EnvironmentObject var space: Workspace
    @EnvironmentObject var agenda: Agenda
    @Environment(\.horizontalSizeClass) var size
    @State private var page: Page? = .today
    @State private var selection = Page.today
    @State private var showEditor = false

    var body: some View {
        Group {
            if size == .regular {
                NavigationSplitView {
                    List(Page.allCases, selection: $page) { p in
                        Label(p.rawValue, systemImage: p.symbol).tag(p)
                    }.navigationTitle("Meshwork")
                    .navigationSplitViewColumnWidth(min: 150, ideal: 190)
                } content: {
                    content(page ?? .today)
                } detail: {
                    if let note = space.selected { Editor(note: note).id(note.path) }
                    else { ContentUnavailableView("选择文档或会议笔记", systemImage: "doc.text") }
                }
            } else {
                TabView(selection: $selection) {
                    ForEach(Page.allCases) { p in
                        NavigationStack { content(p) }
                            .tabItem { Label(p.rawValue, systemImage: p.symbol) }.tag(p)
                    }
                }
            }
        }
        .fileImporter(isPresented: $space.picking, allowedContentTypes: [.folder]) { result in
            Task {
                do { try await space.connect(result.get()) }
                catch { space.message = error.localizedDescription }
            }
        }
        .sheet(item: $space.dialog, onDismiss: { showEditor = space.selected != nil && size != .regular }) { action in
            NavigationStack {
                switch action {
                case .task: TaskForm()
                case .note: NewNote()
                case .settings: Settings()
                case .inbox: Inbox()
                case .event: EventForm(day: space.day)
                case .reminder: ReminderForm(day: space.day)
                }
            }.errors()
        }
        .onChange(of: space.selected?.path) { _, path in
            showEditor = path != nil && space.dialog == nil && size != .regular
        }
        .fullScreenCover(isPresented: $showEditor, onDismiss: { if size != .regular { space.selected = nil } }) {
            if let note = space.selected { NavigationStack { Editor(note: note).id(note.path) }.errors() }
        }
        .onChange(of: size) { _, next in showEditor = next != .regular && space.selected != nil && space.dialog == nil }
        .errors()
    }

    @ViewBuilder func content(_ p: Page) -> some View {
        Group {
            switch p {
            case .documents: Documents()
            case .today, .calendar: Planner(today: p == .today)
            }
        }
        .navigationTitle(p.rawValue)
        .refreshable { await space.refresh(); agenda.revision += 1 }
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                Button("设置", systemImage: "gearshape") { space.dialog = .settings }
            }
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    Button("新建笔记", systemImage: "square.and.pencil") { space.dialog = .note }.disabled(space.files == nil)
                    Button("添加待办", systemImage: "checklist") { space.planNew = p == .calendar; space.dialog = .task }.disabled(space.files == nil)
                    Button("新建日程", systemImage: "calendar") { if p != .calendar { space.day = .now }; space.dialog = .event }
                    Button("添加提醒", systemImage: "bell") { if p != .calendar { space.day = .now }; space.dialog = .reminder }
                } label: { Image(systemName: "plus.circle.fill").font(.title2) }
                .accessibilityLabel("快速创建")
            }
        }
    }
}

struct LibraryStatus: View {
    @EnvironmentObject var space: Workspace
    var body: some View {
        if space.busy { ProgressView("正在打开文档库") }
        else if space.files == nil {
            Section {
                Button("选择 Meshwork 文件夹", systemImage: "folder.badge.plus") { space.picking = true }
            } footer: { Text("在 iCloud Drive 选择与 Mac 相同的文档库，或选择本地文件夹。") }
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
