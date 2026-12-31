import Foundation

final class ServerStore: ObservableObject {
    private static let storageKey = "auramix.serverURL"

    @Published private(set) var serverURL: URL?

    init() {
        if let raw = UserDefaults.standard.string(forKey: Self.storageKey) {
            serverURL = Self.normalize(raw)
        }
    }

    @discardableResult
    func save(_ raw: String) -> URL? {
        guard let url = Self.normalize(raw) else { return nil }
        UserDefaults.standard.set(url.absoluteString, forKey: Self.storageKey)
        serverURL = url
        return url
    }

    func clear() {
        UserDefaults.standard.removeObject(forKey: Self.storageKey)
        serverURL = nil
    }

    static func isLanHost(_ host: String) -> Bool {
        let h = host.lowercased()
        if h == "localhost" || h == "127.0.0.1" || h == "::1" { return true }
        if h.hasSuffix(".local") || h.hasSuffix(".lan") || h.hasSuffix(".home.arpa") { return true }
        let parts = h.split(separator: ".").compactMap { Int($0) }
        if parts.count == 4 {
            let a = parts[0], b = parts[1]
            return a == 10 || (a == 172 && b >= 16 && b <= 31) || (a == 192 && b == 168)
                || (a == 169 && b == 254) || (a == 100 && b >= 64 && b <= 127)
        }
        return !h.contains(".") && !h.contains(":")
    }

    static func normalize(_ raw: String) -> URL? {
        var text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return nil }
        // Plain http:// is the default: no HTTPS or certificate is ever required.
        if !text.contains("://") {
            text = "http://" + text
        }
        guard var components = URLComponents(string: text),
              let scheme = components.scheme?.lowercased(),
              scheme == "http" || scheme == "https",
              let host = components.host, !host.isEmpty,
              components.user == nil, components.password == nil else {
            return nil
        }
        components.scheme = scheme
        if components.port == nil, isLanHost(host) {
            components.port = scheme == "https" ? 3443 : 3001
        }
        if components.path == "/" {
            components.path = ""
        }
        components.fragment = nil
        return components.url
    }
}
