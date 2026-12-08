import AppKit
import SwiftUI

@main
struct BlockBrawlersMacApp: App {
    @StateObject private var server = ServerRunner()

    var body: some Scene {
        WindowGroup {
            MacRootView()
                .environmentObject(server)
                .task { server.start() }
        }
        .windowResizability(.contentSize)
    }
}

private struct MacRootView: View {
    @EnvironmentObject private var server: ServerRunner

    var body: some View {
        Group {
            if let url = server.url {
                VStack(spacing: 0) {
                    HStack {
                        Text("Apple TV: use your Mac's local IP on port 8080")
                            .foregroundStyle(.secondary)
                        Spacer()
                        Text("Access code: \(server.accessCode ?? "--------")")
                            .fontDesign(.monospaced)
                            .textSelection(.enabled)
                        Button("Copy") {
                            NSPasteboard.general.clearContents()
                            NSPasteboard.general.setString(server.accessCode ?? "", forType: .string)
                        }
                    }
                    .font(.caption)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                    EmbeddedGameView(url: url)
                }
            } else {
                VStack(spacing: 14) {
                    Image(systemName: "gamecontroller.fill")
                        .font(.system(size: 34))
                    Text(server.message ?? "Starting Block Brawlers…")
                        .font(.title3)
                    if server.message != nil {
                        Text("Install Python 3, then reopen the app. Quit any other server using port 8080.")
                            .multilineTextAlignment(.center)
                            .foregroundStyle(.secondary)
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .frame(minWidth: 1000, minHeight: 680)
    }
}