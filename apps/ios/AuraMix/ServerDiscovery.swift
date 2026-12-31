import Combine
import Foundation

struct DiscoveredServer: Identifiable, Hashable {
    let id: String
    let name: String
    let url: URL
}

/// Finds AuraMix hosts announcing themselves via Bonjour (`_auramix._tcp`) on the local network.
final class ServerDiscovery: NSObject, ObservableObject, NetServiceBrowserDelegate, NetServiceDelegate {
    @Published private(set) var servers: [DiscoveredServer] = []

    private var browser: NetServiceBrowser?
    private var resolving: [NetService] = []
    private var resolved: Set<String> = []

    func start() {
        stop()
        let browser = NetServiceBrowser()
        browser.delegate = self
        browser.searchForServices(ofType: "_auramix._tcp.", inDomain: "local.")
        self.browser = browser
    }

    func stop() {
        browser?.stop()
        browser?.delegate = nil
        browser = nil
        resolving.forEach { $0.delegate = nil; $0.stop() }
        resolving.removeAll()
        resolved.removeAll()
        servers.removeAll()
    }

    func netServiceBrowser(_ browser: NetServiceBrowser, didFind service: NetService, moreComing: Bool) {
        guard service.port <= 0 || resolving.first(where: { $0.name == service.name }) == nil else { return }
        service.delegate = self
        resolving.append(service)
        service.resolve(withTimeout: 3)
    }

    func netServiceBrowser(_ browser: NetServiceBrowser, didRemove service: NetService, moreComing: Bool) {
        servers.removeAll { $0.name == service.name }
    }

    func netServiceDidResolveAddress(_ sender: NetService) {
        defer {
            sender.delegate = nil
            resolving.removeAll { $0 === sender }
            sender.stop()
        }
        guard let host = sender.hostName, sender.port > 0 else { return }
        let cleanHost = host.hasSuffix(".") ? String(host.dropLast()) : host
        let name = sender.name
        guard resolved.insert(name).inserted else { return }
        let hostPart = cleanHost.contains(":") ? "[\(cleanHost)]" : cleanHost
        guard let url = URL(string: "http://\(hostPart):\(sender.port)") else { return }
        let label = name.replacingOccurrences(of: "AuraMix", with: "").trimmingCharacters(in: .whitespaces)
        servers.append(DiscoveredServer(id: name, name: label.isEmpty ? name : label, url: url))
    }

    func netService(_ sender: NetService, didNotResolve errorDict: [String: NSNumber]) {
        sender.delegate = nil
        resolving.removeAll { $0 === sender }
        sender.stop()
    }
}
