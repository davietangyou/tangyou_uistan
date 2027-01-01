import SwiftUI
import UIKit
import Capacitor

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        TangyouBridgeViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

/// Bridge controller that registers app-local plugins and tunes WKWebView for
/// native iOS smoothness (zero launch flash, native deceleration, no outer shell
/// rubber-band, opaque GPU compositing, and UIKit Taptic Engine feedback).
final class TangyouBridgeViewController: CAPBridgeViewController {
    private static let canvasColor = UIColor(
        red: 247.0 / 255.0,
        green: 249.0 / 255.0,
        blue: 245.0 / 255.0,
        alpha: 1.0
    )

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = Self.canvasColor
    }

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(TangyouPrintPlugin())
        bridge?.registerPluginInstance(TangyouHapticsPlugin())
        configureNativeWebViewFeel()
    }

    private func configureNativeWebViewFeel() {
        guard let webView = bridge?.webView else { return }
        webView.isOpaque = true
        webView.backgroundColor = Self.canvasColor
        webView.allowsLinkPreview = false

        let scrollView = webView.scrollView
        scrollView.backgroundColor = Self.canvasColor
        // Inner scrollers (.ds-shell-canvas / .ds-subpage-scroller) own momentum
        // scrolling; disabling outer document bounce keeps fixed chrome anchored.
        scrollView.bounces = false
        scrollView.decelerationRate = .normal
        scrollView.showsVerticalScrollIndicator = false
        scrollView.showsHorizontalScrollIndicator = false
        scrollView.contentInsetAdjustmentBehavior = .never
    }
}

/// Zero-dependency native UIKit haptics plugin (fire-and-forget, CAPPluginReturnNone).
@objc(TangyouHapticsPlugin)
final class TangyouHapticsPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "TangyouHapticsPlugin"
    let jsName = "TangyouHaptics"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "selection", returnType: CAPPluginReturnNone),
        CAPPluginMethod(name: "impact", returnType: CAPPluginReturnNone),
        CAPPluginMethod(name: "notification", returnType: CAPPluginReturnNone),
    ]

    private lazy var selectionGenerator = UISelectionFeedbackGenerator()
    private lazy var lightImpactGenerator = UIImpactFeedbackGenerator(style: .light)
    private lazy var mediumImpactGenerator = UIImpactFeedbackGenerator(style: .medium)
    private lazy var notificationGenerator = UINotificationFeedbackGenerator()

    @objc func selection(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.selectionGenerator.selectionChanged()
            self.selectionGenerator.prepare()
        }
    }

    @objc func impact(_ call: CAPPluginCall) {
        let style = call.getString("style") ?? "light"
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            if style == "medium" {
                self.mediumImpactGenerator.impactOccurred()
                self.mediumImpactGenerator.prepare()
            } else {
                self.lightImpactGenerator.impactOccurred()
                self.lightImpactGenerator.prepare()
            }
        }
    }

    @objc func notification(_ call: CAPPluginCall) {
        let type = call.getString("type") ?? "success"
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            let feedbackType: UINotificationFeedbackGenerator.FeedbackType
            switch type {
            case "warning": feedbackType = .warning
            case "error": feedbackType = .error
            default: feedbackType = .success
            }
            self.notificationGenerator.notificationOccurred(feedbackType)
            self.notificationGenerator.prepare()
        }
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
