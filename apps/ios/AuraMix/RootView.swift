import SwiftUI

struct RootView: View {
    @StateObject private var store = ServerStore()
    @StateObject private var local = LocalServer()
    @State private var lanURL: URL?
    @State private var editingServer = false
    @State private var started = false

    private var activeURL: URL? {
        if let lanURL { return lanURL }
        return local.baseURL
    }

    var body: some View {
        ZStack {
            Color(red: 8 / 255, green: 8 / 255, blue: 10 / 255)
                .ignoresSafeArea()

            if editingServer {
                ConnectView(
                    initialURL: store.serverURL?.absoluteString ?? "",
                    canCancel: true,
                    onCancel: { editingServer = false },
                    onConnect: { raw in
                        if let url = store.save(raw) {
                            lanURL = url
                            editingServer = false
                        }
                    },
                    onUseStandalone: {
                        store.clear()
                        lanURL = nil
                        editingServer = false
                    }
                )
            } else if let url = activeURL {
                WebContainer(url: url, isStandalone: lanURL == nil, onEditServer: { editingServer = true })
                    .id(url.absoluteString)
                    .ignoresSafeArea()
            } else if let error = local.lastError {
                LocalStartErrorView(
                    message: error,
                    onRetry: {
                        local.start()
                    },
                    onChooseServer: { editingServer = true }
                )
            } else {
                ZStack {
                    Color(red: 8 / 255, green: 8 / 255, blue: 10 / 255)
                        .ignoresSafeArea()
                    ProgressView()
                        .progressViewStyle(.circular)
                        .tint(Color(red: 16 / 255, green: 185 / 255, blue: 129 / 255))
                        .scaleEffect(1.2)
                }
            }
        }
        .onAppear {
            if !started {
                started = true
                local.start()
            }
        }
    }
}

private struct LocalStartErrorView: View {
    let message: String
    let onRetry: () -> Void
    let onChooseServer: () -> Void

    var body: some View {
        VStack(spacing: 14) {
            Image(systemName: "exclamationmark.triangle.fill")
                .font(.system(size: 34, weight: .semibold))
                .foregroundStyle(Color(red: 0.97, green: 0.76, blue: 0.33))
            Text("Không khởi động được AuraMix trên thiết bị")
                .font(.system(size: 19, weight: .bold))
                .foregroundStyle(.white)
                .multilineTextAlignment(.center)
            Text("Ứng dụng cần mở máy chủ nội bộ để phát nhạc mà không cần máy tính. Hãy thử lại, hoặc kết nối với máy chủ AuraMix trên máy tính.")
                .font(.system(size: 13.5))
                .foregroundStyle(Color(red: 0.72, green: 0.74, blue: 0.78))
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
            Text(message)
                .font(.system(size: 11, design: .monospaced))
                .foregroundStyle(Color(red: 0.5, green: 0.52, blue: 0.56))
                .multilineTextAlignment(.center)
                .lineLimit(3)

            VStack(spacing: 10) {
                Button(action: onRetry) {
                    Text("Thử lại")
                        .font(.system(size: 15, weight: .bold))
                        .foregroundStyle(Color(red: 4 / 255, green: 20 / 255, blue: 12 / 255))
                        .frame(maxWidth: .infinity)
                        .frame(height: 46)
                        .background(
                            RoundedRectangle(cornerRadius: 13, style: .continuous)
                                .fill(Color(red: 16 / 255, green: 185 / 255, blue: 129 / 255))
                        )
                }
                Button(action: onChooseServer) {
                    Text("Kết nối máy chủ trên máy tính")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(Color(red: 0.86, green: 0.98, blue: 0.93))
                        .frame(maxWidth: .infinity)
                        .frame(height: 46)
                        .background(
                            RoundedRectangle(cornerRadius: 13, style: .continuous)
                                .fill(Color.white.opacity(0.08))
                        )
                }
            }
            .frame(maxWidth: 320)
            .padding(.top, 6)
        }
        .padding(26)
        .frame(maxWidth: 420)
        .background(
            RoundedRectangle(cornerRadius: 24, style: .continuous)
                .fill(Color(red: 22 / 255, green: 21 / 255, blue: 28 / 255))
        )
        .overlay(
            RoundedRectangle(cornerRadius: 24, style: .continuous)
                .stroke(Color.white.opacity(0.1), lineWidth: 1)
        )
        .padding(24)
    }
}
