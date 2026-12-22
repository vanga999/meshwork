import SwiftUI
import EventKit

struct RowTask: Identifiable {
    let note: Note
    let item: Todo
    var id: String { "\(note.path):\(item.line)" }
}

extension Workspace {
    var rows: [RowTask] {
        inventory.notes.flatMap { note in note.tasks.map { RowTask(note: note, item: $0) } }
    }
}

struct Planner: View {
    @AppStorage("recentLimit") private var recentLimit = 5
    @EnvironmentObject var space: Workspace
    @EnvironmentObject var agenda: Agenda
    @Environment(\.scenePhase) var scene
    let today: Bool
    @Binding var selected: Date
    @Binding var month: Bool
    private var day: Date { today ? selected : space.day }
    var body: some View {
        let key = stamp(day)
        let open = space.rows.filter { !$0.item.done }
        let scheduled = open.filter { $0.item.schedule?.plan == key || $0.item.schedule?.due == key }
            .sorted { ($0.item.schedule?.time ?? "") < ($1.item.schedule?.time ?? "") }
        let late = open.filter { row in
            guard let s = row.item.schedule else { return false }
            return [s.plan,s.due].compactMap { $0 }.contains(where: { $0 < key }) && s.plan != key && s.due != key
        }
        let days = Set(open.flatMap { [$0.item.schedule?.plan, $0.item.schedule?.due].compactMap { $0 } })
        let current = Calendar.current.isDateInToday(day)
        ScrollView {
            VStack(alignment: .leading, spacing: 17) {
                PaneTitle(title: today ? (current ? "今天" : stamp(day, "M 月 d 日")) : "日历",
                          subtitle: !today && month ? stamp(day, "yyyy 年") : day.formatted(.dateTime.month().day().weekday(.wide))) {
                    if !today {
                        IconAction(name: month ? "切换周视图" : "切换月视图", icon: month ? "rectangle.grid.1x2" : "calendar", filled: true) {
                            month.toggle()
                        }
                    }
                    if !current {
                        Button("今天") { if today { selected = .now } else { space.day = .now } }
                            .font(.subheadline.weight(.medium)).padding(.horizontal, 13).frame(height: 34)
                            .background(MW.raised, in: Capsule()).buttonStyle(.plain)
                    }
                    if today && current {
                        Image(systemName: "sun.max.fill").font(.title2).foregroundStyle(MW.accent)
                            .frame(width: 46, height: 46).background(MW.blush, in: Circle()).accessibilityHidden(true)
                    }
                }
                DateGrid(day: today ? $selected : $space.day, month: !today && month, taskDays: days)
                SectionLine()
                if !today && month { Text(day.formatted(.dateTime.month().day().weekday(.wide))).font(.headline) }
                LibraryStatus()
                if today && current && !late.isEmpty {
                    VStack(alignment: .leading, spacing: 4) {
                        GroupTitle(title: "之前未完成", count: late.count)
                        ForEach(late) { TaskRow(row: $0, overdue: true) }
                    }
                }
                VStack(alignment: .leading, spacing: 2) {
                    HStack {
                        GroupTitle(title: "待办", count: scheduled.count)
                        Spacer()
                        if space.files != nil {
                            Button { space.day = day; space.planNew = true; space.dialog = .task } label: {
                                Label("添加待办", systemImage: "plus").font(.subheadline.weight(.medium))
                                    .foregroundStyle(MW.accent).frame(minHeight: 44)
                            }.buttonStyle(.plain)
                        }
                    }
                    ForEach(scheduled) { TaskRow(row: $0, shownDay: key) }
                    if scheduled.isEmpty { Text("当天没有待办").font(.subheadline).foregroundStyle(MW.muted).padding(.vertical, 6) }
                }
                SectionLine()
                AgendaRows(day: day)
                let recent = Array(space.documents.lazy.filter(\.isRecentNote).prefix(max(0, recentLimit)))
                if today && !recent.isEmpty {
                    SectionLine()
                    VStack(alignment: .leading, spacing: 3) {
                        GroupTitle(title: "最近文档").padding(.bottom, 4)
                        ForEach(recent) { NoteRow(note: $0, compact: true) }
                    }
                }
            }.padding(20).padding(.bottom, 16)
        }.scrollIndicators(.hidden)
        .onReceive(NotificationCenter.default.publisher(for: .EKEventStoreChanged)) { _ in agenda.revision += 1 }
        .onReceive(NotificationCenter.default.publisher(for: .NSCalendarDayChanged)) { _ in selected = .now }
        .onChange(of: scene) { _, phase in if phase == .active { agenda.revision += 1 } }
    }
}

struct Inbox: View {
    @EnvironmentObject var space: Workspace
    @Environment(\.dismiss) var dismiss
    var embedded = false
    @State private var filter = 0
    @State private var query = ""
    private var filtered: [RowTask] {
        space.rows.filter { row in
            guard row.item.matches(query) else { return false }
            let s = row.item.schedule
            return row.item.done ? filter == 2 : (filter == 1 ? s?.plan != nil || s?.due != nil : filter == 0 && s?.plan == nil && s?.due == nil)
        }
    }
    var body: some View {
        let rows = filtered
        VStack(alignment: .leading, spacing: 18) {
            HStack {
                Text("收件箱").font(.title.bold())
                Spacer()
                if !embedded { IconAction(name: "关闭", icon: "xmark", filled: true) { dismiss() } }
            }
            HStack {
                Image(systemName: "magnifyingglass").foregroundStyle(MW.muted)
                TextField("搜索待办或标签", text: $query).submitLabel(.search).autocorrectionDisabled()
                if !query.isEmpty {
                    Button { query = "" } label: { Image(systemName: "xmark.circle.fill") }
                        .foregroundStyle(MW.muted).accessibilityLabel("清除搜索")
                }
            }.padding(.horizontal, 14).frame(minHeight: 44).background(MW.raised, in: Capsule())
            HStack(spacing: 3) {
                ForEach(0..<3, id: \.self) { i in
                    Button { filter = i } label: {
                        Text(["未排期","已排期","已完成"][i]).font(.subheadline.weight(.medium))
                            .frame(maxWidth: .infinity, minHeight: 40)
                            .background(filter == i ? MW.paper : .clear, in: Capsule())
                            .foregroundStyle(filter == i ? MW.accent : MW.muted)
                    }.buttonStyle(.plain).accessibilityAddTraits(filter == i ? .isSelected : [])
                }
            }.padding(3).background(MW.raised, in: Capsule())
            ScrollView {
                LazyVStack(spacing: 3) {
                    if rows.isEmpty {
                        Image(systemName: "tray").font(.title).foregroundStyle(MW.muted).padding(.top, 45)
                        Text(query.isEmpty ? ["没有未排期待办","没有已排期待办","还没有完成的待办"][filter] : "没有匹配的待办")
                            .font(.subheadline).foregroundStyle(MW.muted).padding(.top, 6)
                    }
                    ForEach(rows) { TaskRow(row: $0, inInbox: !embedded) }
                }
            }
        }.padding(22).padding(.top, embedded ? 0 : 8).background(MW.paper)
    }
}

struct TaskRow: View {
    @EnvironmentObject var space: Workspace
    @Environment(\.dismiss) var dismiss
    let row: RowTask
    var inInbox = false
    var shownDay: String?
    var overdue = false
    var inline = false
    @State private var editing = false
    @State private var promoting = false
    var body: some View {
        HStack(spacing: 0) {
            Button {
                Task {
                    do { try await space.change(row.note, row.item) }
                    catch { space.message = error.localizedDescription }
                }
            } label: {
                RoundedRectangle(cornerRadius: 7).fill(row.item.done ? MW.ink : Color.clear)
                    .overlay(RoundedRectangle(cornerRadius: 7).stroke(row.item.done ? MW.ink : overdue ? MW.accent : MW.check, lineWidth: 1.7))
                    .overlay { if row.item.done { Image(systemName: "checkmark").font(.caption.bold()).foregroundStyle(MW.paper) } }
                    .frame(width: 20, height: 20).frame(width: 44, height: 46).contentShape(Rectangle())
            }.padding(.leading, -11)
                .accessibilityLabel(row.item.done ? "取消完成" : "完成")
            Button {
                if row.note.standalone { editing = true }
                else { space.open(row.note); if inInbox { dismiss() } }
            } label: {
                VStack(alignment: .leading, spacing: 5) {
                    Text(row.item.title).font(.body.weight(.medium)).foregroundStyle(row.item.done ? MW.muted : MW.ink)
                        .strikethrough(row.item.done).multilineTextAlignment(.leading)
                    if !row.item.tagLine.isEmpty {
                        Text(row.item.tagLine).font(.caption.weight(.medium)).foregroundStyle(MW.accent)
                            .multilineTextAlignment(.leading)
                    }
                    let s = row.item.schedule
                    let detail = [s?.plan == shownDay ? nil : s?.plan, s?.time, s?.due.map { "截止 " + $0 }]
                        .compactMap { $0 }.joined(separator: "  ")
                    if !detail.isEmpty || (!row.note.standalone && !inline) {
                        HStack(spacing: 6) {
                            if !detail.isEmpty {
                                Text(detail).monospacedDigit().foregroundStyle(overdue ? MW.accent : MW.muted)
                            }
                            if !row.note.standalone && !inline {
                                Text(row.note.title).lineLimit(1).foregroundStyle(MW.green)
                                    .padding(.horizontal, 7).padding(.vertical, 3).background(MW.mint, in: Capsule())
                            }
                        }.font(.caption)
                    }
                }.padding(.vertical, 8).frame(maxWidth: .infinity, minHeight: 46, alignment: .leading).contentShape(Rectangle())
            }.buttonStyle(.plain)
            if row.note.standalone {
                let linked = space.documents.contains { $0.taskDocumentID != nil && $0.taskDocumentID == row.item.schedule?.id }
                IconAction(name: linked ? "打开关联文档" : "创建关联文档", icon: linked ? "doc.text" : "doc.badge.plus") {
                    guard let store = space.files else { return }
                    promoting = true
                    Task {
                        defer { promoting = false }
                        do {
                            let saved = try await store.promote(row.note)
                            guard space.files === store else { return }
                            space.open(saved)
                            if inInbox { dismiss() }
                            await space.refresh()
                        } catch { space.message = error.localizedDescription; await space.refresh() }
                    }
                }.labelStyle(.iconOnly).disabled(promoting || space.dirty)
            }
            IconAction(name: "排期", icon: "clock") { editing = true }.padding(.trailing, -10)
        }.foregroundStyle(MW.muted).disabled(space.dirty && row.note.path == space.selected?.path)
            #if DEBUG && targetEnvironment(simulator)
            .onAppear {
                let args = ProcessInfo.processInfo.arguments
                if row.note.standalone && args.contains("-MeshworkSample") && args.contains("-TaskTagsPreview") { editing = true }
            }
            #endif
            .sheet(isPresented: $editing) { NavigationStack { TaskForm(row: row) }.errors() }
    }
}

struct TaskForm: View {
    @EnvironmentObject var space: Workspace
    @Environment(\.dismiss) var dismiss
    var row: RowTask?
    @State private var title = ""
    @State private var tags = ""
    @State private var tagQuery = ""
    @State private var availableTags = [String]()
    @State private var plan = Date()
    @State private var due = Date()
    @State private var time = Date()
    @State private var planned = false
    @State private var timed = false
    @State private var deadline = false
    @State private var saving = false
    @FocusState private var entering: Bool

    var body: some View {
        EntryPanel(title: row == nil ? "新待办" : "排期", action: row == nil ? "添加待办" : "保存排期",
                   disabled: saving || (row == nil && title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty),
                   commit: { Task { await save() } }) {
            if let row { Text(row.item.title).font(.headline) }
            else { TextField("待办内容", text: $title).font(.title3.weight(.medium)).focused($entering) }
            TagEditor(tags: $tags, available: availableTags, query: $tagQuery)
            SectionLine()
            Toggle(isOn: $planned) { Label("计划日", systemImage: "calendar") }
            if planned {
                DatePicker("日期", selection: $plan, displayedComponents: .date)
                Toggle(isOn: $timed) { Label("开始时间", systemImage: "clock") }
                if timed { DatePicker("时间", selection: $time, displayedComponents: .hourAndMinute) }
            }
            Toggle(isOn: $deadline) { Label("截止日", systemImage: "flag") }
            if deadline { DatePicker("截止", selection: $due, displayedComponents: .date) }
        }.onAppear {
            entering = row == nil
            let s = row?.item.schedule
            tags = (s?.tags ?? []).joined(separator: ", ")
            availableTags = Set(space.rows.flatMap { $0.item.schedule?.tags ?? [] }).sorted()
            planned = row == nil ? space.planNew : s?.plan != nil
            timed = s?.time != nil
            deadline = s?.due != nil
            plan = dateValue(s?.plan ?? "") ?? space.day
            due = dateValue(s?.due ?? "") ?? plan
            time = dateValue(s?.time ?? "", "HH:mm") ?? .now
        }
    }
    func save() async {
        saving = true
        defer { saving = false }
        do {
            var s = row?.item.schedule ?? Schedule()
            let labels = Draft.labels(tags + "," + tagQuery)
            s.tags = labels.isEmpty ? nil : labels
            s.plan = planned ? stamp(plan) : nil
            s.due = deadline ? stamp(due) : nil
            s.time = planned && timed ? stamp(time,"HH:mm") : nil
            if let row { try await space.change(row.note, row.item, schedule: s) }
            else {
                let text = title.trimmingCharacters(in: .whitespacesAndNewlines)
                guard !text.contains(where: \.isNewline) else { throw Problem.message("请使用单行标题") }
                _ = try await space.save("Inbox/" + s.id + ".mwtask", "- [ ] " + text + " <!--mw:" + (try s.markerJSON()) + "-->\n")
            }
            dismiss()
        } catch { space.message = error.localizedDescription }
    }
}
