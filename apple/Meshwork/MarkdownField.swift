import SwiftUI
import UIKit

// The text view owns the selection. Only the serialized Markdown crosses the binding.
private final class MarkdownToken: NSTextAttachment {
    let source: String
    let symbol: String
    init(source: String, symbol: String) {
        self.symbol = symbol
        self.source = source
        super.init(data: nil, ofType: nil)
        image = symbol.isEmpty ? nil : UIImage(systemName: symbol)?.withTintColor(UIColor(MW.accent), renderingMode: .alwaysOriginal)
        bounds = CGRect(x: 0, y: -2, width: symbol.isEmpty ? 0 : 19, height: 16)
    }
    required init?(coder: NSCoder) { nil }
}

// Match the desktop rich-paste format in src/shared/note-style.ts.
// Only interpret canonical declarations, never load HTML or external resources.
struct NoteStyle {
    let opening: String
    var foreground: UIColor?
    var background: UIColor?
    var bold = false
    var italic = false
    var underline = false
    var strike = false

    private init?(_ css: Substring) {
        opening = "<span style=\"\(css)\">"
        for part in css.split(separator: ";", omittingEmptySubsequences: false) {
            switch part {
            case "font-weight:bold": bold = true
            case "font-style:italic": italic = true
            case "text-decoration:underline": underline = true
            case "text-decoration:line-through": strike = true
            case "text-decoration:underline line-through": underline = true; strike = true
            default:
                guard let m = part.wholeMatch(of: #/(color|background-color):\#([0-9a-f]{6})([0-9a-f]{2})?/#),
                      let rgb = Int(m.2, radix: 16) else { return nil }
                let alpha = m.3.flatMap { Int($0, radix: 16) } ?? 255
                let color = MW.rgb(rgb).withAlphaComponent(CGFloat(alpha) / 255)
                if m.1 == "color" { foreground = color } else { background = color }
            }
        }
    }

    static func runs(_ line: String, visit: (String, NoteStyle?) -> Void) {
        guard line.contains("<span style=") else { visit(line, nil); return }
        var start = line.startIndex
        for match in line.matches(of: #/`[^`\r\n]+`|<span style="([^"\r\n]+)">([^\r\n]+?)<\/span>/#) {
            guard let css = match.1, let content = match.2, let style = NoteStyle(css) else { continue }
            if start < match.range.lowerBound { visit(String(line[start..<match.range.lowerBound]), nil) }
            visit(String(content), style)
            start = match.range.upperBound
        }
        if start < line.endIndex { visit(String(line[start...]), nil) }
    }

    static func reading(_ line: String) -> AttributedString {
        guard line.contains("<span style=") else {
            return (try? AttributedString(markdown: line)) ?? AttributedString(line)
        }
        var result = AttributedString()
        runs(line) { value, style in
            guard let style else {
                let options = AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
                result += (try? AttributedString(markdown: value, options: options)) ?? AttributedString(value)
                return
            }
            var run = AttributedString(value)
            if let color = style.foreground { run.foregroundColor = Color(uiColor: color) }
            if let color = style.background { run.backgroundColor = Color(uiColor: color) }
            var intent: InlinePresentationIntent = []
            if style.bold { intent.insert(.stronglyEmphasized) }
            if style.italic { intent.insert(.emphasized) }
            if style.strike { intent.insert(.strikethrough) }
            run.inlinePresentationIntent = intent
            if style.underline { run.underlineStyle = .single }
            result += run
        }
        return result
    }

    func editing(_ base: [NSAttributedString.Key:Any]) -> [NSAttributedString.Key:Any] {
        var attrs = base
        if let foreground { attrs[.foregroundColor] = foreground }
        if let background { attrs[.backgroundColor] = background }
        if bold, let font = base[.font] as? UIFont { attrs[.font] = UIFont.boldSystemFont(ofSize: font.pointSize) }
        if italic { attrs[.obliqueness] = 0.2 }
        if underline { attrs[.underlineStyle] = NSUnderlineStyle.single.rawValue }
        if strike { attrs[.strikethroughStyle] = NSUnderlineStyle.single.rawValue }
        return attrs
    }
}

enum MarkdownCodec {
    static var attributes: [NSAttributedString.Key:Any] {
        let paragraph = NSMutableParagraphStyle()
        paragraph.lineSpacing = 4
        return [.font: UIFont.preferredFont(forTextStyle: .body), .foregroundColor: UIColor(MW.ink), .paragraphStyle: paragraph]
    }

    private static let span = NSAttributedString.Key("Meshwork.inline")

    static func display(_ text: String, source: Bool = false) -> NSAttributedString {
        let result = NSMutableAttributedString(string: "")
        let scheduled = Set(Todo.parse(text).filter { $0.schedule != nil }.map(\.line))
        var fence = ""
        let base = attributes
        func token(_ raw: String, _ symbol: String, style: [NSAttributedString.Key:Any]? = nil) {
            let item = NSMutableAttributedString(attachment: MarkdownToken(source: raw, symbol: symbol))
            item.addAttributes(style ?? base, range: NSRange(location: 0, length: item.length))
            result.append(item)
        }
        func append(_ value: String, _ attrs: [NSAttributedString.Key:Any]) {
            result.append(NSAttributedString(string: value, attributes: attrs))
        }
        for (i, raw) in text.components(separatedBy: "\n").enumerated() {
            if i > 0 { append("\n", base) }
            var line = raw
            var clock: String?
            var suffix = ""
            if scheduled.contains(i), let m = line.firstMatch(of: #/ <!--mw:\{[^{}]*\}-->(?=\s*$)/#) {
                clock = String(m.0)
                suffix = String(line[m.range.upperBound...])
                line = String(line[..<m.range.lowerBound])
            }
            var style = base
            let trimmed = line.trimmingCharacters(in: .whitespacesAndNewlines)
            let boundary = trimmed.hasPrefix("~~~") || trimmed.hasPrefix("```")
            if source || !fence.isEmpty || boundary {
                style[.font] = UIFont.monospacedSystemFont(ofSize: 15, weight: .regular)
                let previous = fence
                if boundary {
                    let marker = String(trimmed.prefix { $0 == trimmed.first })
                    if fence.isEmpty { fence = marker }
                    else if marker.hasPrefix(fence), marker == trimmed { fence = "" }
                }
                if source || previous == fence { append(line, style) }
                else {
                    // Preserve indentation and CRLF on fence lines.
                    let range = line.range(of: trimmed)!
                    append(String(line[..<range.lowerBound]), style)
                    token(trimmed, "chevron.left.forwardslash.chevron.right")
                    append(String(line[range.upperBound...]), style)
                }
            } else {
                if let m = line.firstMatch(of: #/^(\#{1,6}) /#) {
                    let size: UIFont.TextStyle = m.1.count == 1 ? .title1 : m.1.count == 2 ? .title3 : .headline
                    style[.font] = UIFont.boldSystemFont(ofSize: UIFont.preferredFont(forTextStyle: size).pointSize)
                    token(String(m.0), "", style: style)
                    line.removeSubrange(m.range)
                } else if let m = line.firstMatch(of: #/^([ \t]*)([-*+] (?:\[([ xX])\] )?|> )/#) {
                    append(String(m.1), style)
                    let symbol = m.3.map { $0 == " " ? "square" : "checkmark.square.fill" }
                    token(String(m.2), symbol ?? (m.2 == "> " ? "text.quote" : "circle.fill"))
                    line.removeSubrange(m.range)
                }
                NoteStyle.runs(line) { line, rich in
                    if let rich {
                        var attrs = rich.editing(style)
                        attrs[span] = [rich.opening, "</span>", uid()]
                        append(line, attrs)
                        return
                    }
                    var cursor = line.startIndex
                    for m in line.matches(of: #/!?\[[^\]\r\n]+\]\([^)\r\n]+\)|\*\*[^*\r\n]+\*\*|__[^_\r\n]+__|~~[^~\r\n]+~~|`[^`\r\n]+`|\*[^*\r\n]+\*/#) {
                        append(String(line[cursor..<m.range.lowerBound]), style)
                        cursor = m.range.upperBound
                        let value = String(m.0)
                        if value.hasPrefix("!") { token(value, "photo"); continue }
                        var attrs = style
                        let font = style[.font] as! UIFont
                        let mark = String(value.prefix(2))
                        var open = String(value.prefix(1))
                        var close = open
                        switch open {
                        case "[":
                            close = String(value[value.firstIndex(of: "]")!...])
                            attrs[.foregroundColor] = UIColor(MW.accent)
                            attrs[.underlineStyle] = NSUnderlineStyle.single.rawValue
                        case "`": attrs[.font] = UIFont.monospacedSystemFont(ofSize: font.pointSize, weight: .regular)
                        case "*" where mark != "**":
                            attrs[.obliqueness] = 0.2
                        default:
                            open = mark
                            close = mark
                            if mark == "~~" { attrs[.strikethroughStyle] = NSUnderlineStyle.single.rawValue }
                            else { attrs[.font] = UIFont.boldSystemFont(ofSize: font.pointSize) }
                        }
                        // Keep adjacent runs distinct even when their delimiters match.
                        attrs[span] = [open, close, uid()]
                        append(String(value.dropFirst(open.count).dropLast(close.count)), attrs)
                    }
                    append(String(line[cursor...]), style)
                }
            }
            if let clock {
                token(clock, "clock.fill")
                append(suffix, base)
            }
        }
        return result
    }

    static func markdown(_ value: NSAttributedString) -> String {
        let text = value.string as NSString
        var output = ""
        let all = NSRange(location: 0, length: value.length)
        value.enumerateAttribute(span, in: all) { attr, range, _ in
            if let pair = attr as? [String] {
                output += pair[0] + text.substring(with: range) + pair[1]
            } else {
                value.enumerateAttribute(.attachment, in: range) { item, run, _ in
                    output += (item as? MarkdownToken)?.source ?? text.substring(with: run)
                }
            }
        }
        return output
    }
}

struct MarkdownField: UIViewRepresentable {
    @Binding var text: String
    var source = false
    let protectedEdit: () -> Void
    class Coordinator: NSObject, UITextViewDelegate {
        var parent: MarkdownField
        var last = ""
        init(_ parent: MarkdownField) { self.parent = parent }
        func textViewDidChange(_ view: UITextView) {
            last = MarkdownCodec.markdown(view.attributedText)
            parent.text = last
            let cursor = view.selectedRange.location
            if !parent.source, view.markedTextRange == nil, cursor > 0, cursor <= view.textStorage.length,
               (view.textStorage.string as NSString).character(at: cursor - 1) == 10 {
                view.typingAttributes = MarkdownCodec.attributes
            }
        }
        func textView(_ view: UITextView, shouldChangeTextIn range: NSRange, replacementText text: String) -> Bool {
            guard range.length > 0 else { return true }
            var protected = false
            view.attributedText.enumerateAttribute(.attachment, in: range) { value, _, _ in
                if (value as? MarkdownToken)?.symbol == "clock.fill" { protected = true }
            }
            if protected { parent.protectedEdit() }
            return !protected
        }
    }
    func makeCoordinator() -> Coordinator { Coordinator(self) }
    func makeUIView(context: Context) -> UITextView {
        let view = UITextView()
        view.delegate = context.coordinator
        view.backgroundColor = .clear
        view.smartQuotesType = .no
        view.smartDashesType = .no
        view.autocorrectionType = .no
        view.autocapitalizationType = .none
        view.adjustsFontForContentSizeCategory = true
        view.keyboardDismissMode = .interactive
        view.textContainer.lineFragmentPadding = 0
        view.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        return view
    }
    func updateUIView(_ view: UITextView, context: Context) {
        context.coordinator.parent = self
        if context.coordinator.last != text {
            context.coordinator.last = text
            view.attributedText = MarkdownCodec.display(text, source: source)
            if view.isFirstResponder {
                view.selectedRange = NSRange(location: view.attributedText.length, length: 0)
                view.scrollRangeToVisible(view.selectedRange)
            }
        }
        if view.textStorage.length == 0 { view.typingAttributes = MarkdownCodec.attributes }
    }
}
