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

    static func normalize(_ raw: String) -> URL? {
        var text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return nil }
        if !text.contains("://") {
            text = "https://" + text
        }
        guard var components = URLComponents(string: text),
              let scheme = components.scheme?.lowercased(),
              scheme == "http" || scheme == "https",
              let host = components.host, !host.isEmpty,
              components.user == nil, components.password == nil else {
            return nil
        }
        components.scheme = scheme
        if components.path == "/" {
            components.path = ""
        }
        components.fragment = nil
        return components.url
    }
}
