import SwiftUI

// Keep these pairs in sync with src/renderer/style.css and planner.css.
enum MW {
    static func rgb(_ n: Int) -> UIColor {
        UIColor(red: CGFloat(n >> 16) / 255, green: CGFloat(n >> 8 & 255) / 255,
                blue: CGFloat(n & 255) / 255, alpha: 1)
    }
    static func pair(_ light: Int, _ dark: Int) -> Color {
        Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? rgb(dark) : rgb(light) })
    }
    static let frame = Color(uiColor: rgb(0x0e0e10))
    static let nav = Color(uiColor: rgb(0xb3b2b6))
    static let coral = Color(uiColor: rgb(0xfb7259))
    static let canvas = pair(0xfaf9f7, 0x222225)
    static let paper = pair(0xfffefd, 0x202023)
    static let raised = pair(0xf4f3f1, 0x2c2c30)
    static let line = pair(0xe9e7e4, 0x38383b)
    static let ink = pair(0x242427, 0xefeeef)
    static let muted = pair(0x747377, 0xaaa9ad)
    static let accent = pair(0xcf4335, 0xff8370)
    static let blush = pair(0xffebe6, 0x412927)
    static let green = pair(0x246647, 0x8bd9b2)
    static let mint = pair(0xdff3e7, 0x213f34)
    static let check = pair(0xbdbbb8, 0x767578)
}

struct Brand: View {
    var expanded = true
    var body: some View {
        HStack(spacing: 7) {
            Image("Mark").resizable().scaledToFit().frame(width: 22, height: 22)
            if expanded { Text("Meshwork").font(.headline).tracking(-0.55).foregroundStyle(.white) }
        }.accessibilityElement(children: .combine).accessibilityLabel("Meshwork")
    }
}

struct PaneTitle<Actions: View>: View {
    var title: String
    var subtitle: String
    @ViewBuilder var actions: () -> Actions
    var body: some View {
        HStack(spacing: 8) {
            VStack(alignment: .leading, spacing: 5) {
                Text(title).font(.largeTitle.bold()).tracking(-1.2).accessibilityAddTraits(.isHeader)
                Text(subtitle).font(.subheadline).foregroundStyle(MW.muted)
            }
            Spacer(minLength: 0)
            actions()
        }.padding(.top, 4)
    }
}

struct GroupTitle: View {
    let title: String
    var count: Int?
    var body: some View {
        HStack(spacing: 7) {
            Text(title).font(.subheadline.weight(.semibold))
            if let count {
                Text("\(count)").font(.caption.weight(.medium)).monospacedDigit()
                    .padding(.horizontal, 7).padding(.vertical, 2).background(MW.raised, in: Capsule())
            }
        }.foregroundStyle(MW.muted).accessibilityAddTraits(.isHeader)
    }
}

struct IconAction: View {
    let name: String
    let icon: String
    var filled = false
    var action: () -> Void
    var body: some View {
        Button(action: action) {
            Image(systemName: icon).font(.system(size: 16, weight: .medium))
                .frame(width: 34, height: 34).background(filled ? MW.raised : .clear, in: Circle())
                .frame(width: 44, height: 44).contentShape(Rectangle())
        }.buttonStyle(.plain).accessibilityLabel(name)
    }
}

struct SectionLine: View {
    var body: some View { Rectangle().fill(MW.line).frame(height: 1) }
}

extension View {
    func paperPanel() -> some View {
        frame(maxWidth: .infinity, maxHeight: .infinity)
            .foregroundStyle(MW.ink).background(MW.paper)
            .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
    }

    func workspaceForm() -> some View {
        scrollContentBackground(.hidden).background(MW.canvas).navigationBarTitleDisplayMode(.inline)
            .tint(MW.accent)
    }
}

struct EditorToolStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.frame(minWidth: 44, minHeight: 44)
            .foregroundStyle(configuration.isPressed ? MW.accent : MW.ink)
            .background(configuration.isPressed ? MW.blush : .clear, in: RoundedRectangle(cornerRadius: 12))
    }
}

// Compact creation panels keep the primary action within reach above the keyboard.
struct EntryPanel<Fields: View>: View {
    @Environment(\.dismiss) var dismiss
    let title: String
    let action: String
    let disabled: Bool
    let commit: () -> Void
    @ViewBuilder var fields: () -> Fields

    var body: some View {
        VStack(spacing: 12) {
            HStack {
                Text(title).font(.title2.bold())
                Spacer()
                IconAction(name: "关闭", icon: "xmark", filled: true) { dismiss() }
            }
            ScrollView {
                VStack(alignment: .leading, spacing: 18) { fields() }
                    .padding(.vertical, 8).frame(maxWidth: .infinity, alignment: .leading)
            }.scrollDismissesKeyboard(.interactively)
            Button(action: commit) {
                Text(action).font(.headline).foregroundStyle(MW.paper)
                    .frame(maxWidth: .infinity, minHeight: 50)
                    .background(disabled ? MW.muted.opacity(0.5) : MW.ink, in: Capsule())
            }.buttonStyle(.plain).disabled(disabled)
        }.padding(22).padding(.top, 5).background(MW.paper).foregroundStyle(MW.ink)
            .tint(MW.accent).presentationDetents([.medium, .large]).presentationDragIndicator(.visible)
            .presentationBackground(MW.paper)
    }
}
