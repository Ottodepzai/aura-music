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
