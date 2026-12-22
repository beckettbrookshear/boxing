import Foundation
import Combine
#if os(macOS)
import AppKit
#endif

final class ServerRunner: ObservableObject {
    @Published private(set) var url: URL?
    @Published private(set) var message: String?
    @Published private(set) var accessCode: String?
    private var process: Process?
    private var quitObserver: NSObjectProtocol?

    init() {
        #if os(macOS)
        // deinit doesn't run when the app quits, so stop the server here;
        // otherwise it keeps port 8080 and the next launch can't start.
        quitObserver = NotificationCenter.default.addObserver(
            forName: NSApplication.willTerminateNotification, object: nil, queue: nil
        ) { [weak self] _ in self?.stop() }
        #endif
    }

    func stop() {
        guard let child = process else { return }
        if child.isRunning {
            child.terminate()
            child.waitUntilExit()
        }
        process = nil
    }

    func start() {
        guard process == nil else { return }
        guard let script = Bundle.main.url(forResource: "server", withExtension: "py") else {
            message = "The game server is missing from this app bundle."
            return
        }

        let support = FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Application Support/Block Brawlers")
        let code: String
        do {
            try FileManager.default.createDirectory(at: support, withIntermediateDirectories: true,
                                                    attributes: [.posixPermissions: 0o700])
            let codeURL = support.appendingPathComponent("apple-tv-access-code")
            if let stored = try? String(contentsOf: codeURL, encoding: .utf8), stored.count == 8,
               stored.allSatisfy(\.isNumber) {
                code = stored
            } else {
                code = String(Int.random(in: 10_000_000...99_999_999))
                try code.write(to: codeURL, atomically: true, encoding: .utf8)
                try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: codeURL.path)
            }
        } catch {
            message = "Could not prepare private Apple TV access: \(error.localizedDescription)"
            return
        }
        accessCode = code

        let child = Process()
        child.executableURL = URL(fileURLWithPath: "/usr/bin/env")
        child.arguments = ["python3", script.path]
        var environment = ProcessInfo.processInfo.environment
        environment["HOST"] = "0.0.0.0"
        environment["PORT"] = "8080"
        environment["BLOCK_BRAWLERS_SAVES"] = support.appendingPathComponent("Saves").path
        environment["BLOCK_BRAWLERS_ACCESS_KEY"] = code
        child.environment = environment
        child.standardOutput = FileHandle.nullDevice
        child.standardError = FileHandle.nullDevice

        do {
            try child.run()
            process = child
            checkServer(attempt: 0)
        } catch {
            message = "Could not start the game server: \(error.localizedDescription)"
        }
    }

    private func checkServer(attempt: Int) {
        guard let child = process, child.isRunning else {
            message = "Python 3 is required to start the game server."
            return
        }
        guard let healthURL = URL(string: "http://127.0.0.1:8080/healthz") else { return }
        URLSession.shared.dataTask(with: healthURL) { [weak self] data, response, _ in
            DispatchQueue.main.async {
                guard let self else { return }
                     if (response as? HTTPURLResponse)?.statusCode == 200,
                         (response as? HTTPURLResponse)?.value(forHTTPHeaderField: "X-Block-Brawlers-Auth") == "required",
                   String(data: data ?? Data(), encoding: .utf8) == "ok" {
                    self.url = URL(string: "http://127.0.0.1:8080/?key=\(self.accessCode ?? "")")
                    return
                }
                if attempt < 30 {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
                        self.checkServer(attempt: attempt + 1)
                    }
                } else {
                    self.message = "The game server did not start. Quit anything using port 8080 and reopen the app."
                }
            }
        }.resume()
    }

    deinit {
        if process?.isRunning == true { process?.terminate() }
    }
}