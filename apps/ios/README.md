# AuraMix for iPhone & iPad

Native iOS/iPadOS shell (SwiftUI + WKWebView) that opens the AuraMix web app served by the AuraMix host on the local network. It trusts the host's self-signed LAN HTTPS certificate automatically, so no Safari, certificate profile or browser warning is needed.

The `.ipa` is **unsigned** and built for sideloading with [Sideloadly](https://sideloadly.io) (or AltStore): users sign it with their own Apple ID.

## Layout

```text
apps/ios/
├── project.yml              # XcodeGen spec (Xcode project is generated on macOS)
├── scripts/build-ipa.sh     # xcodebuild + Payload zip -> AuraMix-iOS-<version>.ipa
└── AuraMix/
    ├── AuraMixApp.swift     # App entry, AVAudioSession playback category
    ├── RootView.swift       # Connect screen vs. web container switch
    ├── ServerStore.swift    # Saves/normalizes the AuraMix host URL
    ├── ConnectView.swift    # Server address entry screen
    ├── WebContainer.swift   # Loading + error overlay, JS bridge handler
    ├── WebView.swift        # WKWebView, self-signed TLS trust, popups
    ├── Info.plist
    └── Assets.xcassets      # App icon (1024) + launch background color
```

## Build locally (macOS only)

```bash
brew install xcodegen
bash apps/ios/scripts/build-ipa.sh 1.2.3
# -> apps/ios/build/AuraMix-iOS-1.2.3.ipa
```

GitHub Actions builds the same IPA on `macos-latest` and attaches it to the release (see `.github/workflows/release.yml` and `.github/workflows/ios-build.yml`).

## Web bridge

When running inside this app, the web UI can talk to the native shell through `window.webkit.messageHandlers.auramix.postMessage({ type: "changeServer" })` (the QR dialog uses it to show a "Đổi địa chỉ máy chủ" button).
