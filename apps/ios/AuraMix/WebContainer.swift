import SwiftUI

struct WebContainer: View {
    let url: URL
    let isStandalone: Bool
    let onEditServer: () -> Void

    @State private var state: WebLoadState = .loading
    @State private var reloadToken = 0

    var body: some View {
        ZStack {
            Color(red: 8 / 255, green: 8 / 255, blue: 10 / 255)
                .ignoresSafeArea()

            WebView(url: url, standalone: isStandalone, reloadToken: reloadToken, state: $state, onMessage: handleMessage)
                .ignoresSafeArea()

            switch state {
            case .loaded:
                EmptyView()
            case .loading:
                ProgressView()
                    .progressViewStyle(.circular)
                    .tint(Color(red: 16 / 255, green: 185 / 255, blue: 129 / 255))
                    .scaleEffect(1.2)
            case .failed(let message):
                ErrorOverlay(
                    message: message,
                    isStandalone: isStandalone,
                    onRetry: {
                        state = .loading
                        reloadToken += 1
                    },
                    onEditServer: onEditServer
                )
            }
        }
    }

    private func handleMessage(_ type: String) {
        if type == "changeServer" {
            onEditServer()
        } else if type == "reload" || type == "webUpdateInstalled" {
            state = .loading
            reloadToken += 1
        }
    }
}

private struct ErrorOverlay: View {
    let message: String
    let isStandalone: Bool
    let onRetry: () -> Void
    let onEditServer: () -> Void

    var body: some View {
        ZStack {
            Color(red: 8 / 255, green: 8 / 255, blue: 10 / 255)
                .opacity(0.94)
                .ignoresSafeArea()

            VStack(spacing: 14) {
                Image(systemName: isStandalone ? "exclamationmark.triangle.fill" : "wifi.exclamationmark")
                    .font(.system(size: 34, weight: .semibold))
                    .foregroundStyle(Color(red: 0.97, green: 0.76, blue: 0.33))
                Text(isStandalone ? "Không mở được AuraMix trên thiết bị" : "Không kết nối được tới máy AuraMix")
                    .font(.system(size: 19, weight: .bold))
                    .foregroundStyle(.white)
                    .multilineTextAlignment(.center)
                Text(isStandalone
                    ? "Máy chủ nội bộ trên iPhone chưa phản hồi. Hãy thử lại, hoặc kết nối với máy chủ AuraMix trên máy tính."
                    : "Hãy chắc chắn máy tính đang mở AuraMix, cả hai thiết bị dùng chung một mạng Wi-Fi và địa chỉ máy chủ vẫn đúng.")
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
                    Button(action: onEditServer) {
                        Text(isStandalone ? "Chọn máy chủ / chế độ khác" : "Đổi địa chỉ máy chủ")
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
}
