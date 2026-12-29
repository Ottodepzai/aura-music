import SwiftUI

struct RootView: View {
    @StateObject private var store = ServerStore()
    @State private var editingServer = false

    var body: some View {
        ZStack {
            Color(red: 8 / 255, green: 8 / 255, blue: 10 / 255)
                .ignoresSafeArea()

            if let url = store.serverURL, !editingServer {
                WebContainer(url: url, onEditServer: { editingServer = true })
                    .ignoresSafeArea()
            } else {
                ConnectView(
                    initialURL: store.serverURL?.absoluteString ?? "",
                    canCancel: store.serverURL != nil,
                    onCancel: { editingServer = false },
                    onConnect: { raw in
                        if store.save(raw) != nil {
                            editingServer = false
                        }
                    }
                )
            }
        }
    }
}
