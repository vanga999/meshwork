import SwiftUI
import EventKit

struct DateGrid: View {
    @EnvironmentObject var agenda: Agenda
    @Environment(\.scenePhase) var phase
    @Binding var day: Date
    let month: Bool
    let taskDays: Set<String>
    @State private var eventDays = Set<String>()
    private var calendar: Calendar { Calendar(identifier: .gregorian) }

    private func shift(_ delta: Int) {
        if let next = calendar.date(byAdding: month ? .month : .weekOfYear, value: delta, to: day) {
            day = next
        }
    }

    private var days: [Date] {
        let first = month ? calendar.dateInterval(of: .month, for: day)?.start ?? day : day
        let offset = (calendar.component(.weekday, from: first) + 5) % 7
        let length = month ? calendar.range(of: .day, in: .month, for: day)?.count ?? 31 : 7
        let count = month ? ((offset + length + 6) / 7) * 7 : 7
        return (0..<count).compactMap { calendar.date(byAdding: .day, value: $0 - offset, to: first) }
    }

    var body: some View {
        let dates = days
        VStack(spacing: 2) {
            if month {
                HStack {
                    Text(stamp(day,"M 月")).font(.title3.bold())
                    Spacer()
                    IconAction(name: "上个月", icon: "chevron.left", filled: true) { shift(-1) }
                    IconAction(name: "下个月", icon: "chevron.right", filled: true) { shift(1) }
                }
            }
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 0), count: 7), spacing: 1) {
                if month {
                    ForEach(Array("一二三四五六日"), id: \.self) { name in
                        Text(String(name)).font(.caption).foregroundStyle(MW.muted).padding(.vertical, 5)
                    }
                }
                ForEach(dates, id: \.self) { date in
                    let key = stamp(date)
                    let selected = calendar.isDate(date, inSameDayAs: day)
                    let hasItems = taskDays.contains(key) || eventDays.contains(key)
                    let dim = month && !calendar.isDate(date, equalTo: day, toGranularity: .month)
                    Button { day = date } label: {
                        VStack(spacing: 4) {
                            if !month {
                                Text(date.formatted(.dateTime.weekday(.narrow))).font(.caption)
                                    .foregroundStyle(selected ? MW.accent : MW.muted)
                            }
                            Text(String(calendar.component(.day, from: date)))
                                .font(.body.weight(selected ? .bold : .medium)).monospacedDigit()
                                .foregroundStyle(selected || calendar.isDateInToday(date) ? MW.accent : MW.ink)
                            Circle().fill(hasItems ? MW.accent : .clear).frame(width: 4, height: 4)
                        }
                        .padding(.top, 5).frame(maxWidth: .infinity, minHeight: month ? 43 : 65)
                        .background(selected ? MW.blush : .clear, in: RoundedRectangle(cornerRadius: 14))
                        .opacity(dim ? 0.36 : 1).contentShape(Rectangle())
                    }.buttonStyle(.plain).accessibilityLabel(date.formatted(.dateTime.month().day().weekday()))
                        .accessibilityValue(hasItems ? "有安排" : "").accessibilityAddTraits(selected ? .isSelected : [])
                }
            }
        }
        .contentShape(Rectangle())
        .simultaneousGesture(DragGesture(minimumDistance: 26).onEnded { gesture in
            if abs(gesture.translation.width) > max(38, abs(gesture.translation.height) * 1.5) {
                shift(gesture.translation.width < 0 ? 1 : -1)
            }
        })
        .accessibilityAction(named: month ? "上个月" : "上一周") { shift(-1) }
        .accessibilityAction(named: month ? "下个月" : "下一周") { shift(1) }
        .task(id: stamp(dates.first ?? day) + "\(month)-\(agenda.revision)-\(phase == .active)") {
            let sources = agenda.sources(.event)
            guard let first = dates.first, let last = dates.last, !sources.isEmpty, phase == .active,
                  let end = calendar.dateInterval(of: .day, for: last)?.end else { eventDays = []; return }
            let predicate = agenda.store.predicateForEvents(withStart: calendar.startOfDay(for: first), end: end, calendars: sources)
            let events = agenda.store.events(matching: predicate).filter { $0.status != .canceled }
            eventDays = Set(dates.compactMap { date in
                guard let range = calendar.dateInterval(of: .day, for: date) else { return nil }
                return events.contains { $0.startDate < range.end && $0.endDate > range.start } ? stamp(date) : nil
            })
        }
    }
}
