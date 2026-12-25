import AVFoundation
import AVKit
import ExpoModulesCore

/// The player's «Устройства» sheet (user, 2026-12-25, like Spotify's Connect): which output plays
/// right now, and Apple's own AirPlay / Bluetooth device list. An app cannot list or switch the
/// iPhone's outputs itself; AVRoutePickerView is the one Apple-approved way, so the button in the
/// sheet IS that view, drawn in our colours.
public class AudioRouteModule: Module {
  private var observer: NSObjectProtocol?

  public func definition() -> ModuleDefinition {
    Name("AudioRoute")

    Events("onRouteChange")

    /// The outputs sound goes to now, e.g. [{ name: "AirPods Pro", type: "BluetoothA2DPOutput" }].
    Function("outputs") { () -> [[String: String]] in
      Self.outputs()
    }

    OnStartObserving {
      self.observer = NotificationCenter.default.addObserver(
        forName: AVAudioSession.routeChangeNotification,
        object: nil,
        queue: .main
      ) { [weak self] _ in
        self?.sendEvent("onRouteChange", ["outputs": Self.outputs()])
      }
    }

    OnStopObserving {
      if let observer = self.observer {
        NotificationCenter.default.removeObserver(observer)
      }
      self.observer = nil
    }

    View(RoutePickerView.self) {
      Prop("tint") { (view: RoutePickerView, color: UIColor) in
        view.picker.tintColor = color
      }
      Prop("activeTint") { (view: RoutePickerView, color: UIColor) in
        view.picker.activeTintColor = color
      }
    }
  }

  private static func outputs() -> [[String: String]] {
    AVAudioSession.sharedInstance().currentRoute.outputs.map {
      ["name": $0.portName, "type": $0.portType.rawValue]
    }
  }
}

/// Apple's AirPlay / Bluetooth picker button, filling whatever frame React gives it.
class RoutePickerView: ExpoView {
  let picker = AVRoutePickerView()

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    picker.prioritizesVideoDevices = false
    addSubview(picker)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    picker.frame = bounds
  }
}
