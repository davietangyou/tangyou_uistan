import SwiftUI
import UIKit
import Capacitor

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        TangyouBridgeViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

/// Bridge controller that registers the app-local print plugin.
final class TangyouBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(TangyouPrintPlugin())
    }
}

/// Stage 05: window.print() does nothing inside WKWebView, so the web layer calls this
/// plugin on iOS to show the system print panel for the current page.
@objc(TangyouPrintPlugin)
final class TangyouPrintPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "TangyouPrintPlugin"
    let jsName = "TangyouPrint"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "print", returnType: CAPPluginReturnPromise)
    ]

    @objc func print(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            guard let webView = self?.bridge?.webView else {
                call.reject("Web view unavailable")
                return
            }
            guard UIPrintInteractionController.isPrintingAvailable else {
                call.reject("Printing unavailable")
                return
            }
            let controller = UIPrintInteractionController.shared
            let info = UIPrintInfo(dictionary: nil)
            info.outputType = .general
            info.jobName = "糖友導航"
            controller.printInfo = info
            controller.printFormatter = webView.viewPrintFormatter()
            controller.present(animated: true) { _, _, error in
                if let error = error {
                    call.reject("Print failed", nil, error)
                } else {
                    call.resolve()
                }
            }
        }
    }
}
