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
    @EnvironmentObject var space: Workspace
    @EnvironmentObject var agenda: Agenda
    @Environment(\.scenePhase) var scene
    let today: Bool
    @State private var offset = 0
    @State private var now = Date()
    var day: Date { today ? Calendar.current.date(byAdding: .day, value: offset, to: now) ?? now : space.day }
    var body: some View {
        let key = stamp(day)
        let open = space.rows.filter { !$0.item.done }
        let scheduled = open.filter { $0.item.schedule?.plan == key || $0.item.schedule?.due == key }
            .sorted { ($0.item.schedule?.time ?? "") < ($1.item.schedule?.time ?? "") }
        let late = open.filter { row in
            guard let s = row.item.schedule else { return false }
            return [s.plan,s.due].compactMap { $0 }.contains(where: { $0 < key }) && s.plan != key && s.due != key
        }
        List {
            LibraryStatus()
            if today {
                Section {
                    HStack {
                        ForEach((offset - 3)...(offset + 3), id: \.self) { delta in
                            let date = Calendar.current.date(byAdding: .day, value: delta, to: now) ?? now
                            Button { offset = delta } label: {
                                VStack {
                                    Text(date.formatted(.dateTime.weekday(.narrow))).font(.caption)
                                    Text(stamp(date,"d")).font(.headline)
                                }.frame(maxWidth: .infinity, minHeight: 50)
                                    .foregroundStyle(delta == offset ? Color.white : Color.primary)
                                    .background(delta == offset ? Color.accentColor : Color.clear, in: Capsule())
                            }.buttonStyle(.plain)
                        }
                    }
                    Button("收件箱", systemImage: "tray") { space.dialog = .inbox }
                    if offset != 0 { Button("返回今天") { offset = 0 } }
                } header: { Text(day.formatted(.dateTime.month().day().weekday(.wide))) }
            } else {
                DatePicker("选择日期", selection: $space.day, displayedComponents: .date)
                    .datePickerStyle(.graphical).listRowInsets(EdgeInsets())
            }
            AgendaRows(day: day)
            if today && offset == 0 && !late.isEmpty {
                Section("之前未完成") { ForEach(late) { TaskRow(row: $0) } }
            }
            Section("待办") {
                ForEach(scheduled) { TaskRow(row: $0) }
                if scheduled.isEmpty { Text("当天没有待办").foregroundStyle(.secondary) }
                if space.files != nil {
                    Button("安排到这一天", systemImage: "plus") {
                        space.day = day; space.planNew = true
                        space.dialog = .task
                    }
                }
            }
            if today && !space.documents.isEmpty {
                Section("最近文档") { ForEach(space.documents.prefix(5)) { NoteRow(note: $0) } }
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: .EKEventStoreChanged)) { _ in agenda.revision += 1 }
        .onReceive(NotificationCenter.default.publisher(for: .NSCalendarDayChanged)) { _ in now = .now }
        .onChange(of: scene) { _, phase in if phase == .active { now = .now; agenda.revision += 1 } }
    }
}

struct Inbox: View {
    @EnvironmentObject var space: Workspace
    @Environment(\.dismiss) var dismiss
    @State private var filter = 0
    var body: some View {
        List {
            Picker("筛选", selection: $filter) {
                Text("未排期").tag(0)
                Text("已排期").tag(1)
                Text("已完成").tag(2)
            }.pickerStyle(.segmented)
            ForEach(space.rows.filter { row in
                let s = row.item.schedule
                return row.item.done ? filter == 2 : (filter == 1 ? s?.plan != nil || s?.due != nil : filter == 0 && s?.plan == nil && s?.due == nil)
            }) { TaskRow(row: $0, inInbox: true) }
        }.navigationTitle("收件箱").toolbar { Button("完成") { dismiss() } }
    }
}

struct TaskRow: View {
    @EnvironmentObject var space: Workspace
    @Environment(\.dismiss) var dismiss
    let row: RowTask
    var inInbox = false
    @State private var editing = false
    @State private var promoting = false
    var body: some View {
        HStack {
            Button {
                Task {
                    do { try await space.change(row.note, row.item) }
                    catch { space.message = error.localizedDescription }
                }
            } label: { Image(systemName: row.item.done ? "checkmark.circle.fill" : "circle").font(.title3) }
                .accessibilityLabel(row.item.done ? "取消完成" : "完成")
            Button {
                if row.note.standalone { editing = true }
                else { space.open(row.note); if inInbox { dismiss() } }
            } label: {
                VStack(alignment: .leading) {
                    Text(row.item.title).foregroundStyle(.primary).strikethrough(row.item.done)
                    let s = row.item.schedule
                    Text([s?.plan, s?.time, s?.due.map { "截止 " + $0 }, row.note.standalone ? nil : row.note.title]
                        .compactMap { $0 }.joined(separator: "  ")).font(.caption).foregroundStyle(.secondary)
                }
            }.buttonStyle(.plain)
            Spacer()
            if row.note.standalone {
                Button("创建关联文档", systemImage: "doc.badge.plus") {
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
            Button("排期", systemImage: "clock") { editing = true }.labelStyle(.iconOnly)
        }.buttonStyle(.borderless).disabled(space.dirty && row.note.path == space.selected?.path)
            .sheet(isPresented: $editing) { NavigationStack { TaskForm(row: row) }.errors() }
    }
}

struct TaskForm: View {
    @EnvironmentObject var space: Workspace
    @Environment(\.dismiss) var dismiss
    var row: RowTask?
    @State private var title = ""
    @State private var plan = Date()
    @State private var due = Date()
    @State private var time = Date()
    @State private var planned = false
    @State private var timed = false
    @State private var deadline = false
    @State private var saving = false

    var body: some View {
        Form {
            if let row { Text(row.item.title) }
            else { TextField("待办内容", text: $title) }
            Toggle("计划日", isOn: $planned)
            if planned {
                DatePicker("日期", selection: $plan, displayedComponents: .date)
                Toggle("开始时间", isOn: $timed)
                if timed { DatePicker("时间", selection: $time, displayedComponents: .hourAndMinute) }
            }
            Toggle("截止日", isOn: $deadline)
            if deadline { DatePicker("截止", selection: $due, displayedComponents: .date) }
        }.navigationTitle(row == nil ? "新待办" : "排期").toolbar {
            Button("保存") { Task { await save() } }.disabled(saving || (row == nil && title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty))
        }.onAppear {
            let s = row?.item.schedule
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
            s.plan = planned ? stamp(plan) : nil
            s.due = deadline ? stamp(due) : nil
            s.time = planned && timed ? stamp(time,"HH:mm") : nil
            if let row { try await space.change(row.note, row.item, schedule: s) }
            else {
                let text = title.trimmingCharacters(in: .whitespacesAndNewlines)
                guard !text.contains(where: \.isNewline) else { throw Problem.message("请使用单行标题") }
                _ = try await space.save("Inbox/" + s.id + ".mwtask", "- [ ] " + text + " <!--mw:" + (try json(s)) + "-->\n")
            }
            dismiss()
        } catch { space.message = error.localizedDescription }
    }
}
