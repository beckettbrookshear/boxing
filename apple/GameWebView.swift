import SwiftUI
import WebKit

#if os(macOS)
struct EmbeddedGameView: NSViewRepresentable {
    let url: URL

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeNSView(context: Context) -> WKWebView {
        let view = WKWebView(frame: .zero)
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