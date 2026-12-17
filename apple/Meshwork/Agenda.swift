import SwiftUI
import EventKit
import EventKitUI

@MainActor final class Agenda: ObservableObject {
    let store = EKEventStore()
    @Published var revision = 0
    @Published var hidden = Set(UserDefaults.standard.stringArray(forKey: "hiddenSources") ?? []) {
        didSet { UserDefaults.standard.set(Array(hidden), forKey: "hiddenSources"); revision += 1 }
    }

    func allowed(_ type: EKEntityType) -> Bool { EKEventStore.authorizationStatus(for: type) == .fullAccess }
    func connect(_ type: EKEntityType) async throws {
        let ok: Bool
        if type == .event { ok = try await store.requestFullAccessToEvents() }
        else { ok = try await store.requestFullAccessToReminders() }
        revision += 1
        guard ok else { throw Problem.message("请在系统设置中允许完全访问。") }
    }
    func sources(_ type: EKEntityType) -> [EKCalendar] {
        guard allowed(type) else { return [] }
        return store.calendars(for: type).filter { !hidden.contains($0.calendarIdentifier) }
    }
    func events(_ day: Date) -> [EKEvent] {
        let calendars = sources(.event)
        guard !calendars.isEmpty, let range = Calendar.current.dateInterval(of: .day, for: day) else { return [] }
        return store.events(matching: store.predicateForEvents(withStart: range.start, end: range.end, calendars: calendars))
            .filter { $0.status != .canceled }.sorted { $0.startDate < $1.startDate }
    }
    func reminders(_ day: Date) async -> [EKReminder] {
        let lists = sources(.reminder)
        guard !lists.isEmpty, let range = Calendar.current.dateInterval(of: .day, for: day) else { return [] }
        let predicate = store.predicateForIncompleteReminders(withDueDateStarting: range.start, ending: range.end, calendars: lists)
        return await withCheckedContinuation { resume in
            store.fetchReminders(matching: predicate) { items in resume.resume(returning: items ?? []) }
        }
    }
}

struct Settings: View {
    @AppStorage("favoriteLimit") private var favoriteLimit = 5
    @AppStorage("recentLimit") private var recentLimit = 5
    @EnvironmentObject var space: Workspace
    @EnvironmentObject var agenda: Agenda
    @Environment(\.dismiss) var dismiss
    var body: some View {
        Form {
            ProfileSection()
            Section("文档库") {
                Text(space.files?.root.lastPathComponent ?? "未选择")
                Button("更换文件夹") {
                    dismiss()
                    Task { try? await Task.sleep(for: .milliseconds(400)); space.picking = true }
                }.disabled(space.dirty || space.busy)
            }
            Section {
                Picker("收藏", selection: $favoriteLimit) {
                    ForEach([3,5,10,20], id: \.self) { Text("\($0) 条").tag($0) }
                }
                Picker("最近", selection: $recentLimit) {
                    ForEach([3,5,10,20], id: \.self) { Text("\($0) 条").tag($0) }
                }
            } header: { Text("文档展示数量") }
              footer: { Text("数量和折叠状态仅保存在本机。收藏、图标和置顶与能访问文档库的人共享。") }
            sources(.event, "日历")
            sources(.reminder, "提醒事项")
        }.workspaceForm().navigationTitle("设置").toolbar { Button("完成") { dismiss() } }
    }

    func sources(_ type: EKEntityType, _ title: String) -> some View {
        Section(title) {
            if agenda.allowed(type) {
                ForEach(agenda.store.calendars(for: type), id: \.calendarIdentifier) { cal in
                    Toggle(cal.source.title + " · " + cal.title, isOn: Binding(get: {
                        !agenda.hidden.contains(cal.calendarIdentifier)
                    }, set: { show in
                        if show { agenda.hidden.remove(cal.calendarIdentifier) }
                        else { agenda.hidden.insert(cal.calendarIdentifier) }
                    }))
                }
            } else {
                Button("连接" + title) {
                    Task {
                        do { try await agenda.connect(type) }
                        catch { space.message = error.localizedDescription }
                    }
                }
            }
        }
    }
}

struct EventEditor: UIViewControllerRepresentable {
    let store: EKEventStore
    let event: EKEvent
    let finish: () -> Void

    class Delegate: NSObject, EKEventEditViewDelegate {
        let finish: () -> Void
        init(_ finish: @escaping () -> Void) { self.finish = finish }
        func eventEditViewController(_ controller: EKEventEditViewController, didCompleteWith action: EKEventEditViewAction) {
            finish()
        }
    }
    func makeCoordinator() -> Delegate { Delegate(finish) }
    func makeUIViewController(context: Context) -> EKEventEditViewController {
        let vc = EKEventEditViewController()
        vc.eventStore = store
        vc.event = event
        vc.editViewDelegate = context.coordinator
        return vc
    }
    func updateUIViewController(_ controller: EKEventEditViewController, context: Context) {}
}

struct EventForm: View {
    @EnvironmentObject var agenda: Agenda
    @Environment(\.dismiss) var dismiss
    var day: Date
    var existing: EKEvent?
    @State private var event: EKEvent?
    @State private var error = ""
    var body: some View {
        Group {
            if let event {
                EventEditor(store: agenda.store, event: event) { agenda.revision += 1; dismiss() }
            } else if !error.isEmpty { Text(error).padding() }
            else { ProgressView() }
        }.task {
            do {
                if !agenda.allowed(.event) { try await agenda.connect(.event) }
                if let existing { event = existing; return }
                let item = EKEvent(eventStore: agenda.store)
                item.calendar = agenda.store.defaultCalendarForNewEvents
                guard item.calendar != nil else { throw Problem.message("请先添加可写日历。") }
                item.startDate = Calendar.current.date(bySettingHour: 9, minute: 0, second: 0, of: day) ?? day
                item.endDate = item.startDate.addingTimeInterval(3600)
                event = item
            } catch { self.error = error.localizedDescription }
        }.interactiveDismissDisabled(event != nil)
    }
}

struct ReminderForm: View {
    @EnvironmentObject var agenda: Agenda
    @EnvironmentObject var space: Workspace
    @Environment(\.dismiss) var dismiss
    var day: Date
    var existing: EKReminder?
    @State private var title = ""
    @State private var date = Date()
    @State private var list = ""
    @State private var timed = true
    @State private var deleting = false

    var body: some View {
        Form {
            TextField("标题", text: $title)
            Picker("列表", selection: $list) {
                ForEach(agenda.sources(.reminder).filter(\.allowsContentModifications), id: \.calendarIdentifier) { cal in
                    Text(cal.title).tag(cal.calendarIdentifier)
                }
            }
            Toggle("指定时间", isOn: $timed)
            DatePicker("提醒日期", selection: $date, displayedComponents: timed ? [.date,.hourAndMinute] : [.date])
            if let existing {
                Button("标为完成") { apply { existing.isCompleted = true; try agenda.store.save(existing, commit: true) } }
                Button("删除提醒", role: .destructive) { deleting = true }
                    .confirmationDialog("确认删除提醒？", isPresented: $deleting) {
                        Button("删除", role: .destructive) { apply { try agenda.store.remove(existing, commit: true) } }
                    }
            }
        }.workspaceForm().navigationTitle("提醒事项").toolbar {
            Button("保存") {
                apply {
                    guard let cal = agenda.store.calendar(withIdentifier: list), cal.allowsContentModifications else {
                        throw Problem.message("请选择可写列表")
                    }
                    let item = existing ?? EKReminder(eventStore: agenda.store)
                    item.calendar = cal
                    item.title = title
                    item.dueDateComponents = Calendar.current.dateComponents(timed ? [.year,.month,.day,.hour,.minute] : [.year,.month,.day], from: date)
                    try agenda.store.save(item, commit: true)
                }
            }.disabled(title.trimmingCharacters(in: .whitespaces).isEmpty || list.isEmpty)
        }.task {
            do {
                if !agenda.allowed(.reminder) { try await agenda.connect(.reminder) }
                title = existing?.title ?? ""
                timed = existing == nil || existing?.dueDateComponents?.hour != nil
                date = existing?.dueDateComponents?.date ?? day
                list = existing?.calendar.calendarIdentifier ?? agenda.sources(.reminder).first(where: \.allowsContentModifications)?.calendarIdentifier ?? ""
            } catch { space.message = error.localizedDescription }
        }
    }
    func apply(_ update: () throws -> Void) {
        do { try update(); agenda.revision += 1; dismiss() }
        catch { agenda.store.reset(); agenda.revision += 1; space.message = error.localizedDescription; dismiss() }
    }
}

struct AgendaRows: View {
    @EnvironmentObject var agenda: Agenda
    @EnvironmentObject var space: Workspace
    let day: Date
    @State private var events = [EKEvent]()
    @State private var bridged = [EKEvent]()
    @State private var reminders = [EKReminder]()
    @State private var editing: EKEvent?
    @State private var reminder: EKReminder?

    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            GroupTitle(title: "日程与提醒", count: events.count + reminders.count)

            ForEach(events.indices, id: \.self) { i in
                let item = events[i]
                HStack {
                    Button {
                        editing = item
                    } label: {
                        HStack(spacing: 12) {
                            Capsule().fill(Color(cgColor: item.calendar.cgColor)).frame(width: 3, height: 39)
                            VStack(alignment: .leading, spacing: 5) {
                                Text(item.title ?? "无标题").font(.body.weight(.medium))
                                Text((item.isAllDay ? "全天" : stamp(item.startDate,"HH:mm") + " – " + stamp(item.endDate,"HH:mm")) + " · " + item.calendar.title)
                                    .font(.caption).monospacedDigit().foregroundStyle(MW.muted)
                            }
                        }.multilineTextAlignment(.leading).frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
                    }.buttonStyle(.plain)
                    Spacer()
                    IconAction(name: "会议笔记", icon: "doc.badge.plus") { Task { await meeting(item) } }
                        .foregroundStyle(MW.muted).disabled(space.files == nil || space.dirty)
                }
            }
            if !bridged.isEmpty {
                DisclosureGroup("Mac 同步的待办日程 · \(bridged.count)") {
                    ForEach(bridged.indices, id: \.self) { i in
                        Text(bridged[i].title ?? "待办")
                    }
                }
            }
            ForEach(reminders, id: \.calendarItemIdentifier) { item in
                Button(item.title ?? "提醒", systemImage: "bell") { reminder = item }
                    .disabled(!item.calendar.allowsContentModifications || item.hasRecurrenceRules)
            }
            if !agenda.allowed(.event) {
                Button { space.dialog = .settings } label: {
                    HStack {
                        Image(systemName: "calendar.badge.plus").foregroundStyle(MW.accent)
                        Text("连接 Apple 日历").font(.subheadline.weight(.medium))
                        Spacer()
                        Image(systemName: "chevron.right").font(.caption).foregroundStyle(MW.muted)
                    }.padding(.horizontal, 14).frame(minHeight: 48)
                        .background(MW.canvas, in: RoundedRectangle(cornerRadius: 13))
                        .overlay(RoundedRectangle(cornerRadius: 13).stroke(MW.line))
                }.buttonStyle(.plain)
            } else if events.isEmpty && reminders.isEmpty && bridged.isEmpty { Text("当天没有日程").foregroundStyle(.secondary) }
        }
        .task(id: stamp(day) + "-\(agenda.revision)-\(space.inventory.notes.count)") {
            // The URL contains a private Mac link key, not the Markdown task ID.
            let groups = Dictionary(grouping: agenda.events(day)) { event in
                event.url?.scheme == "meshwork" && event.url?.host == "task"
            }
            events = groups[false] ?? []
            bridged = groups[true] ?? []
            let next = await agenda.reminders(day)
            if !Task.isCancelled { reminders = next }
        }
        .sheet(isPresented: Binding(get: { editing != nil }, set: { if !$0 { editing = nil } })) {
            if let editing { EventForm(day: day, existing: editing) }
        }
        .sheet(isPresented: Binding(get: { reminder != nil }, set: { if !$0 { reminder = nil } })) {
            NavigationStack { ReminderForm(day: day, existing: reminder) }.errors()
        }
    }

    func meeting(_ event: EKEvent) async {
        do {
            var key = event.calendarItemExternalIdentifier ?? event.calendarItemIdentifier
            if event.hasRecurrenceRules || event.isDetached {
                key += String(format: "-%.0f", (event.occurrenceDate ?? event.startDate).timeIntervalSince1970)
            }
            let source = event.calendar.source.title + " · " + event.calendar.title
            let name = try meetingFile(source, key)
            let legacy = try meetingFile(event.calendar.calendarIdentifier, key)
            let matches = space.documents.filter { $0.filename == name || $0.filename == legacy }
            guard matches.count < 2 else { throw Problem.message("找到多份会议笔记，请从文档打开。") }
            if let existing = matches.first { space.open(existing); return }
            guard !space.inventory.unavailable.contains(where: { $0.contains(name) || $0.contains(legacy) }) else {
                throw Problem.message("会议笔记尚不可用，请等待下载完成。")
            }
            let title = (event.title ?? "会议").components(separatedBy: .newlines).joined(separator: " ")
            let time = event.isAllDay ? "全天" : stamp(event.startDate,"HH:mm") + " – " + stamp(event.endDate,"HH:mm")
            let text = "# \(title)\n\n\(stamp(event.startDate)) · \(time)\n\n## 会议记录\n\n## 跟进事项\n\n- [ ] \n"
            let note = try await space.save("Calendar/" + name, text)
            space.open(note)
        } catch { space.message = error.localizedDescription }
    }
}
