import SwiftUI
import PhotosUI
import CryptoKit

struct NoteRow: View {
    @EnvironmentObject var space: Workspace
    var note: Note
    var body: some View {
        Button { space.open(note) } label: {
            HStack {
                Image(systemName: note.meeting ? "calendar" : "doc.text")
                VStack(alignment: .leading, spacing: 4) {
                    Text(note.title.isEmpty ? "无标题" : note.title).foregroundStyle(.primary).lineLimit(2)
                    Text(([note.folder] + note.tags.map { "#" + $0 }).joined(separator: "  "))
                        .font(.caption).foregroundStyle(.secondary).lineLimit(1)
                }
            }
        }
    }
}

struct Documents: View {
    @EnvironmentObject var space: Workspace
    @State private var query = ""
    @State private var folder = "*"
    @State private var tag = ""
    var body: some View {
        let notes = space.documents.filter { note in
            (folder == "*" || note.folder == folder) && (tag.isEmpty || note.tags.contains(tag)) &&
            (query.isEmpty || ([note.title,note.body,note.path] + note.tags).contains { $0.localizedCaseInsensitiveContains(query) })
        }
        List {
            LibraryStatus()
            if space.files != nil {
                Picker("文件夹", selection: $folder) {
                    Text("全部").tag("*")
                    Text("根目录").tag("")
                    ForEach(space.inventory.folders.sorted(), id: \.self) { Text($0).tag($0) }
                }
                Picker("标签", selection: $tag) {
                    Text("全部").tag("")
                    ForEach(Set(space.documents.flatMap(\.tags)).sorted(), id: \.self) { Text($0).tag($0) }
                }
                Section("按最近修改排序 · \(notes.count)") {
                    ForEach(notes) { NoteRow(note: $0) }
                    if notes.isEmpty { Text("没有匹配的文档").foregroundStyle(.secondary) }
                }
            }
        }.searchable(text: $query, prompt: "搜索标题、正文和标签")
    }
}

struct NewNote: View {
    @EnvironmentObject var space: Workspace
    @Environment(\.dismiss) var dismiss
    @State private var title = ""
    @State private var folder = "Quick Notes"
    @State private var custom = ""
    @State private var saving = false
    var body: some View {
        Form {
            TextField("笔记标题", text: $title)
            Picker("目录", selection: $folder) {
                Text("根目录").tag("")
                ForEach(Set(space.inventory.folders + ["Quick Notes"]).sorted(), id: \.self) { Text($0).tag($0) }
                Text("新建文件夹").tag(".new")
            }
            if folder == ".new" { TextField("文件夹名称", text: $custom) }
        }.navigationTitle("新建笔记").toolbar {
            Button("创建") {
                saving = true
                Task {
                    defer { saving = false }
                    do {
                        let name = title.trimmingCharacters(in: .whitespacesAndNewlines)
                        let parent = folder == ".new" ? custom : folder
                        let path = (parent.isEmpty ? "" : parent + "/") + uid() + ".md"
                        let raw = try Note(path, "").rendered("", title: name.isEmpty ? stamp(.now,"yyyy-MM-dd HH:mm") : name)
                        let note = try await space.save(path, raw)
                        space.open(note)
                        dismiss()
                    } catch { space.message = error.localizedDescription }
                }
            }.disabled(saving || space.dirty || (folder == ".new" && custom.isEmpty))
        }
    }
}

struct Draft: Equatable, Codable {
    var title: String
    var text: String
    var tags: String
    init(_ note: Note) {
        title = note.title
        text = note.body
        tags = note.tags.joined(separator: ", ")
    }
    func render(_ note: Note) throws -> String {
        let values = tags.components(separatedBy: CharacterSet(charactersIn: ",，"))
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
        return try note.rendered(text, title: title == note.title || note.meeting ? nil : title, labels: values == note.tags ? nil : values)
    }
}

struct Editor: View {
    @EnvironmentObject var space: Workspace
    @Environment(\.dismiss) var dismiss
    @Environment(\.scenePhase) var scene
    @Environment(\.horizontalSizeClass) var size
    let note: Note
    @State private var base: Note
    @State private var draft: Draft
    @State private var edit: Bool
    @State private var saving = false
    @State private var failure = ""
    @State private var photo: PhotosPickerItem?
    @State private var camera = false
    @State private var drawing = false
    @State private var discard = false
    @State private var adding = false
    @State private var restored = false
    @State private var saveJob: Task<Void,Never>?

    init(note: Note) {
        self.note = note
        _base = State(initialValue: note)
        _draft = State(initialValue: Draft(note))
        _edit = State(initialValue: note.body.isEmpty)
    }

    var recovery: URL {
        let path = (space.files?.root.path ?? "") + "/" + note.path
        let hash = SHA256.hash(data: Data(path.utf8)).map { String(format:"%02x",$0) }.joined()
        return URL.applicationSupportDirectory.appendingPathComponent("draft-" + hash)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if !failure.isEmpty {
                Text(failure).font(.caption).foregroundStyle(.red)
                HStack {
                    Button("另存副本") { Task { await persist(copy: true) } }
                    Button("重试") { failure = ""; Task { await persist() } }.disabled(restored)
                    Button("放弃草稿", role: .destructive) { discard = true }
                        .confirmationDialog("确定放弃本机未保存的修改？", isPresented: $discard) {
                            Button("放弃草稿", role: .destructive) { reset() }
                        }
                }.disabled(saving)
            }
            if edit {
                if !base.meeting { TextField("标题", text: $draft.title).font(.title2.bold()) }
                TextField("标签，用逗号分隔", text: $draft.tags).font(.subheadline)
                Divider()
                MarkdownField(text: $draft.text) {
                    space.message = "时钟保存了待办关联，请在阅读模式中修改排期，或只编辑待办文字。"
                }
                HStack(spacing: 14) {
                    Button("标题", systemImage: "textformat.size") { draft.text += "\n## " }
                    Button("待办", systemImage: "checklist") { draft.text += "\n- [ ] " }
                    PhotosPicker(selection: $photo, matching: .images) { Label("插图", systemImage: "photo") }
                    Button("手写", systemImage: "pencil.tip") { drawing = true }
                    PasteButton(supportedContentTypes: [.image]) { providers in
                        guard let provider = providers.first else { return }
                        adding = true
                        provider.loadObject(ofClass: UIImage.self) { value, _ in
                            Task { @MainActor in await append(value as? UIImage) }
                        }
                    }.buttonBorderShape(.circle)
                    if UIImagePickerController.isSourceTypeAvailable(.camera) {
                        Button("拍照", systemImage: "camera") { camera = true }
                    }
                    Spacer()
                    Text(adding ? "导入中" : saving ? "保存中" : space.dirty ? "未保存" : "已保存").font(.caption).foregroundStyle(.secondary)
                }.labelStyle(.iconOnly).padding(.vertical, 8).disabled(adding)
            } else {
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        if !base.meeting { Text(draft.title).font(.title.bold()) }
                        if !draft.tags.isEmpty { Text(draft.tags).font(.caption).foregroundStyle(.secondary) }
                        MarkdownReader(note: base)
                    }.frame(maxWidth: .infinity, alignment: .leading)
                }
            }
        }
        .padding()
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if size != .regular {
                ToolbarItem(placement: .topBarLeading) {
                    Button("返回") { dismiss() }.disabled(space.dirty || saving || adding)
                }
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button(edit ? "完成" : "编辑") {
                    if edit { Task { await persist(); if !space.dirty { edit = false } } }
                    else { edit = true }
                }.disabled(saving || adding)
            }
        }
        .onAppear {
            #if DEBUG && targetEnvironment(simulator)
            if ProcessInfo.processInfo.arguments.contains("-MeshworkSample") && ProcessInfo.processInfo.arguments.contains("-EditPreview") {
                edit = true
                draft.text = MarkdownCodec.markdown(MarkdownCodec.display(draft.text)) + "\n已记录现场意见。"
            }
            #endif
            guard let data = try? Data(contentsOf: recovery), let pending = try? JSONDecoder().decode(Draft.self, from: data), pending != Draft(note) else { return }
            draft = pending
            edit = true
            restored = true
            failure = "已恢复未保存草稿，请另存副本以保留两个版本。"
        }
        .onChange(of: note.raw) { _, _ in
            if !space.dirty { base = note; draft = Draft(note) }
        }
        .onChange(of: draft) { _, value in
            saveJob?.cancel()
            space.dirty = saving || value != Draft(base)
            if space.dirty {
                cache()
                if failure.isEmpty {
                    saveJob = Task {
                        try? await Task.sleep(for: .milliseconds(750))
                        if !Task.isCancelled { await persist() }
                    }
                }
            } else if !saving {
                failure = ""
                restored = false
                try? FileManager.default.removeItem(at: recovery)
            }
        }
        .onChange(of: scene) { _, phase in
            if phase != .active { Task { await persist() } }
        }
        .onChange(of: photo) { _, item in
            guard let item else { return }
            adding = true
            Task {
                let bytes = try? await item.loadTransferable(type: Data.self)
                await append(bytes.flatMap { UIImage(data: $0) })
                photo = nil
            }
        }
        .sheet(isPresented: $camera) { Camera { image in camera = false; adding = true; Task { await append(image) } } }
        .sheet(isPresented: $drawing) { Sketch { image in drawing = false; adding = true; Task { await append(image) } } }
    }

    func cache() {
        do {
            try FileManager.default.createDirectory(at: recovery.deletingLastPathComponent(), withIntermediateDirectories: true)
            try JSONEncoder().encode(draft).write(to: recovery, options: [.atomic,.completeFileProtection])
        } catch { space.message = "本地草稿保存失败 · " + error.localizedDescription }
    }

    func reset() {
        try? FileManager.default.removeItem(at: recovery)
        failure = ""
        restored = false
        space.dirty = false
        draft = Draft(base)
        Task { await space.refresh() }
    }

    func persist(copy: Bool = false) async {
        guard !saving, copy || (space.dirty && failure.isEmpty && !restored) else { return }
        let value = draft
        saving = true
        defer { saving = false }
        do {
            let path = copy ? (base.folder.isEmpty ? "" : base.folder + "/") + uid() + ".md" : base.path
            if !copy { try base.checkTaskLinks(value.text) }
            var raw = try value.render(base)
            if copy {
                raw = raw.replacing(#/ <!--mw:\{[^{}]*\}-->/#, with: "")
                raw = try Note(path, raw).rendered(Note(path, raw).body, title: value.title + " 副本")
            }
            let saved = try await space.save(path, raw, original: copy ? nil : base.raw)
            if draft == value {
                try? FileManager.default.removeItem(at: recovery)
                space.dirty = false
                space.selected = saved
                failure = ""
                restored = false
            }
            if !copy { base = saved }
            if draft != value && !copy {
                space.dirty = true
                Task { await persist() }
            }
        } catch { failure = error.localizedDescription; cache() }
    }

    func append(_ image: UIImage?) async {
        defer { adding = false }
        do {
            guard let data = image?.pngData(), let files = space.files else { throw Problem.message("图片读取失败") }
            let path = try await files.addImage(data)
            let prefix = String(repeating: "../", count: note.path.components(separatedBy: "/").count - 1)
            draft.text += "\n![图片](\(prefix)\(path))\n"
        } catch { space.message = error.localizedDescription }
    }
}

struct MarkdownReader: View {
    @EnvironmentObject var space: Workspace
    let note: Note
    var body: some View {
        let lines = note.body.components(separatedBy: "\n")
        let tasks = Dictionary(uniqueKeysWithValues: note.tasks.map { ($0.line,$0) })
        LazyVStack(alignment: .leading, spacing: 8) {
            ForEach(lines.indices, id: \.self) { i in
                let line = lines[i]
                if let task = tasks[i] {
                    TaskRow(row: RowTask(note: note, item: task))
                } else if let match = line.firstMatch(of: #/!\[[^\]]*\]\((?:\.\.\/)*(assets\/image-[a-f0-9-]+\.png)\)/#) {
                    Attachment(path: String(match.1))
                } else if line.hasPrefix("# ") { Text(String(line.dropFirst(2))).font(.title.bold()) }
                else if line.hasPrefix("## ") { Text(String(line.dropFirst(3))).font(.title2.bold()) }
                else { Text((try? AttributedString(markdown: line)) ?? AttributedString(line)).textSelection(.enabled) }
            }
        }
    }
}

struct Attachment: View {
    @EnvironmentObject var space: Workspace
    var path: String
    @State private var image: UIImage?
    var body: some View {
        Group {
            if let image { Image(uiImage: image).resizable().scaledToFit() }
            else { Label("图片未下载或不可用", systemImage: "photo") }
        }.task(id: path) {
            if let data = try? await space.files?.image(path) { image = UIImage(data: data) }
        }
    }
}

struct Camera: UIViewControllerRepresentable {
    @Environment(\.dismiss) var dismiss
    let receive: (UIImage) -> Void
    class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let parent: Camera
        init(_ parent: Camera) { self.parent = parent }
        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { parent.dismiss() }
        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey:Any]) {
            if let photo = info[.originalImage] as? UIImage { parent.receive(photo) }
            else { parent.dismiss() }
        }
    }
    func makeCoordinator() -> Coordinator { Coordinator(self) }
    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = context.coordinator
        return picker
    }
    func updateUIViewController(_ controller: UIImagePickerController, context: Context) {}
}
