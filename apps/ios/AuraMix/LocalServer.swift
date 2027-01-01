import Combine
import Foundation
import Network

/// Loopback HTTP server that lets the bundled web app run fully on-device:
/// static `WebDist` files, InnerTube/googlevideo audio proxying, cover-image proxying
/// and attachment downloads. No laptop server or HTTPS is ever required.
final class LocalServer: ObservableObject {
    static let preferredPorts: [UInt16] = [38471, 38472, 38473, 38474]

    @Published private(set) var port: UInt16?
    @Published private(set) var lastError: String?

    var baseURL: URL? {
        guard let port else { return nil }
        return URL(string: "http://127.0.0.1:\(port)/")
    }

    private let queue = DispatchQueue(label: "com.ottodepzai.auramix.localserver", qos: .userInitiated)
    private let upstream: URLSession
    private let coverCache = NSCache<NSString, CoverPayload>()
    private var listener: NWListener?
    // Touch only on `queue`.
    private var audioCache: [String: ResolvedAudio] = [:]
    private var visitorData: String?

    init() {
        let config = URLSessionConfiguration.ephemeral
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.urlCache = nil
        // Keep the short-lived YouTube cookies (VISITOR_INFO1_LIVE, YSC, ...) in memory so
        // InnerTube player calls look like a normal app session and avoid bot checks.
        config.httpShouldSetCookies = true
        config.httpCookieAcceptPolicy = .always
        config.timeoutIntervalForRequest = 20
        config.timeoutIntervalForResource = 60
        config.httpMaximumConnectionsPerHost = 6
        upstream = URLSession(configuration: config)
        coverCache.countLimit = 240
        coverCache.totalCostLimit = 64 * 1024 * 1024
    }

    // MARK: - Lifecycle

    func start() {
        queue.async { [weak self] in
            self?.openListener(ports: LocalServer.preferredPorts)
        }
    }

    func stop() {
        queue.async { [weak self] in
            self?.listener?.cancel()
            self?.listener = nil
            DispatchQueue.main.async { [weak self] in
                self?.port = nil
            }
        }
    }

    private func openListener(ports: [UInt16]) {
        listener?.cancel()
        listener = nil
        guard let candidate = ports.first, let nwPort = NWEndpoint.Port(rawValue: candidate) else {
            openListenerOnEphemeralPort()
            return
        }
        let remaining = Array(ports.dropFirst())
        let params = NWParameters.tcp
        params.allowLocalEndpointReuse = true
        // Không gán requiredLocalEndpoint cứng: iOS đôi khi từ chối bind cổng cố định
        // (NWError 22 / EINVAL). Lắng nghe trên tất cả interface, web app chỉ kết nối
        // từ chính thiết bị qua 127.0.0.1 nên vẫn an toàn.
        let newListener: NWListener
        do {
            newListener = try NWListener(using: params, on: nwPort)
        } catch {
            if remaining.isEmpty {
                openListenerOnEphemeralPort()
            } else {
                openListener(ports: remaining)
            }
            return
        }
        listener = newListener
        newListener.newConnectionHandler = { [weak self] connection in
            self?.accept(connection)
        }
        newListener.stateUpdateHandler = { [weak self, weak newListener] state in
            guard let self, let newListener, self.listener === newListener else { return }
            switch state {
            case .ready:
                let actualPort = newListener.port?.rawValue ?? candidate
                DispatchQueue.main.async { [weak self] in
                    self?.port = actualPort
                    self?.lastError = nil
                }
            case .failed, .waiting:
                newListener.cancel()
                self.listener = nil
                if remaining.isEmpty {
                    openListenerOnEphemeralPort()
                } else {
                    openListener(ports: remaining)
                }
            default:
                break
            }
        }
        newListener.start(queue: queue)
    }

    private func openListenerOnEphemeralPort() {
        listener?.cancel()
        listener = nil
        let params = NWParameters.tcp
        params.allowLocalEndpointReuse = true
        let newListener: NWListener
        do {
            // Không chỉ định cổng → iOS tự cấp cổng ephemeral khả dụng, tránh EINVAL.
            newListener = try NWListener(using: params)
        } catch {
            publishError(error.localizedDescription)
            return
        }
        listener = newListener
        newListener.newConnectionHandler = { [weak self] connection in
            self?.accept(connection)
        }
        newListener.stateUpdateHandler = { [weak self, weak newListener] state in
            guard let self, let newListener, self.listener === newListener else { return }
            switch state {
            case .ready:
                let actualPort = newListener.port?.rawValue ?? 0
                DispatchQueue.main.async { [weak self] in
                    self?.port = actualPort
                    self?.lastError = nil
                }
            case .failed, .waiting:
                newListener.cancel()
                self.listener = nil
                self.publishError("Không thể mở máy chủ nội bộ trên thiết bị.")
            default:
                break
            }
        }
        newListener.start(queue: queue)
    }

    private func publishError(_ message: String) {
        queue.async { [weak self] in
            DispatchQueue.main.async {
                self?.lastError = message
                self?.port = nil
            }
        }
    }

    private static func locateWebRoot() -> URL? {
        if let url = Bundle.main.url(forResource: "WebDist", withExtension: nil) {
            return url
        }
        if let resources = Bundle.main.resourceURL {
            let candidate = resources.appendingPathComponent("WebDist", isDirectory: true)
            if FileManager.default.fileExists(atPath: candidate.appendingPathComponent("index.html").path) {
                return candidate
            }
        }
        return nil
    }

    // MARK: - Web bundle versioning (in-app OTA)

    /// Directory where an in-app downloaded web bundle (`AuraMix-WebDist-*.zip`) is unpacked.
    static var updatedWebRoot: URL? {
        guard let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first else {
            return nil
        }
        return support.appendingPathComponent("AuraMix", isDirectory: true).appendingPathComponent("WebDist", isDirectory: true)
    }

    static var bundledVersion: String {
        (Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String) ?? "0"
    }

    static var webRootIsUpdated: Bool {
        guard let root = updatedWebRoot else { return false }
        return FileManager.default.fileExists(atPath: root.appendingPathComponent("index.html").path)
    }

    /// Version of the active web bundle: the downloaded one if present, otherwise the shell version.
    static var activeWebVersion: String {
        if let root = updatedWebRoot, webRootIsUpdated {
            let versionFile = root.appendingPathComponent("web-version.txt")
            if let raw = try? String(contentsOf: versionFile, encoding: .utf8) {
                let version = raw.trimmingCharacters(in: .whitespacesAndNewlines)
                if !version.isEmpty { return version }
            }
        }
        return bundledVersion
    }

    /// Prefer an installed web update over the bundle baked into the IPA.
    static func currentWebRoot() -> URL? {
        if let updated = updatedWebRoot, webRootIsUpdated {
            return updated
        }
        return locateWebRoot()
    }

    // MARK: - Connection handling

    private func accept(_ connection: NWConnection) {
        connection.start(queue: queue)
        readRequest(on: connection, buffer: Data())
    }

    private func readRequest(on connection: NWConnection, buffer: Data) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 128 * 1024) { [weak self] data, _, isComplete, error in
            guard let self else {
                connection.cancel()
                return
            }
            if error != nil {
                connection.cancel()
                return
            }
            var accumulated = buffer
            if let data { accumulated.append(data) }
            if let request = LocalServer.parseRequest(accumulated) {
                self.dispatch(request, on: connection)
                return
            }
            if isComplete || accumulated.count > 512 * 1024 {
                connection.cancel()
                return
            }
            self.readRequest(on: connection, buffer: accumulated)
        }
    }

    private struct ParsedRequest {
        let method: String
        let path: String
        let query: [String: String]
        let headers: [String: String]
        let body: Data

        func header(_ name: String) -> String? {
            headers[name.lowercased()]
        }
    }

    private static let headerTerminator = Data([13, 10, 13, 10])

    private static func parseRequest(_ data: Data) -> ParsedRequest? {
        guard let terminator = data.range(of: headerTerminator) else { return nil }
        guard let head = String(data: data.subdata(in: 0..<terminator.lowerBound), encoding: .utf8) else { return nil }
        let lines = head.components(separatedBy: "\r\n")
        guard let requestLine = lines.first else { return nil }
        let parts = requestLine.split(separator: " ", omittingEmptySubsequences: true)
        guard parts.count >= 2 else { return nil }
        let method = String(parts[0]).uppercased()
        let target = String(parts[1])
        var headers: [String: String] = [:]
        for line in lines.dropFirst() {
            guard let colon = line.firstIndex(of: ":") else { continue }
            let key = line[..<colon].trimmingCharacters(in: .whitespaces).lowercased()
            let value = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
            if headers[key] == nil { headers[key] = value }
        }
        let contentLength = Int(headers["content-length"] ?? "") ?? 0
        let bodyStart = terminator.upperBound
        if data.count - bodyStart < contentLength { return nil }
        let body = contentLength > 0 ? data.subdata(in: bodyStart..<(bodyStart + contentLength)) : Data()

        var rawPath = target
        var queryString = ""
        if let qIndex = target.firstIndex(of: "?") {
            rawPath = String(target[..<qIndex])
            queryString = String(target[target.index(after: qIndex)...])
        }
        if let fIndex = rawPath.firstIndex(of: "#") {
            rawPath = String(rawPath[..<fIndex])
        }
        var query: [String: String] = [:]
        for pair in queryString.split(separator: "&", omittingEmptySubsequences: true) {
            let kv = pair.split(separator: "=", maxSplits: 1, omittingEmptySubsequences: false)
            let rawKey = kv.first.map(String.init) ?? ""
            let rawValue = kv.count > 1 ? String(kv[1]) : ""
            let key = decodeQuery(rawKey)
            if !key.isEmpty { query[key] = decodeQuery(rawValue) }
        }
        let path = rawPath.removingPercentEncoding ?? rawPath
        return ParsedRequest(method: method, path: path, query: query, headers: headers, body: body)
    }

    private static func decodeQuery(_ text: String) -> String {
        let spaced = text.replacingOccurrences(of: "+", with: " ")
        return spaced.removingPercentEncoding ?? spaced
    }

    private func dispatch(_ request: ParsedRequest, on connection: NWConnection) {
        let path = request.path
        if path == "/api/health" {
            sendJSON(connection, status: 200, payload: [
                "ok": true,
                "service": "AuraMix iOS Standalone",
                "isDesktop": false,
                "shellVersion": LocalServer.bundledVersion,
                "webVersion": LocalServer.activeWebVersion,
                "webRootIsUpdated": LocalServer.webRootIsUpdated,
                "timestamp": Int(Date().timeIntervalSince1970 * 1000),
            ])
            return
        }
        if path == "/api" || path.hasPrefix("/api/") {
            routeAPI(request, on: connection)
            return
        }
        if request.method != "GET" && request.method != "HEAD" {
            sendJSON(connection, status: 405, payload: ["error": "Method not allowed"])
            return
        }
        serveStatic(path: path, on: connection, headOnly: request.method == "HEAD")
    }

    // MARK: - Response helpers

    private func sendResponse(
        _ connection: NWConnection,
        status: Int,
        headers: [String: String],
        body: Data,
        headOnly: Bool = false
    ) {
        var merged = headers
        merged["Content-Length"] = String(body.count)
        merged["Connection"] = "close"
        if merged["Access-Control-Allow-Origin"] == nil {
            merged["Access-Control-Allow-Origin"] = "*"
        }
        var lines = ["HTTP/1.1 \(status) \(LocalServer.reasonPhrase(status))"]
        for (key, value) in merged {
            lines.append("\(key): \(value)")
        }
        var payload = Data((lines.joined(separator: "\r\n") + "\r\n\r\n").utf8)
        if !headOnly { payload.append(body) }
        connection.send(content: payload, contentContext: .defaultMessage, isComplete: true, completion: .contentProcessed { _ in
            connection.cancel()
        })
    }

    private func sendJSON(_ connection: NWConnection, status: Int, payload: Any) {
        let data = (try? JSONSerialization.data(withJSONObject: payload)) ?? Data("{}".utf8)
        sendResponse(connection, status: status, headers: [
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
        ], body: data)
    }

    static func reasonPhrase(_ status: Int) -> String {
        switch status {
        case 200: return "OK"
        case 206: return "Partial Content"
        case 400: return "Bad Request"
        case 403: return "Forbidden"
        case 404: return "Not Found"
        case 405: return "Method Not Allowed"
        case 416: return "Range Not Satisfiable"
        case 500: return "Internal Server Error"
        case 502: return "Bad Gateway"
        case 503: return "Service Unavailable"
        default: return "OK"
        }
    }

    // MARK: - API routing

    private func routeAPI(_ request: ParsedRequest, on connection: NWConnection) {
        let path = request.path
        if path == "/api/cover" {
            handleCover(query: request.query, on: connection)
            return
        }
        if path == "/api/cover/artwork" {
            let svg = LocalServer.buildFallbackSvg(
                title: request.query["title"] ?? "AuraMix",
                artist: request.query["artist"] ?? "Aether Studio",
                c0: request.query["c0"] ?? "#6D5BFF",
                c1: request.query["c1"] ?? "#080B18",
                c2: request.query["c2"] ?? "#38BDF8"
            )
            sendResponse(connection, status: 200, headers: [
                "Content-Type": "image/svg+xml; charset=utf-8",
                "Cache-Control": "public, max-age=86400",
            ], body: Data(svg.utf8))
            return
        }
        if path.hasPrefix("/api/tiktok/download-") {
            sendJSON(connection, status: 502, payload: ["error": "TikTok chưa hỗ trợ trong chế độ độc lập trên iPhone."])
            return
        }
        if path == "/api/stream/prefetch" {
            guard request.method == "POST" else {
                sendJSON(connection, status: 405, payload: ["error": "Method not allowed"])
                return
            }
            handleStreamPrefetch(body: request.body, on: connection)
            return
        }
        let streamPrefix = "/api/stream/"
        if path.hasPrefix(streamPrefix) {
            let key = String(path.dropFirst(streamPrefix.count))
            guard request.method == "GET", !key.isEmpty else {
                sendJSON(connection, status: key.isEmpty ? 404 : 405, payload: ["error": key.isEmpty ? "Not found" : "Method not allowed"])
                return
            }
            handleStream(key: key, request: request, on: connection)
            return
        }
        let downloadPrefix = "/api/download/"
        if path.hasPrefix(downloadPrefix) {
            let key = String(path.dropFirst(downloadPrefix.count))
            guard request.method == "GET", !key.isEmpty else {
                sendJSON(connection, status: key.isEmpty ? 404 : 405, payload: ["error": key.isEmpty ? "Not found" : "Method not allowed"])
                return
            }
            handleDownload(key: key, request: request, on: connection)
            return
        }
        sendJSON(connection, status: 404, payload: ["error": "Not found"])
    }

    // MARK: - Static web bundle

    private static let mimeTypes: [String: String] = [
        "html": "text/html; charset=utf-8",
        "js": "text/javascript; charset=utf-8",
        "mjs": "text/javascript; charset=utf-8",
        "css": "text/css; charset=utf-8",
        "json": "application/json; charset=utf-8",
        "map": "application/json; charset=utf-8",
        "webmanifest": "application/manifest+json; charset=utf-8",
        "svg": "image/svg+xml; charset=utf-8",
        "png": "image/png",
        "jpg": "image/jpeg",
        "jpeg": "image/jpeg",
        "webp": "image/webp",
        "gif": "image/gif",
        "ico": "image/x-icon",
        "woff": "font/woff",
        "woff2": "font/woff2",
        "ttf": "font/ttf",
        "otf": "font/otf",
        "txt": "text/plain; charset=utf-8",
        "xml": "application/xml; charset=utf-8",
        "wasm": "application/wasm",
        "mp3": "audio/mpeg",
        "wav": "audio/wav",
        "mp4": "video/mp4",
    ]

    private func serveStatic(path: String, on connection: NWConnection, headOnly: Bool) {
        guard let webRoot = LocalServer.currentWebRoot() else {
            sendResponse(connection, status: 503, headers: ["Content-Type": "text/plain; charset=utf-8"], body: Data("Web bundle missing".utf8))
            return
        }
        let rootPath = webRoot.standardizedFileURL.path
        var relative = path
        while relative.hasPrefix("/") { relative.removeFirst() }
        if relative.isEmpty { relative = "index.html" }
        if relative.split(separator: "/").contains("..") {
            sendResponse(connection, status: 404, headers: ["Content-Type": "text/plain; charset=utf-8"], body: Data("Not found".utf8))
            return
        }
        var fileURL = webRoot.appendingPathComponent(relative)
        var isDirectory: ObjCBool = false
        if FileManager.default.fileExists(atPath: fileURL.path, isDirectory: &isDirectory) {
            if isDirectory.boolValue {
                fileURL = fileURL.appendingPathComponent("index.html")
            }
        } else if relative.contains(".") && !relative.hasSuffix(".html") {
            sendResponse(connection, status: 404, headers: ["Content-Type": "text/plain; charset=utf-8"], body: Data("Not found".utf8))
            return
        } else {
            fileURL = webRoot.appendingPathComponent("index.html")
        }
        guard fileURL.standardizedFileURL.path.hasPrefix(rootPath),
              let data = try? Data(contentsOf: fileURL) else {
            sendResponse(connection, status: 404, headers: ["Content-Type": "text/plain; charset=utf-8"], body: Data("Not found".utf8))
            return
        }
        let ext = fileURL.pathExtension.lowercased()
        let mime = LocalServer.mimeTypes[ext] ?? "application/octet-stream"
        let cacheControl = relative.hasPrefix("assets/") ? "public, max-age=31536000, immutable" : "no-cache"
        sendResponse(connection, status: 200, headers: ["Content-Type": mime, "Cache-Control": cacheControl], body: data, headOnly: headOnly)
    }

    // MARK: - Cover proxy

    private final class CoverPayload: NSObject {
        let data: Data
        let contentType: String

        init(data: Data, contentType: String) {
            self.data = data
            self.contentType = contentType
        }
    }

    static func upgradeArtworkURL(_ raw: String) -> String {
        var out = raw.replacingOccurrences(of: "100x100bb", with: "600x600bb")
        if let regex = try? NSRegularExpression(pattern: "=w\\d+-h\\d+[^&]*") {
            let range = NSRange(out.startIndex..<out.endIndex, in: out)
            out = regex.stringByReplacingMatches(in: out, options: [], range: range, withTemplate: "=w544-h544-l90-rj")
        }
        return out
    }

    static func escapeXml(_ input: String) -> String {
        input
            .replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;")
            .replacingOccurrences(of: "\"", with: "&quot;")
            .replacingOccurrences(of: "'", with: "&apos;")
    }

    static func buildFallbackSvg(title: String, artist: String, c0: String, c1: String, c2: String) -> String {
        let safeTitle = escapeXml(String(title.prefix(28)))
        let safeArtist = escapeXml(String(artist.prefix(32)))
        let es = escapeXml(c0)
        let em = escapeXml(c1)
        let el = escapeXml(c2)
        return """
        <svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
          <defs>
            <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="\(es)"/>
              <stop offset="52%" stop-color="\(em)"/>
              <stop offset="100%" stop-color="\(el)"/>
            </linearGradient>
            <radialGradient id="glow" cx="72%" cy="28%" r="60%">
              <stop offset="0%" stop-color="\(el)" stop-opacity="0.65"/>
              <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
            </radialGradient>
          </defs>
          <rect width="512" height="512" fill="url(#bg)"/>
          <rect width="512" height="512" fill="url(#glow)"/>
          <circle cx="256" cy="224" r="126" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="2"/>
          <circle cx="256" cy="224" r="92" fill="none" stroke="rgba(255,255,255,0.10)" stroke-width="1.5"/>
          <circle cx="256" cy="224" r="46" fill="rgba(0,0,0,0.38)" stroke="rgba(255,255,255,0.25)" stroke-width="2"/>
          <circle cx="256" cy="224" r="10" fill="#ffffff" fill-opacity="0.85"/>
          <text x="36" y="428" fill="#ffffff" font-family="Syne, Outfit, system-ui, sans-serif" font-weight="800" font-size="28" letter-spacing="-0.5">\(safeTitle)</text>
          <text x="36" y="464" fill="rgba(255,255,255,0.76)" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-weight="500" font-size="18">\(safeArtist)</text>
        </svg>
        """
    }

    private static func buildSquareCroppedSvg(bytes: Data, mimeType: String) -> Data {
        let b64 = bytes.base64EncodedString()
        let lower = mimeType.lowercased()
        let safeMime = lower.contains("webp") ? "image/webp" : lower.contains("png") ? "image/png" : "image/jpeg"
        // 480x360 hqdefault has active 16:9 content in 480x270 (45px black bars top/bottom).
        // Scaling 270px -> 512px => full image 910x683 centered at (256, 256) => (-199, -85.5).
        let svg = "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"512\" height=\"512\" viewBox=\"0 0 512 512\">\n  <image href=\"data:\(safeMime);base64,\(b64)\" x=\"-199\" y=\"-86\" width=\"910\" height=\"684\" preserveAspectRatio=\"none\"/>\n</svg>"
        return Data(svg.utf8)
    }

    private func sendCoverFallback(_ connection: NWConnection) {
        let svg = LocalServer.buildFallbackSvg(title: "AuraMix", artist: "Album Cover", c0: "#6D5BFF", c1: "#080B18", c2: "#38BDF8")
        sendResponse(connection, status: 200, headers: ["Content-Type": "image/svg+xml; charset=utf-8"], body: Data(svg.utf8))
    }

    private func handleCover(query: [String: String], on connection: NWConnection) {
        let rawParam = query["url"] ?? ""
        let lower = rawParam.lowercased()
        guard lower.hasPrefix("http://") || lower.hasPrefix("https://") else {
            let svg = LocalServer.buildFallbackSvg(title: "AuraMix", artist: "Aetherial Audio", c0: "#6D5BFF", c1: "#080B18", c2: "#38BDF8")
            sendResponse(connection, status: 200, headers: ["Content-Type": "image/svg+xml; charset=utf-8"], body: Data(svg.utf8))
            return
        }
        let upgraded = LocalServer.upgradeArtworkURL(rawParam)
        let isYoutubeFrame = upgraded.range(of: "ytimg\\.com|img\\.youtube\\.com", options: [.regularExpression, .caseInsensitive]) != nil
        let forceSquare = query["square"] == "1"
        let shouldCrop = forceSquare && isYoutubeFrame
        let cacheKey = "\(upgraded)::sq=\(shouldCrop ? 1 : 0)" as NSString
        if let cached = coverCache.object(forKey: cacheKey) {
            sendResponse(connection, status: 200, headers: [
                "Content-Type": cached.contentType,
                "Cache-Control": "public, max-age=86400",
            ], body: cached.data)
            return
        }
        guard let url = URL(string: upgraded) else {
            sendCoverFallback(connection)
            return
        }
        var request = URLRequest(url: url)
        request.timeoutInterval = 6
        request.setValue("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36", forHTTPHeaderField: "User-Agent")
        request.setValue("image/avif,image/webp,image/apng,image/*,*/*;q=0.8", forHTTPHeaderField: "Accept")
        upstream.dataTask(with: request) { [weak self] data, response, _ in
            guard let self else {
                connection.cancel()
                return
            }
            let http = response as? HTTPURLResponse
            let status = http?.statusCode ?? 0
            let upstreamType = http?.value(forHTTPHeaderField: "Content-Type") ?? "image/jpeg"
            if let data, !data.isEmpty, status >= 200, status < 300, !upstreamType.lowercased().contains("text/html") {
                let outData = shouldCrop ? LocalServer.buildSquareCroppedSvg(bytes: data, mimeType: upstreamType) : data
                let outType = shouldCrop ? "image/svg+xml; charset=utf-8" : upstreamType
                let payload = CoverPayload(data: outData, contentType: outType)
                self.coverCache.setObject(payload, forKey: cacheKey, cost: outData.count)
                self.sendResponse(connection, status: 200, headers: [
                    "Content-Type": outType,
                    "Cache-Control": "public, max-age=86400",
                ], body: outData)
            } else {
                self.sendCoverFallback(connection)
            }
        }.resume()
    }

    // MARK: - InnerTube audio resolution

    fileprivate struct ResolvedAudio {
        let url: URL
        let mimeType: String
        let userAgent: String
        let extractor: String
        let contentLength: Int?
        let expiresAt: TimeInterval
    }

    private struct AudioClientSpec {
        let label: String
        let client: [String: Any]
        let userAgent: String
        let clientNameHeader: String
        let clientVersion: String
    }

    private static let audioClients: [AudioClientSpec] = [
        AudioClientSpec(
            label: "youtubei-ios",
            client: [
                "clientName": "IOS",
                "clientVersion": "20.10.4",
                "deviceMake": "Apple",
                "deviceModel": "iPhone16,2",
                "osName": "iPhone",
                "osVersion": "18.3.2.0",
                "hl": "vi",
                "gl": "VN",
                "utcOffsetMinutes": 420,
            ],
            userAgent: "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)",
            clientNameHeader: "5",
            clientVersion: "20.10.4"
        ),
        AudioClientSpec(
            label: "youtubei-vr",
            client: [
                "clientName": "ANDROID_VR",
                "clientVersion": "1.62.27",
                "deviceMake": "Oculus",
                "deviceModel": "Quest 3",
                "androidSdkVersion": 32,
                "osName": "Android",
                "osVersion": "12",
                "hl": "vi",
                "gl": "VN",
                "utcOffsetMinutes": 420,
            ],
            userAgent: "com.google.android.apps.youtube.vr.oculus/1.62.27 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
            clientNameHeader: "28",
            clientVersion: "1.62.27"
        ),
        AudioClientSpec(
            label: "youtubei-ios-alt",
            client: [
                "clientName": "IOS",
                "clientVersion": "21.03.1",
                "deviceMake": "Apple",
                "deviceModel": "iPhone16,2",
                "osName": "iPhone",
                "osVersion": "18.5.0.22F76",
                "hl": "vi",
                "gl": "VN",
                "utcOffsetMinutes": 420,
            ],
            userAgent: "com.google.ios.youtube/21.03.1 (iPhone16,2; U; CPU iOS 18_5_0 like Mac OS X;)",
            clientNameHeader: "5",
            clientVersion: "21.03.1"
        ),
        AudioClientSpec(
            label: "youtubei-tv",
            client: [
                "clientName": "TVHTML5",
                "clientVersion": "7.20250101.10.00",
                "hl": "vi",
                "gl": "VN",
                "utcOffsetMinutes": 420,
            ],
            userAgent: "Mozilla/5.0 (ChromiumStylePlatform) Cobalt/Version",
            clientNameHeader: "7",
            clientVersion: "7.20250101.10.00"
        ),
    ]

    private static let videoIdCharacters = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-")

    static func isValidVideoId(_ value: String) -> Bool {
        value.count == 11 && value.unicodeScalars.allSatisfy { videoIdCharacters.contains($0) }
    }

    private static let videoIdRegex = try? NSRegularExpression(pattern: "\"videoId\":\"([A-Za-z0-9_-]{11})\"")

    /// Resolves a bare 11-char YouTube id, or an ordered candidate list from YouTube Music search.
    private func resolveVideoIds(
        rawId: String,
        title: String,
        artist: String,
        completion: @escaping ([String], Bool) -> Void
    ) {
        var stripped = rawId
        if stripped.hasPrefix("sp:") {
            stripped = ""
        } else {
            for prefix in ["ytm:", "yt:", "tiktok:"] where stripped.hasPrefix(prefix) {
                stripped = String(stripped.dropFirst(prefix.count))
                break
            }
        }
        if LocalServer.isValidVideoId(stripped) {
            completion([stripped], false)
            return
        }
        let combined = [title, artist].filter { !$0.isEmpty }.joined(separator: " ")
        let query = combined.isEmpty ? rawId : combined
        searchYouTubeMusicVideoIds(query: query) { [weak self] ids in
            if !ids.isEmpty {
                completion(ids, true)
                return
            }
            self?.searchYouTubeVideoIds(query: query) { fallback in
                completion(fallback, true)
            }
        }
    }

    private func searchYouTubeMusicVideoIds(query: String, completion: @escaping ([String]) -> Void) {
        fetchVideoIdList(
            host: "music.youtube.com",
            client: [
                "clientName": "WEB_REMIX",
                "clientVersion": "1.20250101.01.00",
                "hl": "vi",
                "gl": "VN",
            ],
            query: query,
            completion: completion
        )
    }

    private func searchYouTubeVideoIds(query: String, completion: @escaping ([String]) -> Void) {
        fetchVideoIdList(
            host: "www.youtube.com",
            client: [
                "clientName": "WEB",
                "clientVersion": "2.20250101.01.00",
                "hl": "vi",
                "gl": "VN",
            ],
            query: query,
            completion: completion
        )
    }

    private func fetchVideoIdList(
        host: String,
        client: [String: Any],
        query: String,
        completion: @escaping ([String]) -> Void
    ) {
        guard let url = URL(string: "https://\(host)/youtubei/v1/search?prettyPrint=false") else {
            completion([])
            return
        }
        let body: [String: Any] = [
            "context": ["client": client],
            "query": query,
        ]
        guard let bodyData = try? JSONSerialization.data(withJSONObject: body) else {
            completion([])
            return
        }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.httpBody = bodyData
        request.timeoutInterval = 15
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", forHTTPHeaderField: "User-Agent")
        request.setValue("vi-VN,vi;q=0.9", forHTTPHeaderField: "Accept-Language")
        request.setValue("2", forHTTPHeaderField: "X-Goog-Api-Format-Version")
        upstream.dataTask(with: request) { data, _, _ in
            guard let data,
                  let text = String(data: data, encoding: .utf8),
                  let regex = LocalServer.videoIdRegex else {
                completion([])
                return
            }
            var seen = Set<String>()
            var ids: [String] = []
            let range = NSRange(text.startIndex..<text.endIndex, in: text)
            regex.enumerateMatches(in: text, options: [], range: range) { match, _, stop in
                guard let match, match.numberOfRanges > 1, let matchRange = Range(match.range(at: 1), in: text) else {
                    return
                }
                let id = String(text[matchRange])
                if seen.insert(id).inserted {
                    ids.append(id)
                }
                if ids.count >= 8 {
                    stop.pointee = true
                }
            }
            completion(ids)
        }.resume()
    }

    /// Fetches a fresh visitor id + in-memory cookies so player calls pass YouTube's bot checks.
    private func ensureVisitorData(forceRefresh: Bool, completion: @escaping (String?) -> Void) {
        queue.async { [weak self] in
            guard let self else {
                completion(nil)
                return
            }
            if !forceRefresh, let cached = self.visitorData, !cached.isEmpty {
                completion(cached)
                return
            }
            self.fetchVisitorData { [weak self] value in
                if let value, !value.isEmpty, let self {
                    self.queue.async { self.visitorData = value }
                }
                completion(value)
            }
        }
    }

    private func fetchVisitorData(_ completion: @escaping (String?) -> Void) {
        let webUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
        let warmRequest: URLRequest? = URL(string: "https://www.youtube.com/sw.js_data").map { url in
            var request = URLRequest(url: url)
            request.httpMethod = "GET"
            request.timeoutInterval = 10
            request.setValue(webUA, forHTTPHeaderField: "User-Agent")
            request.setValue("vi-VN,vi;q=0.9,en;q=0.8", forHTTPHeaderField: "Accept-Language")
            return request
        }
        let fetchVisitor: () -> Void = { [weak self] in
            guard let self, let url = URL(string: "https://www.youtube.com/youtubei/v1/visitor_id?prettyPrint=false") else {
                completion(nil)
                return
            }
            let body: [String: Any] = [
                "context": [
                    "client": [
                        "clientName": "WEB",
                        "clientVersion": "2.20250101.01.00",
                        "hl": "vi",
                        "gl": "VN",
                    ],
                ],
            ]
            guard let bodyData = try? JSONSerialization.data(withJSONObject: body) else {
                completion(nil)
                return
            }
            var request = URLRequest(url: url)
            request.httpMethod = "POST"
            request.httpBody = bodyData
            request.timeoutInterval = 10
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.setValue(webUA, forHTTPHeaderField: "User-Agent")
            request.setValue("vi-VN,vi;q=0.9,en;q=0.8", forHTTPHeaderField: "Accept-Language")
            self.upstream.dataTask(with: request) { data, _, _ in
                guard let data,
                      let object = try? JSONSerialization.jsonObject(with: data),
                      let json = object as? [String: Any],
                      let responseContext = json["responseContext"] as? [String: Any],
                      let raw = responseContext["visitorData"] as? String,
                      !raw.isEmpty else {
                    completion(nil)
                    return
                }
                completion(raw.removingPercentEncoding ?? raw)
            }.resume()
        }
        if let warmRequest {
            upstream.dataTask(with: warmRequest) { _, _, _ in
                fetchVisitor()
            }.resume()
        } else {
            fetchVisitor()
        }
    }

    private func resolveAudio(
        videoId: String,
        clientIndex: Int,
        forceRefresh: Bool = false,
        completion: @escaping (ResolvedAudio?) -> Void
    ) {
        queue.async { [weak self] in
            guard let self else {
                completion(nil)
                return
            }
            let key = "\(clientIndex):\(videoId)"
            if !forceRefresh, let cached = self.audioCache[key], cached.expiresAt > Date().timeIntervalSince1970 {
                completion(cached)
                return
            }
            self.fetchPlayerAudio(videoId: videoId, clientIndex: clientIndex) { [weak self] resolved in
                guard let self else {
                    completion(nil)
                    return
                }
                if let resolved {
                    self.queue.async { self.audioCache[key] = resolved }
                }
                completion(resolved)
            }
        }
    }

    private func fetchPlayerAudio(
        videoId: String,
        clientIndex: Int,
        attempt: Int = 0,
        forceVisitor: Bool = false,
        completion: @escaping (ResolvedAudio?) -> Void
    ) {
        guard clientIndex >= 0, clientIndex < LocalServer.audioClients.count else {
            completion(nil)
            return
        }
        let spec = LocalServer.audioClients[clientIndex]
        ensureVisitorData(forceRefresh: forceVisitor) { [weak self] visitorData in
            guard let self else {
                completion(nil)
                return
            }
            self.requestPlayerAudio(videoId: videoId, spec: spec, visitorData: visitorData) { [weak self] json in
                guard let self else {
                    completion(nil)
                    return
                }
                if let json, let resolved = LocalServer.pickAudioFormat(json: json, spec: spec) {
                    completion(resolved)
                    return
                }
                let playability = json?["playabilityStatus"] as? [String: Any]
                let status = (playability?["status"] as? String) ?? ""
                let reason = (playability?["reason"] as? String) ?? ""
                let botCheck = status == "LOGIN_REQUIRED"
                    || reason.range(of: "robot", options: .caseInsensitive) != nil
                    || reason.range(of: "sign in", options: .caseInsensitive) != nil
                let networkFailure = json == nil
                // Bot checks are per-request; retrying with a fresh visitor session usually clears them.
                let shouldRetry = attempt < 2 && (botCheck || (networkFailure && attempt == 0))
                if shouldRetry {
                    let delay: TimeInterval = botCheck ? 0.55 : 0.3
                    DispatchQueue.global(qos: .userInitiated).asyncAfter(deadline: .now() + delay) {
                        self.fetchPlayerAudio(
                            videoId: videoId,
                            clientIndex: clientIndex,
                            attempt: attempt + 1,
                            forceVisitor: botCheck,
                            completion: completion
                        )
                    }
                    return
                }
                completion(nil)
            }
        }
    }

    private func requestPlayerAudio(
        videoId: String,
        spec: AudioClientSpec,
        visitorData: String?,
        completion: @escaping ([String: Any]?) -> Void
    ) {
        guard let url = URL(string: "https://www.youtube.com/youtubei/v1/player?prettyPrint=false") else {
            completion(nil)
            return
        }
        var client = spec.client
        if let visitorData, !visitorData.isEmpty {
            client["visitorData"] = visitorData
        }
        let body: [String: Any] = [
            "context": ["client": client],
            "videoId": videoId,
            "contentCheckOk": true,
            "racyCheckOk": true,
        ]
        guard let bodyData = try? JSONSerialization.data(withJSONObject: body) else {
            completion(nil)
            return
        }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.httpBody = bodyData
        request.timeoutInterval = 15
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(spec.userAgent, forHTTPHeaderField: "User-Agent")
        request.setValue(spec.clientNameHeader, forHTTPHeaderField: "X-Youtube-Client-Name")
        request.setValue(spec.clientVersion, forHTTPHeaderField: "X-Youtube-Client-Version")
        request.setValue("vi-VN,vi;q=0.9,en;q=0.8", forHTTPHeaderField: "Accept-Language")
        request.setValue("https://www.youtube.com", forHTTPHeaderField: "Origin")
        request.setValue("https://www.youtube.com/", forHTTPHeaderField: "Referer")
        if let visitorData, !visitorData.isEmpty {
            request.setValue(visitorData, forHTTPHeaderField: "X-Goog-Visitor-Id")
        }
        upstream.dataTask(with: request) { data, _, _ in
            guard let data,
                  let object = try? JSONSerialization.jsonObject(with: data),
                  let json = object as? [String: Any] else {
                completion(nil)
                return
            }
            completion(json)
        }.resume()
    }

    private static func pickAudioFormat(json: [String: Any], spec: AudioClientSpec) -> ResolvedAudio? {
        guard let streaming = json["streamingData"] as? [String: Any],
              let adaptive = streaming["adaptiveFormats"] as? [[String: Any]] else {
            return nil
        }
        let candidates = adaptive.filter { format in
            guard let mime = format["mimeType"] as? String, mime.hasPrefix("audio/") else { return false }
            guard let urlString = format["url"] as? String, urlString.hasPrefix("http") else { return false }
            return true
        }
        guard !candidates.isEmpty else { return nil }

        func itag(_ format: [String: Any]) -> Int {
            if let value = format["itag"] as? Int { return value }
            if let value = format["itag"] as? NSNumber { return value.intValue }
            if let value = format["itag"] as? String { return Int(value) ?? 0 }
            return 0
        }
        func bitrate(_ format: [String: Any]) -> Int {
            if let value = format["bitrate"] as? Int { return value }
            if let value = format["bitrate"] as? NSNumber { return value.intValue }
            if let value = format["bitrate"] as? String { return Int(value) ?? 0 }
            return 0
        }
        func mime(_ format: [String: Any]) -> String {
            let raw = (format["mimeType"] as? String) ?? "audio/mp4"
            return raw.components(separatedBy: ";").first?.trimmingCharacters(in: .whitespaces) ?? "audio/mp4"
        }
        func isDRC(_ format: [String: Any]) -> Bool {
            guard let track = format["audioTrack"] as? [String: Any],
                  let id = track["id"] as? String else { return false }
            return id.range(of: "drc", options: .caseInsensitive) != nil
        }

        // WebKit/AVPlayer on iOS plays MP4/AAC reliably; WebM/Opus streams cause
        // "The operation is not supported." (NotSupportedError), so only accept MP4 candidates.
        // If a client returns no MP4 audio, returning nil lets the caller fall back to the next client.
        let mp4Candidates = candidates.filter { mime($0).contains("mp4") }
        guard !mp4Candidates.isEmpty else { return nil }
        let chosen = mp4Candidates.first { itag($0) == 140 && !isDRC($0) }
            ?? mp4Candidates.filter { !isDRC($0) }.sorted { bitrate($0) > bitrate($1) }.first
            ?? mp4Candidates.first { itag($0) == 140 }
            ?? mp4Candidates.sorted { bitrate($0) > bitrate($1) }.first
        guard let format = chosen,
              let urlString = format["url"] as? String,
              let url = URL(string: urlString) else {
            return nil
        }
        var contentLength: Int?
        if let value = format["contentLength"] as? String {
            contentLength = Int(value)
        } else if let value = format["contentLength"] as? NSNumber {
            contentLength = value.intValue
        }
        return ResolvedAudio(
            url: url,
            mimeType: mime(format),
            userAgent: spec.userAgent,
            extractor: spec.label,
            contentLength: contentLength,
            expiresAt: Date().timeIntervalSince1970 + 20 * 60
        )
    }

    // MARK: - Audio proxying (stream + download)

    private enum AudioProxyMode {
        case stream
        case download
    }

    private func handleStreamPrefetch(body: Data, on connection: NWConnection) {
        guard
            let object = try? JSONSerialization.jsonObject(with: body),
            let json = object as? [String: Any],
            let rawIds = json["videoIds"] as? [String]
        else {
            sendJSON(connection, status: 400, payload: ["ok": false, "queued": [String]()])
            return
        }
        let ids: [String] = rawIds.prefix(3).compactMap { raw in
            let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            return LocalServer.isValidVideoId(trimmed) ? trimmed : nil
        }
        for id in ids {
            // Warm the audio URL cache so the next track switches instantly.
            resolveAudio(videoId: id, clientIndex: 0) { _ in }
        }
        sendJSON(connection, status: 200, payload: ["ok": true, "queued": ids])
    }

    private func handleStream(key: String, request: ParsedRequest, on connection: NWConnection) {
        if key.hasPrefix("tt:") {
            sendJSON(connection, status: 502, payload: ["error": "Could not extract TikTok audio stream"])
            return
        }
        let title = request.query["title"] ?? ""
        let artist = request.query["artist"] ?? ""
        let wantFull = request.query["full"] == "1"
        let clientRange = wantFull ? nil : request.header("range")
        resolveVideoIds(rawId: key, title: title, artist: artist) { [weak self] videoIds, fromSearch in
            guard let self else {
                connection.cancel()
                return
            }
            guard let videoId = videoIds.first else {
                let label = title.isEmpty ? key : title
                self.sendJSON(connection, status: 404, payload: ["error": "Could not resolve a YouTube videoId for \"\(label)\""])
                return
            }
            self.proxyAudio(
                connection: connection,
                videoId: videoId,
                remainingVideoIds: Array(videoIds.dropFirst()),
                clientRange: clientRange,
                mode: .stream,
                title: title,
                artist: artist,
                clientIndex: 0,
                refreshedClient: false,
                searchedFallback: fromSearch
            )
        }
    }

    private func handleDownload(key: String, request: ParsedRequest, on connection: NWConnection) {
        if key.hasPrefix("tt:") {
            sendJSON(connection, status: 502, payload: ["error": "Could not download TikTok audio file"])
            return
        }
        let title = request.query["title"] ?? ""
        let artist = request.query["artist"] ?? ""
        resolveVideoIds(rawId: key, title: title, artist: artist) { [weak self] videoIds, fromSearch in
            guard let self else {
                connection.cancel()
                return
            }
            guard let videoId = videoIds.first else {
                self.sendJSON(connection, status: 404, payload: ["error": "Could not resolve a downloadable audio track"])
                return
            }
            self.proxyAudio(
                connection: connection,
                videoId: videoId,
                remainingVideoIds: Array(videoIds.dropFirst()),
                clientRange: nil,
                mode: .download,
                title: title,
                artist: artist,
                clientIndex: 0,
                refreshedClient: false,
                searchedFallback: fromSearch
            )
        }
    }

    private func proxyAudio(
        connection: NWConnection,
        videoId: String,
        remainingVideoIds: [String],
        clientRange: String?,
        mode: AudioProxyMode,
        title: String,
        artist: String,
        clientIndex: Int,
        refreshedClient: Bool,
        searchedFallback: Bool
    ) {
        resolveAudio(videoId: videoId, clientIndex: clientIndex, forceRefresh: refreshedClient) { [weak self] resolved in
            guard let self else {
                connection.cancel()
                return
            }
            guard let resolved else {
                self.retryAudioProxyOrFail(
                    connection: connection,
                    videoId: videoId,
                    remainingVideoIds: remainingVideoIds,
                    clientRange: clientRange,
                    mode: mode,
                    title: title,
                    artist: artist,
                    clientIndex: clientIndex,
                    refreshedClient: refreshedClient,
                    searchedFallback: searchedFallback,
                    upstreamStatus: nil
                )
                return
            }
            let streamer = AudioStreamTask(
                connection: connection,
                videoId: videoId,
                candidate: resolved,
                clientRange: clientRange,
                mode: mode == .download ? .download : .stream,
                title: title,
                artist: artist
            ) { [weak self] upstreamStatus in
                self?.retryAudioProxyOrFail(
                    connection: connection,
                    videoId: videoId,
                    remainingVideoIds: remainingVideoIds,
                    clientRange: clientRange,
                    mode: mode,
                    title: title,
                    artist: artist,
                    clientIndex: clientIndex,
                    refreshedClient: refreshedClient,
                    searchedFallback: searchedFallback,
                    upstreamStatus: upstreamStatus
                )
            }
            streamer.start()
        }
    }

    private func retryAudioProxyOrFail(
        connection: NWConnection,
        videoId: String,
        remainingVideoIds: [String],
        clientRange: String?,
        mode: AudioProxyMode,
        title: String,
        artist: String,
        clientIndex: Int,
        refreshedClient: Bool,
        searchedFallback: Bool,
        upstreamStatus: Int?
    ) {
        queue.async { [weak self] in
            self?.audioCache.removeValue(forKey: "\(clientIndex):\(videoId)")
        }
        // A 403/401/410 from googlevideo usually means the cached URL expired: re-resolve the
        // same video with the same client before burning through the fallback chain.
        let expiredURL = upstreamStatus == 403 || upstreamStatus == 401 || upstreamStatus == 410
        if expiredURL, !refreshedClient {
            proxyAudio(
                connection: connection,
                videoId: videoId,
                remainingVideoIds: remainingVideoIds,
                clientRange: clientRange,
                mode: mode,
                title: title,
                artist: artist,
                clientIndex: clientIndex,
                refreshedClient: true,
                searchedFallback: searchedFallback
            )
            return
        }
        if clientIndex + 1 < LocalServer.audioClients.count {
            proxyAudio(
                connection: connection,
                videoId: videoId,
                remainingVideoIds: remainingVideoIds,
                clientRange: clientRange,
                mode: mode,
                title: title,
                artist: artist,
                clientIndex: clientIndex + 1,
                refreshedClient: false,
                searchedFallback: searchedFallback
            )
            return
        }
        if let nextVideoId = remainingVideoIds.first {
            proxyAudio(
                connection: connection,
                videoId: nextVideoId,
                remainingVideoIds: Array(remainingVideoIds.dropFirst()),
                clientRange: clientRange,
                mode: mode,
                title: title,
                artist: artist,
                clientIndex: 0,
                refreshedClient: false,
                searchedFallback: searchedFallback
            )
            return
        }
        // The mapped video may be region-locked, removed or wrong: search for the same song
        // by its metadata and try the other uploads of it (still the same song, no manual swap).
        let query = [title, artist].filter { !$0.isEmpty }.joined(separator: " ")
        if !searchedFallback, !query.isEmpty {
            searchYouTubeMusicVideoIds(query: query) { [weak self] ids in
                guard let self else {
                    connection.cancel()
                    return
                }
                let alternatives = ids.filter { $0 != videoId }
                guard let nextVideoId = alternatives.first else {
                    self.failAudioProxy(connection: connection, videoId: videoId, mode: mode, upstreamStatus: upstreamStatus)
                    return
                }
                self.proxyAudio(
                    connection: connection,
                    videoId: nextVideoId,
                    remainingVideoIds: Array(alternatives.dropFirst()),
                    clientRange: clientRange,
                    mode: mode,
                    title: title,
                    artist: artist,
                    clientIndex: 0,
                    refreshedClient: false,
                    searchedFallback: true
                )
            }
            return
        }
        failAudioProxy(connection: connection, videoId: videoId, mode: mode, upstreamStatus: upstreamStatus)
    }

    private func failAudioProxy(connection: NWConnection, videoId: String, mode: AudioProxyMode, upstreamStatus: Int?) {
        let message: String
        if mode == .download {
            message = "Could not download audio stream for this track"
        } else if let upstreamStatus, upstreamStatus != 0 {
            message = "Stream failed (\(upstreamStatus))"
        } else {
            message = "Extractor failed to resolve audio URL for \(videoId)"
        }
        sendJSON(connection, status: 502, payload: ["error": message])
    }

    // MARK: - Filename helpers

    static func sanitizeFilename(_ input: String) -> String {
        let forbidden = CharacterSet(charactersIn: "<>:\"/\\|?*").union(.controlCharacters)
        let filtered = String(input.unicodeScalars.filter { !forbidden.contains($0) })
        let collapsed = filtered.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
        return String(collapsed.prefix(120))
    }

    static func extensionForMime(_ mime: String) -> String {
        let lower = mime.lowercased()
        if lower.contains("webm") { return "webm" }
        if lower.contains("mpeg") { return "mp3" }
        if lower.contains("ogg") { return "ogg" }
        if lower.contains("wav") { return "wav" }
        return "m4a"
    }

    private static let rfc3986Unreserved = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.~")

    static func contentDisposition(_ rawFilename: String) -> String {
        let clean = sanitizeFilename(rawFilename)
        let source = clean.isEmpty ? "AuraMix-Audio.m4a" : clean
        let lowerD: Unicode.Scalar = "d"
        let upperD: Unicode.Scalar = "D"
        let underscore: Unicode.Scalar = "_"
        var asciiScalars: [Unicode.Scalar] = []
        for scalar in source.decomposedStringWithCanonicalMapping.unicodeScalars {
            if scalar.value == 0x0111 {
                asciiScalars.append(lowerD)
            } else if scalar.value == 0x0110 {
                asciiScalars.append(upperD)
            } else if (0x0300...0x036F).contains(scalar.value) {
                continue
            } else if scalar.value >= 0x20 && scalar.value <= 0x7E && scalar.value != 0x22 && scalar.value != 0x5C {
                asciiScalars.append(scalar)
            } else {
                asciiScalars.append(underscore)
            }
        }
        let asciiFallback = String(String.UnicodeScalarView(asciiScalars)).trimmingCharacters(in: .whitespaces)
        let fallback = asciiFallback.isEmpty ? "AuraMix-Audio.m4a" : asciiFallback
        let encoded = source.addingPercentEncoding(withAllowedCharacters: LocalServer.rfc3986Unreserved) ?? source
        return "attachment; filename=\"\(fallback)\"; filename*=UTF-8''\(encoded)"
    }
}

/// Streams googlevideo audio bytes straight to the loopback connection so playback starts
/// as soon as the first packets arrive (no full-track buffering before responding).
final class AudioStreamTask: NSObject, URLSessionDataDelegate {
    enum Mode {
        case stream
        case download
    }

    private let connection: NWConnection
    private let videoId: String
    private let candidate: LocalServer.ResolvedAudio
    private let clientRange: String?
    private let mode: Mode
    private let title: String
    private let artist: String
    private let onFailure: (Int?) -> Void

    private var session: URLSession?
    private var task: URLSessionDataTask?
    private var headersSent = false
    private var connectionClosed = false
    private var lastStatus: Int?

    fileprivate init(
        connection: NWConnection,
        videoId: String,
        candidate: LocalServer.ResolvedAudio,
        clientRange: String?,
        mode: Mode,
        title: String,
        artist: String,
        onFailure: @escaping (Int?) -> Void
    ) {
        self.connection = connection
        self.videoId = videoId
        self.candidate = candidate
        self.clientRange = clientRange
        self.mode = mode
        self.title = title
        self.artist = artist
        self.onFailure = onFailure
        super.init()
    }

    func start() {
        var request = URLRequest(url: candidate.url)
        request.httpMethod = "GET"
        request.timeoutInterval = 25
        request.setValue(candidate.userAgent, forHTTPHeaderField: "User-Agent")
        request.setValue("*/*", forHTTPHeaderField: "Accept")
        if mode == .stream, let clientRange, clientRange.hasPrefix("bytes=") {
            request.setValue(clientRange, forHTTPHeaderField: "Range")
        }
        let config = URLSessionConfiguration.ephemeral
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.urlCache = nil
        config.httpCookieStorage = nil
        config.timeoutIntervalForRequest = 25
        config.timeoutIntervalForResource = 180
        let newSession = URLSession(configuration: config, delegate: self, delegateQueue: nil)
        session = newSession
        let newTask = newSession.dataTask(with: request)
        task = newTask
        newTask.resume()
    }

    private func sendChunk(_ data: Data) {
        guard !connectionClosed else { return }
        connection.send(content: data, contentContext: .defaultMessage, isComplete: false, completion: .contentProcessed { [weak self] error in
            if error != nil {
                self?.connectionClosed = true
                self?.task?.cancel()
            }
        })
    }

    private func attachmentHeader() -> String? {
        guard mode == .download else { return nil }
        let finalTitle = title.isEmpty ? videoId : title
        let finalArtist = artist.isEmpty ? "AuraMix" : artist
        let ext = LocalServer.extensionForMime(candidate.mimeType)
        let filename = LocalServer.sanitizeFilename("\(finalArtist) - \(finalTitle).\(ext)")
        return LocalServer.contentDisposition(filename.isEmpty ? "AuraMix-Audio.\(ext)" : filename)
    }

    // MARK: URLSessionDataDelegate

    func urlSession(
        _ session: URLSession,
        dataTask: URLSessionDataTask,
        didReceive response: URLResponse,
        completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
    ) {
        guard dataTask === task else {
            completionHandler(.cancel)
            return
        }
        guard let http = response as? HTTPURLResponse else {
            completionHandler(.cancel)
            fail(status: nil)
            return
        }
        let status = http.statusCode
        let contentType = (http.value(forHTTPHeaderField: "Content-Type") ?? "").lowercased()
        let acceptable = (status == 200 || status == 206)
            && !contentType.contains("text/html")
            && !contentType.contains("text/plain")
        guard acceptable else {
            completionHandler(.cancel)
            fail(status: status)
            return
        }
        let upstreamMime = http.value(forHTTPHeaderField: "Content-Type") ?? candidate.mimeType
        let cleanMime = upstreamMime.components(separatedBy: ";").first?.trimmingCharacters(in: .whitespaces) ?? candidate.mimeType
        var lines = [
            "HTTP/1.1 \(status) \(LocalServer.reasonPhrase(status))",
            "Content-Type: \(cleanMime)",
            "Accept-Ranges: bytes",
            "Connection: close",
            "Cache-Control: private, max-age=600",
            "X-Resolved-Video-Id: \(videoId)",
            "X-Audio-Extractor: \(candidate.extractor)",
            "Access-Control-Allow-Origin: *",
            "Access-Control-Expose-Headers: Content-Range, Accept-Ranges, Content-Length, X-Resolved-Video-Id, X-Audio-Extractor",
        ]
        if let contentLength = http.value(forHTTPHeaderField: "Content-Length") {
            lines.append("Content-Length: \(contentLength)")
        }
        if let contentRange = http.value(forHTTPHeaderField: "Content-Range") {
            lines.append("Content-Range: \(contentRange)")
        }
        if let disposition = attachmentHeader() {
            lines.append("Content-Disposition: \(disposition)")
        }
        let headerData = Data((lines.joined(separator: "\r\n") + "\r\n\r\n").utf8)
        headersSent = true
        completionHandler(.allow)
        sendChunk(headerData)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        guard dataTask === task, headersSent else { return }
        sendChunk(data)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard task === self.task else { return }
        self.session = nil
        self.task = nil
        session.finishTasksAndInvalidate()
        if error != nil {
            if headersSent {
                connection.cancel()
            } else {
                fail(status: lastStatus)
            }
            return
        }
        guard headersSent else {
            fail(status: lastStatus)
            return
        }
        connection.send(content: nil, contentContext: .finalMessage, isComplete: true, completion: .contentProcessed { [weak self] _ in
            self?.connection.cancel()
        })
    }

    private func fail(status: Int?) {
        lastStatus = status
        let callback = onFailure
        session?.invalidateAndCancel()
        session = nil
        task = nil
        callback(status)
    }
}
