import SwiftUI

@main
struct BlockBrawlersTVApp: App {
    var body: some Scene {
        WindowGroup {
            TVRootView()
        }
    }
}

private struct TVRootView: View {
    @AppStorage("blockBrawlers.serverURL") private var savedAddress = ""
    @AppStorage("blockBrawlers.accessCode") private var savedAccessCode = ""
    @State private var address = ""
    @State private var accessCode = ""
    @State private var error: String?

    private var savedURL: URL? {
        URL(string: savedAddress)
    }

    var body: some View {
        Group {
            if let url = savedURL {
                TVGameView(url: url) {
                    var parts = URLComponents(string: savedAddress)
                    accessCode = parts?.queryItems?.first(where: { $0.name == "key" })?.value ?? ""
                    parts?.query = nil
                    address = parts?.string ?? savedAddress
                    savedAddress = ""
                }
            } else {
                connectView
            }
        }
        .onAppear {
            if address.isEmpty { address = savedAddress }
            if accessCode.isEmpty { accessCode = savedAccessCode }
        }
    }

    private var connectView: some View {
        VStack(spacing: 28) {
            Image(systemName: "gamecontroller.fill")
                .font(.system(size: 54))
                .foregroundStyle(.orange)
            Text("Block Brawlers")
                .font(.largeTitle.bold())
            Text("Start Block Brawlers on your Mac, then enter its local network address.")
                .font(.title3)
                .multilineTextAlignment(.center)
                .foregroundStyle(.secondary)
            TextField("http://192.168.1.20:8080", text: $address)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .frame(maxWidth: 700)
            TextField("8-digit access code from your Mac", text: $accessCode)
                .keyboardType(.numberPad)
                .frame(maxWidth: 700)
            if let error {
                Text(error).foregroundStyle(.red)
            }
            Button("Connect to Mac", action: connect)
                .buttonStyle(.borderedProminent)
        }
        .padding(70)
    }

    private func connect() {
        var value = address.trimmingCharacters(in: .whitespacesAndNewlines)
        if !value.contains("://") { value = "http://" + value }
        guard var parts = URLComponents(string: value),
              parts.scheme == "http",
              parts.host?.isEmpty == false else {
            error = "Enter the Mac's local address, such as http://192.168.1.20:8080."
            return
        }
        let code = accessCode.trimmingCharacters(in: .whitespacesAndNewlines)
        guard code.count == 8, code.allSatisfy(\.isNumber) else {
            error = "Enter the 8-digit access code shown in the Mac app."
            return
        }
        if parts.port == nil { parts.port = 8080 }
        parts.queryItems = [URLQueryItem(name: "key", value: code)]
        guard let url = parts.url else {
            error = "That address could not be opened."
            return
        }
        savedAddress = url.absoluteString
        savedAccessCode = code
        error = nil
    }
}

private struct TVGameView: View {
    let url: URL
    let changeServer: () -> Void
    @StateObject private var controllerBridge = ControllerBridge()

    var body: some View {
        ZStack(alignment: .topTrailing) {
            EmbeddedGameView(url: url, controllerBridge: controllerBridge)
                .ignoresSafeArea()
            Button("Change Mac", action: changeServer)
                .buttonStyle(.bordered)
                .padding(34)
        }
        .onDisappear { controllerBridge.detach() }
    }
}