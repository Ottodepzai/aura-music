import Security
import SwiftUI
import WebKit

enum WebLoadState: Equatable {
    case loading
    case loaded
    case failed(String)
}

struct WebView: UIViewRepresentable {
    let url: URL
    let standalone: Bool
    let reloadToken: Int
    @Binding var state: WebLoadState
    let onMessage: (String) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(self)
    }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true
        configuration.websiteDataStore = .default()
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String
        configuration.applicationNameForUserAgent = version.map { "Mobile/15E148 AuraMixIOS/\($0)" } ?? "Mobile/15E148 AuraMixIOS"

        let controller = WKUserContentController()
        controller.add(context.coordinator, name: "auramix")
        let host = url.host?.lowercased() ?? ""
        if standalone && (host == "127.0.0.1" || host == "localhost") {
            controller.addUserScript(WKUserScript(
                source: "window.__AURA_STANDALONE__ = true;",
                injectionTime: .atDocumentStart,
                forMainFrameOnly: true
            ))
        }
        configuration.userContentController = controller

        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        webView.allowsBackForwardNavigationGestures = false
        webView.isOpaque = false
        let background = UIColor(red: 8 / 255, green: 8 / 255, blue: 10 / 255, alpha: 1)
        webView.backgroundColor = background
        webView.scrollView.backgroundColor = background
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.scrollView.keyboardDismissMode = .interactive
        context.coordinator.attach(webView)
        context.coordinator.load(url)
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {
        context.coordinator.parent = self
        if context.coordinator.loadedURL != url {
            context.coordinator.load(url)
        } else if context.coordinator.lastReloadToken != reloadToken {
            context.coordinator.lastReloadToken = reloadToken
            webView.reload()
        }
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, WKDownloadDelegate {
        var parent: WebView
        weak var webView: WKWebView?
        var loadedURL: URL?
        var lastReloadToken: Int
        private var downloadDestinations: [ObjectIdentifier: URL] = [:]

        init(_ parent: WebView) {
            self.parent = parent
            self.lastReloadToken = parent.reloadToken
        }

        func attach(_ webView: WKWebView) {
            self.webView = webView
        }

        func load(_ url: URL) {
            loadedURL = url
            webView?.load(URLRequest(url: url, cachePolicy: .useProtocolCachePolicy, timeoutInterval: 60))
        }

        private func publish(_ state: WebLoadState) {
            DispatchQueue.main.async { [weak self] in
                self?.parent.state = state
            }
        }

        private func handle(_ error: Error) {
            let nsError = error as NSError
            if nsError.domain == NSURLErrorDomain && nsError.code == NSURLErrorCancelled { return }
            if nsError.domain == "WebKitErrorDomain" && nsError.code == 102 { return }
            publish(.failed(nsError.localizedDescription))
        }

        func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
            publish(.loading)
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            publish(.loaded)
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            handle(error)
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            handle(error)
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            webView.reload()
        }

        // AuraMix's LAN HTTPS certificate is self-signed per machine, so trust it explicitly.
        func webView(
            _ webView: WKWebView,
            didReceive challenge: URLAuthenticationChallenge,
            completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
        ) {
            if challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust,
               let trust = challenge.protectionSpace.serverTrust {
                completionHandler(.useCredential, URLCredential(trust: trust))
            } else {
                completionHandler(.performDefaultHandling, nil)
            }
        }

        func webView(
            _ webView: WKWebView,
            createWebViewWith configuration: WKWebViewConfiguration,
            for navigationAction: WKNavigationAction,
            windowFeatures: WKWindowFeatures
        ) -> WKWebView? {
            if navigationAction.targetFrame == nil, let url = navigationAction.request.url {
                webView.load(URLRequest(url: url))
            }
            return nil
        }

        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            guard message.name == "auramix",
                  let body = message.body as? [String: Any],
                  let type = body["type"] as? String else { return }
            if type == "nativeFetch" {
                handleNativeFetch(body)
                return
            }
            if type == "saveFile",
               let filename = body["filename"] as? String,
               let base64 = body["base64"] as? String {
                saveBase64File(filename: filename, base64: base64)
                return
            }
            if type == "installWebUpdate",
               let rawId = body["id"] as? NSNumber,
               let urlString = body["url"] as? String,
               let version = body["version"] as? String {
                startWebUpdate(id: rawId.intValue, urlString: urlString, version: version)
                return
            }
            let onMessage = parent.onMessage
            DispatchQueue.main.async {
                onMessage(type)
            }
        }

        // MARK: - Native fetch bridge (standalone mode: InnerTube, lyrics, scrobbling…)

        private lazy var nativeSession: URLSession = {
            let config = URLSessionConfiguration.ephemeral
            config.timeoutIntervalForRequest = 25
            config.timeoutIntervalForResource = 40
            config.requestCachePolicy = .reloadIgnoringLocalCacheData
            config.urlCache = nil
            config.httpShouldSetCookies = false
            config.httpCookieAcceptPolicy = .never
            return URLSession(configuration: config)
        }()

        private func handleNativeFetch(_ body: [String: Any]) {
            guard let rawId = body["id"] as? NSNumber,
                  let urlString = body["url"] as? String,
                  let url = URL(string: urlString),
                  let scheme = url.scheme?.lowercased(),
                  scheme == "http" || scheme == "https" else { return }
            let id = rawId.intValue
            let method = (body["method"] as? String ?? "GET").uppercased()
            var request = URLRequest(url: url)
            request.httpMethod = method
            request.timeoutInterval = 25
            request.setValue("Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1", forHTTPHeaderField: "User-Agent")
            request.setValue("vi-VN,vi;q=0.9,en;q=0.8", forHTTPHeaderField: "Accept-Language")
            if let headers = body["headers"] as? [String: Any] {
                for (key, value) in headers where key.lowercased() != "content-length" {
                    request.setValue("\(value)", forHTTPHeaderField: key)
                }
            }
            if let payload = body["body"] as? String, method != "GET" && method != "HEAD" {
                request.httpBody = payload.data(using: .utf8)
            }
            nativeSession.dataTask(with: request) { [weak self] data, response, error in
                guard let self else { return }
                if let error {
                    self.rejectNative(id: id, message: error.localizedDescription)
                    return
                }
                guard let http = response as? HTTPURLResponse else {
                    self.rejectNative(id: id, message: "Native request failed")
                    return
                }
                var headers: [String: String] = [:]
                for (key, value) in http.allHeaderFields {
                    headers[String(describing: key).lowercased()] = String(describing: value)
                }
                let result: [String: Any] = [
                    "status": http.statusCode,
                    "headers": headers,
                    "body": String(data: data ?? Data(), encoding: .utf8) ?? "",
                ]
                guard let jsonData = try? JSONSerialization.data(withJSONObject: result),
                      let json = String(data: jsonData, encoding: .utf8) else {
                    self.rejectNative(id: id, message: "Unable to encode native response")
                    return
                }
                self.evaluateNative(id: id, function: "__auramixNativeResolve", argumentJson: json)
            }.resume()
        }

        // MARK: - In-app web bundle update (standalone OTA)

        private var webUpdateSession: URLSession?
        private var webUpdateDelegate: WebUpdateDownloader?
        private var webUpdateInFlight = false

        private func dispatchWebUpdateEvent(phase: String, progress: Double, version: String) {
            let detail: [String: Any] = ["phase": phase, "progress": progress, "version": version]
            guard let data = try? JSONSerialization.data(withJSONObject: detail),
                  let json = String(data: data, encoding: .utf8) else { return }
            let script = "window.dispatchEvent(new CustomEvent('auramix:web-update', { detail: \(json) }));"
            DispatchQueue.main.async { [weak self] in
                self?.webView?.evaluateJavaScript(script, completionHandler: nil)
            }
        }

        private func startWebUpdate(id: Int, urlString: String, version: String) {
            guard let url = URL(string: urlString),
                  let scheme = url.scheme?.lowercased(),
                  scheme == "http" || scheme == "https" else {
                rejectNative(id: id, message: "Invalid update URL")
                return
            }
            if webUpdateInFlight {
                rejectNative(id: id, message: "An update is already installing")
                return
            }
            webUpdateInFlight = true
            dispatchWebUpdateEvent(phase: "downloading", progress: 0, version: version)
            let config = URLSessionConfiguration.ephemeral
            config.timeoutIntervalForRequest = 60
            config.timeoutIntervalForResource = 600
            config.requestCachePolicy = .reloadIgnoringLocalCacheData
            let delegate = WebUpdateDownloader(
                version: version,
                onProgress: { [weak self] progress in
                    self?.dispatchWebUpdateEvent(phase: "downloading", progress: progress, version: version)
                },
                onPhase: { [weak self] phase in
                    self?.dispatchWebUpdateEvent(phase: phase, progress: 1, version: version)
                },
                onFinish: { [weak self] result in
                    guard let self else { return }
                    self.webUpdateInFlight = false
                    self.webUpdateSession?.invalidateAndCancel()
                    self.webUpdateSession = nil
                    self.webUpdateDelegate = nil
                    switch result {
                    case .success(let installedVersion):
                        let bodyObj: [String: Any] = ["ok": true, "version": installedVersion]
                        let bodyString = (try? JSONSerialization.data(withJSONObject: bodyObj))
                            .flatMap { String(data: $0, encoding: .utf8) } ?? "{\"ok\":true}"
                        let payload: [String: Any] = [
                            "status": 200,
                            "headers": [String: String](),
                            "body": bodyString,
                        ]
                        if let data = try? JSONSerialization.data(withJSONObject: payload),
                           let json = String(data: data, encoding: .utf8) {
                            self.evaluateNative(id: id, function: "__auramixNativeResolve", argumentJson: json)
                        }
                        self.dispatchWebUpdateEvent(phase: "done", progress: 1, version: installedVersion)
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in
                            self?.parent.onMessage("webUpdateInstalled")
                        }
                    case .failure(let error):
                        self.dispatchWebUpdateEvent(phase: "error", progress: 0, version: version)
                        self.rejectNative(id: id, message: error.localizedDescription)
                    }
                }
            )
            let session = URLSession(configuration: config, delegate: delegate, delegateQueue: nil)
            webUpdateDelegate = delegate
            webUpdateSession = session
            let request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 60)
            session.downloadTask(with: request).resume()
        }

        private func rejectNative(id: Int, message: String) {
            guard let data = try? JSONSerialization.data(withJSONObject: message, options: .fragmentsAllowed),
                  let json = String(data: data, encoding: .utf8) else { return }
            evaluateNative(id: id, function: "__auramixNativeReject", argumentJson: json)
        }

        private func evaluateNative(id: Int, function: String, argumentJson: String) {
            let script = "window.\(function) && window.\(function)(\(id), \(argumentJson));"
            DispatchQueue.main.async { [weak self] in
                self?.webView?.evaluateJavaScript(script, completionHandler: nil)
            }
        }

        // MARK: - Downloads (offline/blob files sent from the web app)

        private func downloadsDirectory() -> URL {
            let base = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
            let dir = base.appendingPathComponent("Downloads", isDirectory: true)
            try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            return dir
        }

        private func uniqueDestination(filename: String) -> URL {
            let dir = downloadsDirectory()
            let clean = filename.isEmpty ? "AuraMix-Track" : filename
            var candidate = dir.appendingPathComponent(clean)
            let ext = (clean as NSString).pathExtension
            let stem = (clean as NSString).deletingPathExtension
            var index = 1
            while FileManager.default.fileExists(atPath: candidate.path) {
                let next = ext.isEmpty ? "\(stem) (\(index))" : "\(stem) (\(index)).\(ext)"
                candidate = dir.appendingPathComponent(next)
                index += 1
            }
            return candidate
        }

        private func notifyDownload(ok: Bool, filename: String, path: URL?) {
            let payload: [String: Any] = ["ok": ok, "filename": filename, "state": ok ? "completed" : "interrupted"]
            guard let data = try? JSONSerialization.data(withJSONObject: payload),
                  let json = String(data: data, encoding: .utf8) else { return }
            let script = "window.dispatchEvent(new CustomEvent('auramix:desktop-command', { detail: { action: 'download-finished', payload: \(json) } }));"
            DispatchQueue.main.async { [weak self] in
                self?.webView?.evaluateJavaScript(script, completionHandler: nil)
                if ok, let path { self?.presentShareSheet(for: path) }
            }
        }

        private func presentShareSheet(for fileURL: URL) {
            guard let root = webView?.window?.rootViewController else { return }
            let top = topViewController(from: root)
            let sheet = UIActivityViewController(activityItems: [fileURL], applicationActivities: nil)
            sheet.popoverPresentationController?.sourceView = top.view
            top.present(sheet, animated: true)
        }

        private func topViewController(from root: UIViewController) -> UIViewController {
            var current = root
            while let presented = current.presentedViewController {
                current = presented
            }
            return current
        }

        private func saveBase64File(filename: String, base64: String) {
            let clean = filename.replacingOccurrences(of: "/", with: "_")
            guard let data = Data(base64Encoded: base64) else {
                notifyDownload(ok: false, filename: clean, path: nil)
                return
            }
            let destination = uniqueDestination(filename: clean)
            do {
                try data.write(to: destination, options: .atomic)
                notifyDownload(ok: true, filename: destination.lastPathComponent, path: destination)
            } catch {
                notifyDownload(ok: false, filename: clean, path: nil)
            }
        }

        // MARK: - WKDownloadDelegate

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
        ) {
            if navigationAction.shouldPerformDownload {
                decisionHandler(.download)
            } else {
                decisionHandler(.allow)
            }
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationResponse: WKNavigationResponse,
            decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void
        ) {
            let disposition = (navigationResponse.response as? HTTPURLResponse)?
                .value(forHTTPHeaderField: "Content-Disposition")?.lowercased() ?? ""
            if disposition.contains("attachment") || !navigationResponse.canShowMIMEType {
                decisionHandler(.download)
            } else {
                decisionHandler(.allow)
            }
        }

        func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
            download.delegate = self
        }

        func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
            download.delegate = self
        }

        func download(
            _ download: WKDownload,
            decideDestinationUsing response: URLResponse,
            suggestedFilename: String,
            completionHandler: @escaping (URL?) -> Void
        ) {
            let clean = suggestedFilename.isEmpty ? "AuraMix-Track" : suggestedFilename
            let destination = uniqueDestination(filename: clean)
            downloadDestinations[ObjectIdentifier(download)] = destination
            completionHandler(destination)
        }

        func downloadDidFinish(_ download: WKDownload) {
            let destination = downloadDestinations.removeValue(forKey: ObjectIdentifier(download))
            let name = destination?.lastPathComponent ?? "AuraMix-Track"
            notifyDownload(ok: true, filename: name, path: destination)
        }

        func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
            let destination = downloadDestinations.removeValue(forKey: ObjectIdentifier(download))
            let name = destination?.lastPathComponent ?? "AuraMix-Track"
            notifyDownload(ok: false, filename: name, path: nil)
        }
    }
}

private final class WebUpdateDownloader: NSObject, URLSessionDownloadDelegate {
    private let version: String
    private let onProgress: (Double) -> Void
    private let onPhase: (String) -> Void
    private let onFinish: (Result<String, Error>) -> Void
    private var finished = false

    init(
        version: String,
        onProgress: @escaping (Double) -> Void,
        onPhase: @escaping (String) -> Void,
        onFinish: @escaping (Result<String, Error>) -> Void
    ) {
        self.version = version
        self.onProgress = onProgress
        self.onPhase = onPhase
        self.onFinish = onFinish
    }

    private func finish(_ result: Result<String, Error>) {
        guard !finished else { return }
        finished = true
        onFinish(result)
    }

    func urlSession(
        _ session: URLSession,
        downloadTask: URLSessionDownloadTask,
        didWriteData bytesWritten: Int64,
        totalBytesWritten: Int64,
        totalBytesExpectedToWrite: Int64
    ) {
        guard totalBytesExpectedToWrite > 0 else { return }
        let progress = min(0.99, max(0, Double(totalBytesWritten) / Double(totalBytesExpectedToWrite)))
        onProgress(progress)
    }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        if let http = downloadTask.response as? HTTPURLResponse, !(200...299).contains(http.statusCode) {
            finish(.failure(NSError(domain: "AuraMixUpdate", code: http.statusCode, userInfo: [
                NSLocalizedDescriptionKey: "Update server returned HTTP \(http.statusCode)",
            ])))
            return
        }
        onPhase("installing")
        let fm = FileManager.default
        let tmpRoot = fm.temporaryDirectory.appendingPathComponent("auramix-web-update-\(UUID().uuidString)", isDirectory: true)
        do {
            try fm.createDirectory(at: tmpRoot, withIntermediateDirectories: true)
            let zipURL = tmpRoot.appendingPathComponent("update.zip")
            try fm.moveItem(at: location, to: zipURL)
            let staging = tmpRoot.appendingPathComponent("staging", isDirectory: true)
            try ZipExtractor.extract(zipURL, to: staging)
            let root = try Self.resolveIndexRoot(in: staging)
            try version.write(to: root.appendingPathComponent("web-version.txt"), atomically: true, encoding: .utf8)
            guard let dest = LocalServer.updatedWebRoot else {
                throw NSError(domain: "AuraMixUpdate", code: -2, userInfo: [
                    NSLocalizedDescriptionKey: "Unable to locate the app support directory",
                ])
            }
            let parent = dest.deletingLastPathComponent()
            try fm.createDirectory(at: parent, withIntermediateDirectories: true)
            let backup = parent.appendingPathComponent("WebDist.previous", isDirectory: true)
            if fm.fileExists(atPath: backup.path) { try? fm.removeItem(at: backup) }
            let hadPrevious = fm.fileExists(atPath: dest.path)
            if hadPrevious {
                try fm.moveItem(at: dest, to: backup)
            }
            do {
                try fm.moveItem(at: root, to: dest)
            } catch {
                if hadPrevious, fm.fileExists(atPath: backup.path) {
                    try? fm.moveItem(at: backup, to: dest)
                }
                throw error
            }
            try? fm.removeItem(at: backup)
            try? fm.removeItem(at: tmpRoot)
            finish(.success(version))
        } catch {
            try? fm.removeItem(at: tmpRoot)
            finish(.failure(error))
        }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        if finished { return }
        if let error {
            finish(.failure(error))
        } else {
            finish(.failure(NSError(domain: "AuraMixUpdate", code: -1, userInfo: [
                NSLocalizedDescriptionKey: "Update download ended unexpectedly",
            ])))
        }
    }

    private static func resolveIndexRoot(in staging: URL) throws -> URL {
        let fm = FileManager.default
        let index = staging.appendingPathComponent("index.html")
        if fm.fileExists(atPath: index.path) { return staging }
        let entries = (try? fm.contentsOfDirectory(at: staging, includingPropertiesForKeys: [.isDirectoryKey], options: [.skipsHiddenFiles])) ?? []
        for entry in entries {
            var isDir: ObjCBool = false
            if fm.fileExists(atPath: entry.path, isDirectory: &isDir), isDir.boolValue,
               fm.fileExists(atPath: entry.appendingPathComponent("index.html").path) {
                return entry
            }
        }
        throw NSError(domain: "AuraMixUpdate", code: -3, userInfo: [
            NSLocalizedDescriptionKey: "Update bundle is missing index.html",
        ])
    }
}
