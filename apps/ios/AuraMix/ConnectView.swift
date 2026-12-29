import SwiftUI

struct ConnectView: View {
    let canCancel: Bool
    let onConnect: (String) -> Void
    let onCancel: () -> Void

    @State private var text: String
    @State private var invalid = false
    @FocusState private var fieldFocused: Bool

    private let accentStart = Color(red: 29 / 255, green: 185 / 255, blue: 84 / 255)
    private let accentEnd = Color(red: 16 / 255, green: 185 / 255, blue: 129 / 255)

    init(
        initialURL: String,
        canCancel: Bool,
        onCancel: @escaping () -> Void,
        onConnect: @escaping (String) -> Void
    ) {
        self.canCancel = canCancel
        self.onCancel = onCancel
        self.onConnect = onConnect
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

                    Text("Kết nối với máy tính đang chạy AuraMix")
                        .font(.system(size: 15, weight: .medium))
                        .foregroundStyle(Color(red: 0.78, green: 0.8, blue: 0.84))
                        .padding(.top, 6)

                    Text("Connect to the computer running AuraMix")
                        .font(.system(size: 12))
                        .foregroundStyle(Color(red: 0.55, green: 0.57, blue: 0.62))
                        .padding(.top, 2)

                    VStack(alignment: .leading, spacing: 8) {
                        Text("Địa chỉ máy chủ AuraMix")
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(Color(red: 0.72, green: 0.9, blue: 0.84))

                        TextField("https://192.168.1.10:3443", text: $text)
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
                    .padding(.top, 32)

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
                        Text("Địa chỉ chưa đúng. Ví dụ: https://192.168.1.10:3443")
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
                            icon: "desktopcomputer",
                            text: "Trên máy tính: mở AuraMix → nhấn biểu tượng Điện thoại → Sao chép địa chỉ."
                        )
                        hintRow(
                            icon: "wifi",
                            text: "Dán địa chỉ vào ô trên. Cả hai thiết bị cần dùng chung mạng Wi-Fi."
                        )
                        hintRow(
                            icon: "lock.shield",
                            text: "Ứng dụng tự tin cậy chứng chỉ HTTPS nội bộ do máy tính của bạn tự sinh."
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
