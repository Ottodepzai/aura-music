import SwiftUI

struct ConnectView: View {
    let canCancel: Bool
    let onConnect: (String) -> Void
    let onCancel: () -> Void
    let onUseStandalone: () -> Void

    @State private var text: String
    @State private var invalid = false
    @State private var autoConnected = false
    @StateObject private var discovery = ServerDiscovery()
    @FocusState private var fieldFocused: Bool

    private let accentStart = Color(red: 29 / 255, green: 185 / 255, blue: 84 / 255)
    private let accentEnd = Color(red: 16 / 255, green: 185 / 255, blue: 129 / 255)

    init(
        initialURL: String,
        canCancel: Bool,
        onCancel: @escaping () -> Void,
        onConnect: @escaping (String) -> Void,
        onUseStandalone: @escaping () -> Void
    ) {
        self.canCancel = canCancel
        self.onCancel = onCancel
        self.onConnect = onConnect
        self.onUseStandalone = onUseStandalone
        self._text = State(initialValue: initialURL)
    }

    var body: some View {
        ZStack {
            LinearGradient(
                colors: [
                    Color(red: 8 / 255, green: 8 / 255, blue: 10 / 255),
                    Color(red: 6 / 255, green: 24 / 255, blue: 27 / 255),
                ],
                startPoint: .top,
                endPoint: .bottom
            )
            .ignoresSafeArea()

            ScrollView {
                VStack(spacing: 0) {
                    Spacer(minLength: 40)

                    logo

                    Text("AuraMix")
                        .font(.system(size: 34, weight: .heavy, design: .rounded))
                        .foregroundStyle(.white)
                        .padding(.top, 18)

                    Text("Kết nối với máy chủ AuraMix")
                        .font(.system(size: 15, weight: .medium))
                        .foregroundStyle(Color(red: 0.78, green: 0.8, blue: 0.84))
                        .padding(.top, 6)

                    Text("Connect to your AuraMix server")
                        .font(.system(size: 12))
                        .foregroundStyle(Color(red: 0.55, green: 0.57, blue: 0.62))
                        .padding(.top, 2)

                    Button {
                        fieldFocused = false
                        onUseStandalone()
                    } label: {
                        HStack(spacing: 12) {
                            Image(systemName: "iphone")
                                .font(.system(size: 18, weight: .semibold))
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Dùng AuraMix ngay trên iPhone")
                                    .font(.system(size: 15, weight: .bold))
                                Text("Chạy độc lập, không cần máy tính hay HTTPS")
                                    .font(.system(size: 11.5, weight: .medium))
                                    .opacity(0.78)
                            }
                            Spacer()
                            Image(systemName: "arrow.right.circle.fill")
                                .font(.system(size: 20))
                        }
                        .foregroundStyle(Color(red: 4 / 255, green: 20 / 255, blue: 12 / 255))
                        .padding(.horizontal, 16)
                        .frame(height: 62)
                        .background(
                            RoundedRectangle(cornerRadius: 16, style: .continuous)
                                .fill(
                                    LinearGradient(
                                        colors: [accentStart, accentEnd],
                                        startPoint: .leading,
                                        endPoint: .trailing
                                    )
                                )
                        )
                    }
                    .padding(.top, 26)

                    if !discovery.servers.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Tìm thấy trên mạng Wi-Fi")
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundStyle(Color(red: 0.72, green: 0.9, blue: 0.84))
                            ForEach(discovery.servers) { server in
                                Button {
                                    fieldFocused = false
                                    onConnect(server.url.absoluteString)
                                } label: {
                                    HStack(spacing: 10) {
                                        Image(systemName: "desktopcomputer")
                                            .font(.system(size: 14, weight: .semibold))
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text(server.name)
                                                .font(.system(size: 15, weight: .semibold))
                                            Text(server.url.absoluteString)
                                                .font(.system(size: 11, design: .monospaced))
                                                .foregroundStyle(Color(red: 0.62, green: 0.65, blue: 0.7))
                                        }
                                        Spacer()
                                        Image(systemName: "arrow.right.circle.fill")
                                            .font(.system(size: 20))
                                    }
                                    .foregroundStyle(.white)
                                    .padding(.horizontal, 14)
                                    .frame(height: 56)
                                    .background(
                                        RoundedRectangle(cornerRadius: 14, style: .continuous)
                                            .fill(Color.white.opacity(0.06))
                                    )
                                    .overlay(
                                        RoundedRectangle(cornerRadius: 14, style: .continuous)
                                            .stroke(Color.white.opacity(0.14), lineWidth: 1)
                                    )
                                }
                            }
                        }
                        .padding(.top, 26)
                    }

                    VStack(alignment: .leading, spacing: 8) {
                        Text("Địa chỉ máy chủ AuraMix")
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(Color(red: 0.72, green: 0.9, blue: 0.84))

                        TextField("192.168.1.10:3001", text: $text)
                            .keyboardType(.URL)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled(true)
                            .textContentType(.URL)
                            .submitLabel(.go)
                            .focused($fieldFocused)
                            .onSubmit(submit)
                            .font(.system(size: 16, weight: .medium, design: .monospaced))
                            .foregroundStyle(.white)
                            .tint(accentEnd)
                            .padding(.horizontal, 14)
                            .frame(height: 50)
                            .background(
                                RoundedRectangle(cornerRadius: 14, style: .continuous)
                                    .fill(Color.white.opacity(0.06))
                            )
                            .overlay(
                                RoundedRectangle(cornerRadius: 14, style: .continuous)
                                    .stroke(
                                        invalid
                                            ? Color(red: 0.97, green: 0.44, blue: 0.44)
                                            : Color.white.opacity(0.14),
                                        lineWidth: 1
                                    )
                            )
                            .onChange(of: text) { _ in
                                invalid = false
                            }
                    }
                    .padding(.top, 26)

                    Button(action: submit) {
                        Text("Kết nối")
                            .font(.system(size: 16, weight: .bold))
                            .foregroundStyle(Color(red: 4 / 255, green: 20 / 255, blue: 12 / 255))
                            .frame(maxWidth: .infinity)
                            .frame(height: 50)
                            .background(
                                RoundedRectangle(cornerRadius: 14, style: .continuous)
                                    .fill(
                                        LinearGradient(
                                            colors: [accentStart, accentEnd],
                                            startPoint: .leading,
                                            endPoint: .trailing
                                        )
                                    )
                            )
                    }
                    .disabled(trimmedText.isEmpty)
                    .opacity(trimmedText.isEmpty ? 0.45 : 1)
                    .padding(.top, 14)

                    if invalid {
                        Text("Địa chỉ chưa đúng. Ví dụ: 192.168.1.10:3001")
                            .font(.system(size: 12, weight: .medium))
                            .foregroundStyle(Color(red: 0.97, green: 0.5, blue: 0.5))
                            .multilineTextAlignment(.center)
                            .padding(.top, 10)
                    }

                    if canCancel {
                        Button("Quay lại", action: onCancel)
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(Color(red: 0.7, green: 0.72, blue: 0.76))
                            .padding(.top, 18)
                    }

                    VStack(alignment: .leading, spacing: 10) {
                        hintRow(
                            icon: "iphone",
                            text: "Chế độ độc lập: AuraMix tự gọi YouTube / YouTube Music từ iPhone, không cần máy tính và không cần HTTPS."
                        )
                        hintRow(
                            icon: "wifi",
                            text: "Không cần HTTPS. Chỉ cần nhập IP và cổng, ví dụ 192.168.1.10:3001 — ứng dụng tự thêm http://."
                        )
                        hintRow(
                            icon: "desktopcomputer",
                            text: "Máy chạy AuraMix trên cùng Wi-Fi sẽ tự hiện ở mục \"Tìm thấy trên mạng Wi-Fi\". Trên máy tính: nhấn biểu tượng Điện thoại để xem địa chỉ."
                        )
                        hintRow(
                            icon: "globe",
                            text: "Máy chủ đặt ở nơi khác (VPS, Render…)? Nhập địa chỉ http:// hoặc https:// của máy chủ đó."
                        )
                    }
                    .padding(16)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(
                        RoundedRectangle(cornerRadius: 18, style: .continuous)
                            .fill(Color.white.opacity(0.04))
                    )
                    .overlay(
                        RoundedRectangle(cornerRadius: 18, style: .continuous)
                            .stroke(Color.white.opacity(0.08), lineWidth: 1)
                    )
                    .padding(.top, 26)

                    Spacer(minLength: 28)
                }
                .padding(.horizontal, 24)
                .frame(maxWidth: 480)
                .frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .onAppear {
            if canCancel {
                // Editing an existing server: don't auto-jump to a discovered one.
                autoConnected = true
            }
            discovery.start()
        }
        .onDisappear {
            discovery.stop()
        }
        .onChange(of: discovery.servers) { servers in
            guard !autoConnected, trimmedText.isEmpty, let first = servers.first else { return }
            autoConnected = true
            text = first.url.absoluteString
            onConnect(first.url.absoluteString)
        }
    }

    private var trimmedText: String {
        text.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private var logo: some View {
        ZStack {
            Circle()
                .stroke(
                    LinearGradient(
                        colors: [
                            accentStart,
                            accentEnd,
                            Color(red: 99 / 255, green: 102 / 255, blue: 241 / 255),
                        ],
                        startPoint: .topLeading,
                        endPoint: .bottomTrailing
                    ),
                    lineWidth: 10
                )
                .frame(width: 96, height: 96)
            Image(systemName: "waveform")
                .font(.system(size: 38, weight: .semibold))
                .foregroundStyle(.white)
        }
        .accessibilityHidden(true)
    }

    private func hintRow(icon: String, text: String) -> some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: icon)
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(accentEnd)
                .frame(width: 20)
            Text(text)
                .font(.system(size: 12.5))
                .foregroundStyle(Color(red: 0.72, green: 0.74, blue: 0.78))
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func submit() {
        guard ServerStore.normalize(trimmedText) != nil else {
            invalid = true
            return
        }
        fieldFocused = false
        onConnect(trimmedText)
    }
}
