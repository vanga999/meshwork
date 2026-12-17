import SwiftUI
import UIKit

// The text view owns the selection. Only the serialized Markdown crosses the binding.
private final class ScheduleToken: NSTextAttachment {
    let source: String
    init(source: String) {
        self.source = source
        super.init(data: nil, ofType: nil)
        image = UIImage(systemName: "clock.fill")?.withTintColor(UIColor(MW.accent), renderingMode: .alwaysOriginal)
        bounds = CGRect(x: 0, y: -2, width: 16, height: 16)
    }
    required init?(coder: NSCoder) { nil }
}

enum MarkdownCodec {
    static var attributes: [NSAttributedString.Key:Any] {
        let paragraph = NSMutableParagraphStyle()
        paragraph.lineSpacing = 4
        return [.font: UIFont.preferredFont(forTextStyle: .body), .foregroundColor: UIColor(MW.ink), .paragraphStyle: paragraph]
    }

    static func display(_ text: String) -> NSAttributedString {
        let result = NSMutableAttributedString(string: text, attributes: attributes)
        let lines = text.components(separatedBy: "\n")
        let scheduled = Set(Todo.parse(text).filter { $0.schedule != nil }.map(\.line))
        var offset = 0
        var ranges = [NSRange]()
        for (i, line) in lines.enumerated() {
            if scheduled.contains(i), let m = line.firstMatch(of: #/ <!--mw:\{[^{}]*\}-->(?=\s*$)/#) {
                var range = NSRange(m.range, in: line)
                range.location += offset
                ranges.append(range)
            }
            offset += line.utf16.count + 1
        }
        for range in ranges.reversed() {
            let source = (text as NSString).substring(with: range)
            result.replaceCharacters(in: range, with: NSAttributedString(attachment: ScheduleToken(source: source)))
        }
        styleHeadings(result, range: NSRange(location: 0, length: result.length))
        return result
    }

    // Apply display attributes only. Never replace user input or attachment ranges.
    static func styleHeadings(_ text: NSMutableAttributedString, range: NSRange) {
        let source = text.string as NSString
        var start = range.location
        while start < NSMaxRange(range) {
            let line = source.lineRange(for: NSRange(location: start, length: 0))
            guard line.length > 0 else { break }
            let sample = source.substring(with: NSRange(location: start, length: min(4, line.length)))
            if let prefix = ["# ", "## ", "### "].first(where: { sample.hasPrefix($0) }) {
                let style: UIFont.TextStyle = prefix == "# " ? .title1 : prefix == "## " ? .title3 : .headline
                let font = UIFont.boldSystemFont(ofSize: UIFont.preferredFont(forTextStyle: style).pointSize)
                text.addAttribute(.font, value: font, range: line)
                text.addAttributes([.foregroundColor: UIColor(MW.accent), .font: UIFont.preferredFont(forTextStyle: .caption1)],
                                   range: NSRange(location: start, length: prefix.count))
            }
            start = NSMaxRange(line)
        }
    }

    static func markdown(_ value: NSAttributedString) -> String {
        let output = NSMutableString(string: value.string)
        value.enumerateAttribute(.attachment, in: NSRange(location: 0, length: value.length), options: .reverse) { attr, range, _ in
            if let token = attr as? ScheduleToken { output.replaceCharacters(in: range, with: token.source) }
        }
        return output as String
    }
}

struct MarkdownField: UIViewRepresentable {
    @Binding var text: String
    let protectedEdit: () -> Void
    class Coordinator: NSObject, UITextViewDelegate {
        var parent: MarkdownField
        var last = ""
        init(_ parent: MarkdownField) { self.parent = parent }
        func textViewDidChange(_ view: UITextView) {
            if view.markedTextRange == nil, view.selectedRange.location <= view.textStorage.length {
                let line = (view.textStorage.string as NSString).lineRange(for: view.selectedRange)
                view.textStorage.beginEditing()
                view.textStorage.addAttributes(MarkdownCodec.attributes, range: line)
                MarkdownCodec.styleHeadings(view.textStorage, range: line)
                view.textStorage.endEditing()
            }
            last = MarkdownCodec.markdown(view.attributedText)
            parent.text = last
            view.typingAttributes = MarkdownCodec.attributes
        }
        func textView(_ view: UITextView, shouldChangeTextIn range: NSRange, replacementText text: String) -> Bool {
            guard range.length > 0 else { return true }
            var protected = false
            view.attributedText.enumerateAttribute(.attachment, in: range) { value, _, _ in
                if value is ScheduleToken { protected = true }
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
            view.attributedText = MarkdownCodec.display(text)
            if view.isFirstResponder {
                view.selectedRange = NSRange(location: view.attributedText.length, length: 0)
                view.scrollRangeToVisible(view.selectedRange)
            }
        }
        view.typingAttributes = MarkdownCodec.attributes
    }
}
