import SwiftUI
import WebKit

#if os(macOS)
// WebKit only gives controller and keyboard input to the web view that has the
// window's focus, and a new window doesn't focus it by itself. Take the focus
// when the game appears and each time you come back to the window, so a
// controller works without clicking on the game first.
final class FocusedWebView: WKWebView {
    private var keyObserver: NSObjectProtocol?

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        if let keyObserver { NotificationCenter.default.removeObserver(keyObserver) }
        keyObserver = nil
        guard let window else { return }
        keyObserver = NotificationCenter.default.addObserver(
            forName: NSWindow.didBecomeKeyNotification, object: window, queue: .main
        ) { [weak self] _ in self?.takeFocus() }
        DispatchQueue.main.async { [weak self] in self?.takeFocus() }
    }

    private func takeFocus() { window?.makeFirstResponder(self) }

    deinit {
        if let keyObserver { NotificationCenter.default.removeObserver(keyObserver) }
    }
}

struct EmbeddedGameView: NSViewRepresentable {
    let url: URL

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeNSView(context: Context) -> WKWebView {
        let view = FocusedWebView(frame: .zero)
        view.navigationDelegate = context.coordinator
        view.load(URLRequest(url: url))
        return view
    }

    func updateNSView(_ view: WKWebView, context: Context) {
        if view.url != url { view.load(URLRequest(url: url)) }
    }

    final class Coordinator: NSObject, WKNavigationDelegate {}
}
#else
struct EmbeddedGameView: UIViewRepresentable {
    let url: URL
    let controllerBridge: ControllerBridge

    func makeCoordinator() -> Coordinator { Coordinator(controllerBridge) }

    func makeUIView(context: Context) -> WKWebView {
        let view = WKWebView(frame: .zero)
        view.navigationDelegate = context.coordinator
        controllerBridge.attach(view)
        view.load(URLRequest(url: url))
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {
        if view.url != url { view.load(URLRequest(url: url)) }
    }

    final class Coordinator: NSObject, WKNavigationDelegate {
        private let controllerBridge: ControllerBridge

        init(_ controllerBridge: ControllerBridge) {
            self.controllerBridge = controllerBridge
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            controllerBridge.publish()
        }
    }
}
#endif