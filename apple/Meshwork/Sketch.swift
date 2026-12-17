import SwiftUI
import PencilKit

struct Sketch: View {
    @Environment(\.dismiss) private var dismiss
    @State private var canvas = PKCanvasView()
    @State private var erasing = false
    @State private var empty = false
    var receive: (UIImage) -> Void

    var body: some View {
        NavigationStack {
            CanvasView(canvas: canvas, erasing: erasing)
                .navigationTitle("手写记录")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("取消") { dismiss() }
                    }
                    ToolbarItemGroup(placement: .bottomBar) {
                        Button("撤销", systemImage: "arrow.uturn.backward") { canvas.undoManager?.undo() }
                        Spacer()
                        Button(erasing ? "画笔" : "橡皮", systemImage: erasing ? "pencil" : "eraser") { erasing.toggle() }
                    }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("插入图片") {
                            let drawing = canvas.drawing
                            guard !drawing.strokes.isEmpty else { empty = true; return }
                            let rect = drawing.bounds.insetBy(dx: -12, dy: -12)
                            let ink = drawing.image(from: rect, scale: 2)
                            let rendered = UIGraphicsImageRenderer(size: rect.size).image { context in
                                UIColor.white.setFill()
                                context.fill(CGRect(origin: .zero, size: rect.size))
                                ink.draw(at: .zero)
                            }
                            receive(rendered)
                        }
                    }
                }
                .alert("请先写下内容", isPresented: $empty) { Button("好") {} }
        }.interactiveDismissDisabled()
    }
}

private struct CanvasView: UIViewRepresentable {
    let canvas: PKCanvasView
    let erasing: Bool
    func makeUIView(context: Context) -> PKCanvasView {
        canvas.drawingPolicy = .anyInput
        canvas.overrideUserInterfaceStyle = .light
        canvas.backgroundColor = .white
        return canvas
    }
    func updateUIView(_ view: PKCanvasView, context: Context) {
        if erasing { view.tool = PKEraserTool(.vector) }
        else { view.tool = PKInkingTool(.pen, color: .black, width: 3) }
    }
}
