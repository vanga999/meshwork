import SwiftUI
import PhotosUI
import ImageIO

struct ProfilePhoto: View {
    var name: String
    var bytes: Data?
    var size: CGFloat = 32

    var body: some View {
        ZStack {
            Circle().fill(MW.raised)
            if let bytes, let image = UIImage(data: bytes) {
                Image(uiImage: image).resizable().scaledToFill()
            } else if !name.isEmpty {
                Text(String(name.prefix(1)).uppercased()).font(.system(size: size * 0.46, weight: .semibold))
                    .foregroundStyle(MW.accent)
            } else {
                Image(systemName: "person.fill").font(.system(size: size * 0.47)).foregroundStyle(MW.muted)
            }
        }.frame(width: size, height: size).clipShape(Circle())
            .overlay(Circle().stroke(MW.line)).accessibilityHidden(true)
    }
}

struct ProfileButton: View {
    @EnvironmentObject var space: Workspace
    var expanded = false
    var body: some View {
        let identity = space.inventory.identity
        Button { space.dialog = .settings } label: {
            HStack(spacing: 10) {
                ProfilePhoto(name: identity?.nickname ?? "", bytes: identity?.avatar)
                if expanded {
                    Text(identity?.nickname ?? "个人设置").font(.subheadline.weight(.medium)).lineLimit(1)
                        .foregroundStyle(.white)
                }
            }.frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
        }.buttonStyle(.plain).accessibilityLabel((identity?.nickname ?? "") + " 个人设置")
    }
}

struct ProfileSection: View {
    @EnvironmentObject var space: Workspace
    var body: some View {
        let identity = space.inventory.identity
        Section {
            if space.files == nil {
                Text("选择文档库后可同步昵称和头像。").foregroundStyle(MW.muted)
            } else if space.inventory.profileUnavailable {
                Text("资料尚未下载或文件不可用，请检查文档库后刷新。")
                Button("刷新") { Task { await space.refresh() } }
            } else if let files = space.files {
                NavigationLink {
                    ProfileEditor(store: files, original: identity)
                } label: {
                    HStack(spacing: 14) {
                        ProfilePhoto(name: identity?.nickname ?? "", bytes: identity?.avatar, size: 50)
                        VStack(alignment: .leading, spacing: 5) {
                            Text(identity?.nickname ?? "设置昵称和头像").font(.headline).lineLimit(2)
                            Text(identity == nil ? "保存后通过文档库同步" : "编辑个人资料")
                                .font(.caption).foregroundStyle(MW.muted)
                        }
                    }.padding(.vertical, 5)
                }
            }
        } header: { Text("个人资料") }
    }
}

private struct ProfileEditor: View {
    @EnvironmentObject var space: Workspace
    @Environment(\.dismiss) private var dismiss
    let store: Files
    @State private var original: LibraryIdentity?
    @State private var name: String
    @State private var avatar: Data?
    @State private var selection: PhotosPickerItem?
    @State private var loading = false
    @State private var saving = false
    @State private var error = ""

    init(store: Files, original: LibraryIdentity?) {
        self.store = store
        _original = State(initialValue: original)
        _name = State(initialValue: original?.nickname ?? "")
        _avatar = State(initialValue: original?.avatar)
    }

    var body: some View {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        Form {
            Section {
                VStack(spacing: 14) {
                    ProfilePhoto(name: trimmed, bytes: avatar, size: 88)
                    PhotosPicker(selection: $selection, matching: .images) {
                        Text(loading ? "正在处理…" : avatar == nil ? "选择头像" : "更换头像")
                    }
                    if avatar != nil { Button("移除头像", role: .destructive) { avatar = nil } }
                }.frame(maxWidth: .infinity).padding(.vertical, 12).buttonStyle(.borderless)
                HStack {
                    TextField("昵称", text: $name).textContentType(.nickname)
                    Text("\(trimmed.utf16.count)/48").font(.caption)
                        .foregroundStyle(trimmed.utf16.count > 48 ? Color.red : MW.muted)
                }
            }.disabled(loading || saving)
            Section {
                Button(original == nil ? "保存到当前文档库" : "保存修改") {
                    saving = true
                    Task {
                        defer { saving = false }
                        do {
                            let value = try LibraryIdentity(name: trimmed, image: avatar)
                            try await space.saveIdentity(value, original: original, store: store)
                            dismiss()
                        } catch {
                            self.error = error.localizedDescription
                            await space.refresh()
                        }
                    }
                }.disabled(loading || saving || trimmed.isEmpty || trimmed.utf16.count > 48)
            } footer: {
                Text("昵称和头像将写入「\(store.root.lastPathComponent)」。各设备选择同一 iCloud Drive 文件夹即可同步。能访问这个文件夹的人也可以查看资料。")
            }
            if !error.isEmpty { Text(error).foregroundStyle(.red) }
        }.workspaceForm().navigationTitle("个人资料")
            .interactiveDismissDisabled(saving)
            .onChange(of: selection) { _, item in
                guard let item else { return }
                loading = true
                error = ""
                Task {
                    defer { loading = false; selection = nil }
                    do {
                        guard let data = try await item.loadTransferable(type: Data.self) else { throw Problem.message("无法读取图片。") }
                        avatar = try thumbnail(data)
                    } catch { self.error = error.localizedDescription }
                }
            }
    }

    func thumbnail(_ data: Data) throws -> Data {
        let options: [CFString:Any] = [kCGImageSourceCreateThumbnailFromImageAlways:true,
            kCGImageSourceCreateThumbnailWithTransform:true, kCGImageSourceThumbnailMaxPixelSize:1024]
        guard let source = CGImageSourceCreateWithData(data as CFData,nil),
              let image = CGImageSourceCreateThumbnailAtIndex(source,0,options as CFDictionary) else {
            throw Problem.message("无法读取图片。")
        }
        let side = CGFloat(min(image.width,image.height))
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.preferredRange = .standard
        let renderer = UIGraphicsImageRenderer(size: CGSize(width: 160, height: 160), format: format)
        return renderer.pngData { _ in
            let w = CGFloat(image.width) * 160 / side
            let h = CGFloat(image.height) * 160 / side
            UIImage(cgImage: image).draw(in: CGRect(x: (160-w)/2, y: (160-h)/2, width: w, height: h))
        }
    }
}
