import Foundation
import Combine
import GameController
import WebKit

final class ControllerBridge: ObservableObject {
    private weak var webView: WKWebView?
    private var observers: [NSObjectProtocol] = []

    init() {
        let center = NotificationCenter.default
        observers.append(center.addObserver(forName: .GCControllerDidConnect, object: nil, queue: .main) { [weak self] _ in
            self?.configureControllers()
        })
        observers.append(center.addObserver(forName: .GCControllerDidDisconnect, object: nil, queue: .main) { [weak self] _ in
            self?.configureControllers()
        })
        GCController.startWirelessControllerDiscovery(completionHandler: nil)
        configureControllers()
    }

    func attach(_ webView: WKWebView) {
        self.webView = webView
        configureControllers()
    }

    func detach() {
        webView = nil
    }

    func publish() {
        let pads = GCController.controllers().enumerated().map { index, controller in
            gamepad(controller, index: index)
        }
        guard let data = try? JSONSerialization.data(withJSONObject: pads),
              let json = String(data: data, encoding: .utf8) else { return }
        DispatchQueue.main.async { [weak self] in
            self?.webView?.evaluateJavaScript("window.__bbNativeGamepads = \(json)")
        }
    }

    private func configureControllers() {
        for controller in GCController.controllers() {
            controller.extendedGamepad?.valueChangedHandler = { [weak self] _, _ in
                self?.publish()
            }
            controller.microGamepad?.valueChangedHandler = { [weak self] _, _ in
                self?.publish()
            }
        }
        publish()
    }

    private func gamepad(_ controller: GCController, index: Int) -> [String: Any] {
        var buttons = (0..<17).map { _ in ["pressed": false, "value": 0.0] as [String: Any] }
        var axes: [Float] = [0, 0, 0, 0]
        if let pad = controller.extendedGamepad {
            buttons[0] = button(pad.buttonA)
            buttons[1] = button(pad.buttonB)
            buttons[2] = button(pad.buttonX)
            buttons[3] = button(pad.buttonY)
            buttons[4] = button(pad.leftShoulder)
            buttons[5] = button(pad.rightShoulder)
            buttons[6] = button(pad.leftTrigger)
            buttons[7] = button(pad.rightTrigger)
            buttons[8] = button(pad.buttonOptions)
            buttons[9] = button(pad.buttonMenu)
            buttons[10] = button(pad.leftThumbstickButton)
            buttons[11] = button(pad.rightThumbstickButton)
            buttons[12] = button(pad.dpad.up)
            buttons[13] = button(pad.dpad.down)
            buttons[14] = button(pad.dpad.left)
            buttons[15] = button(pad.dpad.right)
            axes = [pad.leftThumbstick.xAxis.value, -pad.leftThumbstick.yAxis.value,
                    pad.rightThumbstick.xAxis.value, -pad.rightThumbstick.yAxis.value]
        } else if let pad = controller.microGamepad {
            buttons[0] = button(pad.buttonA)
            buttons[1] = button(pad.buttonX)
            buttons[9] = button(pad.buttonMenu)
            buttons[12] = button(pad.dpad.up)
            buttons[13] = button(pad.dpad.down)
            buttons[14] = button(pad.dpad.left)
            buttons[15] = button(pad.dpad.right)
            axes[0] = pad.dpad.xAxis.value
            axes[1] = -pad.dpad.yAxis.value
        }
        return [
            "index": 100 + index,
            "id": controller.vendorName ?? "Apple TV Controller",
            "connected": true,
            "mapping": "standard",
            "buttons": buttons,
            "axes": axes,
        ]
    }

    private func button(_ input: GCControllerButtonInput) -> [String: Any] {
        ["pressed": input.isPressed, "value": input.value]
    }

    deinit {
        for observer in observers { NotificationCenter.default.removeObserver(observer) }
    }
}